import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import {
  AlertTriangle,
  HelpCircle,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  X,
} from 'lucide-react';
import { getPortalFirebaseRuntime, type FirebasePortalScope } from '../lib/firebase';
import { buildPublicKnowledgePayload } from '../lib/publicKnowledge';
import {
  generateSupportChatReply,
  INSIDE_CHAT_QUICK_QUESTIONS,
  PUBLIC_CHAT_QUICK_QUESTIONS,
  type ChatMessage,
} from '../lib/chatAssistant';
import {
  buildSupportWidgetEmbedConfig,
  evaluateInsideTokenState,
  type InsideAuthStatus,
  type SupportWidgetMode,
} from '../lib/supportWidget';
import type { PayPlanDoc, PayPlatformConfig } from '../types/payment';

export interface SupportWidgetHostProps {
  mode: Exclude<SupportWidgetMode, 'none'>;
  portalScope?: FirebasePortalScope;
  plans: PayPlanDoc[];
  platformConfig: PayPlatformConfig;
  /** True on public landing page where mobile has a sticky bottom CTA bar */
  hasMobileStickyBar?: boolean;
  /** Optional safe non-secret merchant UI context (inside mode ONLY — never keys/secrets) */
  insideContext?: {
    activeSectionLabel?: string;
    planName?: string;
    merchantDisplayName?: string;
    onReLogin?: () => void;
  };
}

function createInitialMessages(
  mode: 'public' | 'inside',
  merchantDisplayName?: string
): ChatMessage[] {
  const greeting =
    mode === 'inside'
      ? `আসসালামু আলাইকুম${merchantDisplayName ? ` ${merchantDisplayName}` : ''}! PayVerify মার্চেন্ট সহায়ক আপনাকে ড্যাশবোর্ডের যেকোনো সেটিংস, প্যাকেজের দাম বা ফোন সংযোগ নিয়ে সাহায্য করতে প্রস্তুত।`
      : 'আসসালামু আলাইকুম! আমি PayVerify সহায়ক। প্যাকেজের দাম, ফ্রি ট্রায়াল, বিকাশ/নগদ সেটআপ বা Android অ্যাপ সম্পর্কে যা জানতে চান জিজ্ঞাসা করুন।';

  return [
    {
      id: `welcome-${mode}`,
      role: 'assistant',
      text: greeting,
      createdAtMs: Date.now(),
    },
  ];
}

export const SupportWidgetHost: React.FC<SupportWidgetHostProps> = ({
  mode,
  portalScope,
  plans,
  platformConfig,
  hasMobileStickyBar = false,
  insideContext,
}) => {
  const portalAuth = useMemo(() => {
    const resolvedScope: FirebasePortalScope =
      portalScope ??
      (typeof window !== 'undefined' &&
      (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'))
        ? 'admin'
        : 'merchant');
    return getPortalFirebaseRuntime(resolvedScope).auth;
  }, [portalScope]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    createInitialMessages(mode, insideContext?.merchantDisplayName)
  );
  const [insideAuthStatus, setInsideAuthStatus] = useState<InsideAuthStatus>(
    mode === 'inside' ? 'checking' : 'authenticated'
  );
  const remoteRejectedRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const embedConfig = useMemo(
    () =>
      buildSupportWidgetEmbedConfig({
        mode,
        workerBaseUrl: platformConfig.workerBaseUrl,
      }),
    [mode, platformConfig.workerBaseUrl]
  );

  const publicKnowledge = useMemo(
    () => buildPublicKnowledgePayload(plans, platformConfig),
    [plans, platformConfig]
  );

  // Clean up any legacy overlapping external widget DOM nodes once on mount/change
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document
      .querySelectorAll(
        '#payverify-xadik-support-widget-script, [data-xadik-widget-root], #xadik-support-widget'
      )
      .forEach((node) => node.remove());
  }, [mode]);

  // Reset panel & greeting cleanly when switching between public and inside mode
  useEffect(() => {
    setPanelOpen(false);
    setInputText('');
    remoteRejectedRef.current = false;
    setInsideAuthStatus(mode === 'inside' ? 'checking' : 'authenticated');
    setMessages(createInitialMessages(mode, insideContext?.merchantDisplayName));
  }, [mode, insideContext?.merchantDisplayName]);

  // Scroll chat thread smoothly to latest message
  useEffect(() => {
    if (!panelOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, panelOpen]);

  /**
   * Inside-mode login token verifier.
   * NEVER exposes store keys, device keys, or webhook secrets.
   * If expired/missing/rejected, locks inside mode without degrading to public mode.
   */
  const verifyInsideAuthToken = useCallback(
    async (
      forceRefresh = false
    ): Promise<
      { ok: true; token: string; expiresAtMs: number } | { ok: false; error: 'login_expired' }
    > => {
      if (mode !== 'inside') {
        return { ok: false, error: 'login_expired' };
      }

      if (remoteRejectedRef.current) {
        setInsideAuthStatus('expired');
        return { ok: false, error: 'login_expired' };
      }

      const currentUser = portalAuth.currentUser;
      if (!currentUser) {
        setInsideAuthStatus('expired');
        return { ok: false, error: 'login_expired' };
      }

      try {
        const result = await currentUser.getIdTokenResult(forceRefresh);
        const expiresAtMs = Date.parse(result.expirationTime);
        const evaluation = evaluateInsideTokenState({
          token: result.token,
          expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : null,
          remoteRejected: remoteRejectedRef.current,
        });

        if (!evaluation.allowInsideData) {
          setInsideAuthStatus('expired');
          return { ok: false, error: 'login_expired' };
        }

        setInsideAuthStatus('authenticated');
        return {
          ok: true,
          token: result.token,
          expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : Date.now() + 5 * 60_000,
        };
      } catch {
        setInsideAuthStatus('expired');
        return { ok: false, error: 'login_expired' };
      }
    },
    [mode, portalAuth]
  );

  // Watch Firebase ID token lifecycle strictly in inside mode
  useEffect(() => {
    if (mode !== 'inside') return;
    let cancelled = false;

    const runCheck = () => {
      void verifyInsideAuthToken(false).then((res) => {
        if (cancelled) return;
        setInsideAuthStatus(res.ok ? 'authenticated' : 'expired');
      });
    };

    runCheck();
    const unsub = onIdTokenChanged(portalAuth, (nextUser) => {
      if (cancelled) return;
      if (!nextUser) {
        setInsideAuthStatus('expired');
        return;
      }
      remoteRejectedRef.current = false;
      runCheck();
    });

    const intervalId = window.setInterval(runCheck, 60_000);
    return () => {
      cancelled = true;
      unsub();
      window.clearInterval(intervalId);
    };
  }, [mode, portalAuth, verifyInsideAuthToken]);

  // Re-verify login token each time the merchant opens the inside-mode panel
  useEffect(() => {
    if (mode === 'inside' && panelOpen) {
      void verifyInsideAuthToken(false);
    }
  }, [mode, panelOpen, verifyInsideAuthToken]);

  // Close sheet on Escape key
  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panelOpen]);

  const sendQuestion = useCallback(
    (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed) return;
      if (mode === 'inside' && insideAuthStatus === 'expired') return;

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `u-${now}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        createdAtMs: now,
      };
      const replyText = generateSupportChatReply({
        question: trimmed,
        knowledge: publicKnowledge,
        mode,
        insideContext: mode === 'inside' ? insideContext : undefined,
      });
      const assistantMsg: ChatMessage = {
        id: `a-${now + 1}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: replyText,
        createdAtMs: now + 1,
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setInputText('');
      inputRef.current?.focus();
    },
    [mode, insideAuthStatus, publicKnowledge, insideContext]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(inputText);
  };

  const isInside = mode === 'inside';
  const quickQuestions = isInside ? INSIDE_CHAT_QUICK_QUESTIONS : PUBLIC_CHAT_QUICK_QUESTIONS;

  // Position cleanly so 360px CTA bar (landing) and forms/buttons (dashboard) are NEVER covered
  const launcherPositionClass = isInside
    ? 'fixed right-4 bottom-4 sm:right-6 sm:bottom-6 z-40'
    : hasMobileStickyBar
      ? 'fixed right-4 bottom-20 lg:right-6 lg:bottom-6 z-40'
      : 'fixed right-4 bottom-4 sm:right-6 sm:bottom-6 z-40';

  const whatsappHref = publicKnowledge.support.whatsapp
    ? `https://wa.me/${publicKnowledge.support.whatsapp.replace(/[^\d]/g, '').replace(/^01/, '8801')}`
    : '';
  const phoneHref = publicKnowledge.support.phone
    ? `tel:${publicKnowledge.support.phone.replace(/[^\d+]/g, '')}`
    : '';

  return (
    <div
      data-testid="payverify-support-widget-host"
      data-widget-mode={mode}
      className="print:hidden"
    >
      {/* Single Floating Launcher Button — never duplicated or overlapped */}
      {!panelOpen && (
        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          data-testid="support-widget-trigger"
          data-widget-mode={mode}
          aria-label={embedConfig.buttonLabel}
          className={`${launcherPositionClass} inline-flex items-center gap-2 rounded-full font-bold shadow-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${
            isInside
              ? 'h-12 px-4 bg-[#0B3B36] hover:bg-[#0F766E] text-white text-sm border border-teal-400/25 focus:ring-teal-500'
              : 'h-12 px-4 bg-[#0F766E] hover:bg-[#0B3B36] text-white text-sm border border-white/15 focus:ring-[#0F766E]'
          }`}
        >
          {isInside ? (
            <HelpCircle className="w-4.5 h-4.5 shrink-0 text-teal-200" aria-hidden="true" />
          ) : (
            <MessageSquare className="w-4.5 h-4.5 shrink-0 text-teal-100" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">{embedConfig.buttonLabel}</span>
        </button>
      )}

      {/* Unified Interactive Chat Panel */}
      {panelOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={embedConfig.buttonLabel}
          data-testid="support-widget-panel"
          data-widget-mode={mode}
          className="fixed inset-0 sm:inset-auto sm:right-6 sm:bottom-6 z-50 bg-white sm:w-[400px] sm:max-w-[calc(100vw-3rem)] sm:h-[580px] sm:max-h-[calc(100vh-4rem)] sm:rounded-2xl sm:border sm:border-slate-200 sm:shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div
            className={`px-4 py-3.5 flex items-center justify-between gap-3 shrink-0 text-white ${
              isInside ? 'bg-[#0B3B36]' : 'bg-[#0F766E]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                {isInside ? (
                  <HelpCircle className="w-5 h-5 text-white" />
                ) : (
                  <MessageSquare className="w-5 h-5 text-white" />
                )}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold leading-tight truncate">
                    {isInside ? 'মার্চেন্ট সহায়তা' : 'PayVerify সহায়ক'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      isInside && insideAuthStatus === 'expired'
                        ? 'bg-rose-500 text-white'
                        : 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/30'
                    }`}
                  >
                    {isInside && insideAuthStatus === 'expired' ? 'সেশন শেষ' : 'অনলাইন'}
                  </span>
                </div>
                <div className="text-xs text-teal-100/90 truncate mt-0.5">
                  {isInside
                    ? insideContext?.activeSectionLabel
                      ? `ড্যাশবোর্ড · ${insideContext.activeSectionLabel}`
                      : 'ড্যাশবোর্ড সহায়তা (নিরাপদ মোড)'
                    : 'প্যাকেজের দাম, সেটআপ ও সরাসরি উত্তর'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              data-testid="support-widget-close"
              aria-label="বন্ধ করুন"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>

          {/* Body */}
          {isInside && insideAuthStatus === 'expired' ? (
            /* STRICT SECURITY RULE: Inside mode NEVER falls back to public mode on expired token */
            <div className="flex-1 overflow-y-auto p-5 bg-[#F8FAFC] flex items-center justify-center">
              <div
                data-testid="widget-login-expired"
                className="w-full bg-white rounded-2xl border border-rose-200 p-5 space-y-4 text-center shadow-2xs"
              >
                <div className="w-11 h-11 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-slate-900">
                    লগইনের মেয়াদ শেষ হয়েছে (Login expired)
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    আপনার মার্চেন্ট সেশনের মেয়াদ শেষ হয়ে গেছে। নিরাপত্তার জন্য ড্যাশবোর্ডের ভেতরের তথ্য ও সহায়তা বন্ধ রাখা হয়েছে।
                  </p>
                </div>
                {insideContext?.onReLogin && (
                  <button
                    type="button"
                    onClick={() => {
                      setPanelOpen(false);
                      insideContext.onReLogin?.();
                    }}
                    data-testid="widget-relogin-btn"
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B3B36] hover:bg-[#0F766E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    পুনরায় লগইন করুন
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Chat Thread */}
              <div
                className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]"
                data-testid="support-widget-messages"
              >
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      data-testid={isUser ? 'widget-msg-user' : 'widget-msg-assistant'}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                          isUser
                            ? 'bg-[#0F766E] text-white rounded-br-sm font-medium'
                            : 'bg-white border border-slate-200/90 text-slate-800 rounded-bl-sm shadow-2xs'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })}

                {/* Quick Questions */}
                <div className="pt-1 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500">দ্রুত প্রশ্ন করুন:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {quickQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendQuestion(q)}
                        data-testid="support-widget-quick-chip"
                        className="text-left px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-800 hover:text-teal-900 transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Direct Contact Actions (when configured) */}
                {(whatsappHref || phoneHref) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[120px] min-h-[38px] px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    )}
                    {phoneHref && (
                      <a
                        href={phoneHref}
                        className="flex-1 min-w-[120px] min-h-[38px] px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        কল করুন
                      </a>
                    )}
                  </div>
                )}

                {isInside && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-teal-50/70 border border-teal-200/70 text-[11px] text-teal-900">
                    <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                    <span>
                      নিরাপত্তা: এই সহায়তা উইজেটে Store Key, Device Key বা Webhook Secret শেয়ার হয় না।
                    </span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer */}
              <form
                onSubmit={handleSubmit}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="আপনার প্রশ্ন লিখুন (যেমন: প্যাকেজের দাম কত?)"
                  data-testid="support-widget-chat-input"
                  maxLength={300}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  data-testid="support-widget-chat-send"
                  aria-label="মেসেজ পাঠান"
                  className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B3B36] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline text-xs">পাঠান</span>
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
};
