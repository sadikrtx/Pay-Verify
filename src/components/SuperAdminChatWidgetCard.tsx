import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  MessageSquare,
  Power,
  Save,
  ShieldAlert,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import {
  CHAT_WIDGET_PROVIDER_LABELS_BN,
  inspectChatWidgetEmbedCode,
} from '../lib/chatWidget';
import { copyTextToClipboard, readTextFromClipboard } from '../lib/connectors';
import { formatBanglaDateTime } from '../lib/money';
import type { ChatWidgetProvider } from '../types/payment';

/**
 * Part B — COMPLETELY SEPARATE Chat Widget setting in Super Admin site settings.
 * - Has its OWN save button (never mixed with landing form or XADIK billing connector).
 * - Super Admin ONLY.
 * - Changing/removing the widget NEVER affects billing; disconnecting billing NEVER affects the widget.
 */
export const SuperAdminChatWidgetCard: React.FC = () => {
  const { account, platformConfig, adminSaveChatWidgetConfig } = usePayVerify();
  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  const savedConfig = platformConfig.chatWidget;

  const [selectedProvider, setSelectedProvider] = useState<ChatWidgetProvider>(
    savedConfig?.provider ?? 'none'
  );
  const [embedCodeInput, setEmbedCodeInput] = useState<string>(savedConfig?.embedCode ?? '');
  const [isEditingCode, setIsEditingCode] = useState<boolean>(
    !savedConfig || savedConfig.provider === 'none'
  );
  const [allowNonEmbedAnyway, setAllowNonEmbedAnyway] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmTurnOff, setConfirmTurnOff] = useState(false);
  const [copiedSaved, setCopiedSaved] = useState(false);
  const [pasteHint, setPasteHint] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (savedConfig) {
      setSelectedProvider(savedConfig.provider);
      setEmbedCodeInput(savedConfig.embedCode);
      setIsEditingCode(savedConfig.provider === 'none');
    } else {
      setSelectedProvider('none');
      setEmbedCodeInput('');
      setIsEditingCode(true);
    }
    setAllowNonEmbedAnyway(false);
    setConfirmTurnOff(false);
  }, [savedConfig]);

  const inspection = useMemo(
    () => inspectChatWidgetEmbedCode(embedCodeInput),
    [embedCodeInput]
  );

  if (!isSuperAdmin) return null;

  const isSavedActive = Boolean(
    savedConfig && savedConfig.provider !== 'none' && savedConfig.embedCode.trim().length > 0
  );

  const handlePasteCode = async () => {
    setPasteHint(false);
    textareaRef.current?.focus();
    const res = await readTextFromClipboard();
    if (res.ok) {
      setEmbedCodeInput(res.text);
      setAllowNonEmbedAnyway(false);
      setError(null);
    } else {
      setPasteHint(true);
      window.setTimeout(() => setPasteHint(false), 3500);
    }
  };

  const handleCopySavedCode = async () => {
    if (!savedConfig?.embedCode) return;
    const ok = await copyTextToClipboard(savedConfig.embedCode);
    if (ok) {
      setCopiedSaved(true);
      window.setTimeout(() => setCopiedSaved(false), 2000);
    }
  };

  const handleSaveWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (selectedProvider === 'none') {
      setSaving(true);
      try {
        await adminSaveChatWidgetConfig({ provider: 'none', embedCode: '' });
        setNotice('সাইটের Chat Widget বন্ধ করা হয়েছে — এখন পাবলিক পেজে কোনো চ্যাট উইজেট লোড হবে না।');
        setConfirmTurnOff(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chat Widget সংরক্ষণ করা যায়নি।');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (inspection.errorBn) {
      setError(inspection.errorBn);
      textareaRef.current?.focus();
      return;
    }

    if (inspection.warningBn && !allowNonEmbedAnyway) {
      setError('এটা embed code মনে হচ্ছে না — তবুও সংরক্ষণ করতে নিচের চেকবক্সে টিক দিন।');
      return;
    }

    setSaving(true);
    try {
      await adminSaveChatWidgetConfig({
        provider: selectedProvider,
        embedCode: inspection.trimmed,
      });
      setIsEditingCode(false);
      setAllowNonEmbedAnyway(false);
      setNotice(
        'Chat Widget সংরক্ষিত হয়েছে — পাবলিক ল্যান্ডিং ও পেমেন্ট পেজে এখনই সক্রিয়। বিলিং সংযোগ অপরিবর্তিত রয়েছে।'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat Widget সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmTurnOff = async () => {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await adminSaveChatWidgetConfig({ provider: 'none', embedCode: '' });
      setConfirmTurnOff(false);
      setSelectedProvider('none');
      setEmbedCodeInput('');
      setIsEditingCode(true);
      setNotice('Chat Widget বন্ধ করা হয়েছে। XADIK AI বিলিং সংযোগ এতে প্রভাবিত হয়নি।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat Widget বন্ধ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  // Guided step ticks for XADIK AI chat widget option (Part C.1)
  const xadikStep1Done = Boolean(embedCodeInput.trim()) || (savedConfig?.provider === 'xadik' && isSavedActive);
  const xadikStep2Done =
    (selectedProvider === 'xadik' && inspection.looksLikeEmbedCode) ||
    (savedConfig?.provider === 'xadik' && isSavedActive);
  const xadikStep3Done = savedConfig?.provider === 'xadik' && isSavedActive && !isEditingCode;

  return (
    <section
      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5"
      data-testid="super-admin-chat-widget-card"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquare className="w-4 h-4 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">Chat Widget</h3>
            {savedConfig === null ? (
              <span
                data-testid="chat-widget-status-badge"
                className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"
              >
                ডিফল্ট সক্রিয়
              </span>
            ) : isSavedActive ? (
              <span
                data-testid="chat-widget-status-badge"
                className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800"
              >
                চালু · {CHAT_WIDGET_PROVIDER_LABELS_BN[savedConfig.provider]}
              </span>
            ) : (
              <span
                data-testid="chat-widget-status-badge"
                className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600"
              >
                বন্ধ
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            PayVerify পাবলিক সাইটে (ল্যান্ডিং ও পেমেন্ট পেজ) কোন চ্যাট বট দেখাবে তা এখান থেকে আলাদাভাবে ঠিক করুন। অ্যাডমিন বা মার্চেন্ট ড্যাশবোর্ডে এটি লোড হয় না, এবং বিলিং Connector-এর সাথে এর কোনো সম্পর্ক নেই।
          </p>
        </div>

        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="chat-widget-view-site-link"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
        >
          সাইটে দেখুন
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Default untouched site info */}
      {savedConfig === null && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
          এখন পর্যন্ত আলাদা কোনো Chat Widget সেভ করা হয়নি — তাই সাইটে বর্তমানে যে ডিফল্ট সাপোর্ট উইজেট চালু আছে সেটিই চলছে। নিচ থেকে পছন্দের অপশন বেছে সংরক্ষণ করলে সাথে সাথেই আপডেট হবে।
        </div>
      )}

      {/* Safety line (Part B.5) */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
        <span>শুধু বিশ্বস্ত সার্ভিসের code বসান।</span>
      </div>

      {error && (
        <div
          data-testid="chat-widget-error"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          data-testid="chat-widget-notice"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* SAVED ACTIVE STATE CARD (when active and not currently editing) */}
      {isSavedActive && savedConfig && !isEditingCode && (
        <div
          data-testid="chat-widget-saved-panel"
          className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-slate-900">
                সক্রিয় সার্ভিস: {CHAT_WIDGET_PROVIDER_LABELS_BN[savedConfig.provider]}
              </div>
              {savedConfig.updatedAtMs && (
                <div className="text-[11px] text-slate-500">
                  সর্বশেষ সংরক্ষণ: {formatBanglaDateTime(savedConfig.updatedAtMs)}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleCopySavedCode()}
              data-testid="chat-widget-copy-saved-btn"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                copiedSaved
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {copiedSaved ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  কপি হয়েছে
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>

          {/* Saved embed code shown ONLY to Super Admin here */}
          <pre
            data-testid="chat-widget-saved-code"
            className="p-3.5 rounded-xl bg-white border border-slate-200 font-mono text-[11px] text-slate-800 whitespace-pre-wrap break-all max-h-56 overflow-y-auto select-all"
          >
            {savedConfig.embedCode}
          </pre>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setSelectedProvider(savedConfig.provider);
                setEmbedCodeInput(savedConfig.embedCode);
                setIsEditingCode(true);
                setError(null);
                setNotice(null);
              }}
              data-testid="chat-widget-replace-btn"
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 min-h-[40px]"
            >
              Embed code বদলান
            </button>

            <button
              type="button"
              onClick={() => setConfirmTurnOff(true)}
              data-testid="chat-widget-turn-off-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 min-h-[40px]"
            >
              <Power className="w-3.5 h-3.5" />
              Widget বন্ধ করুন
            </button>
          </div>

          {confirmTurnOff && (
            <div
              data-testid="chat-widget-turn-off-confirm"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5"
            >
              <div className="text-xs font-bold text-rose-900">
                সাইটের Chat Widget বন্ধ করবেন?
              </div>
              <p className="text-xs text-rose-800">
                বন্ধ করলে পাবলিক সাইটে কোনো চ্যাট উইজেট লোড হবে না। আপনার XADIK AI বিলিং সংযোগ সম্পূর্ণ অক্ষুণ্ণ থাকবে।
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmTurnOff()}
                  data-testid="chat-widget-turn-off-confirm-yes"
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                >
                  {saving ? 'বন্ধ হচ্ছে...' : 'হ্যাঁ, বন্ধ করুন'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmTurnOff(false)}
                  className="px-4 py-2 rounded-xl border border-rose-300 bg-white text-rose-900 text-xs font-bold hover:bg-rose-100"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PROVIDER CHOICE & EMBED CODE EDITOR (SEPARATE FORM / SEPARATE SAVE) */}
      {(isEditingCode || !isSavedActive) && (
        <form onSubmit={handleSaveWidget} className="space-y-4" data-testid="chat-widget-form">
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800">কোন চ্যাট উইজেট ব্যবহার করবেন?</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(['none', 'xadik', 'custom'] as ChatWidgetProvider[]).map((provider) => {
                const active = selectedProvider === provider;
                return (
                  <label
                    key={provider}
                    data-testid={`chat-widget-provider-${provider}`}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-50 border-teal-500 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="chat-widget-provider"
                      value={provider}
                      checked={active}
                      onChange={() => {
                        setSelectedProvider(provider);
                        setError(null);
                        setNotice(null);
                        setAllowNonEmbedAnyway(false);
                      }}
                      className="text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-bold">
                      {CHAT_WIDGET_PROVIDER_LABELS_BN[provider]}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Guided steps ONLY when XADIK AI is selected (Part C.1) */}
          {selectedProvider === 'xadik' && (
            <div
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
              data-testid="chat-widget-xadik-steps"
            >
              <div className="text-xs font-bold text-slate-900">
                XADIK AI বট যুক্ত করার ৩টি ধাপ
              </div>
              <ol className="space-y-2">
                {[
                  {
                    num: '১',
                    done: xadikStep1Done,
                    text: 'XADIK AI-তে আপনার বট খুলুন → Embed Code অংশে Copy চাপুন।',
                  },
                  {
                    num: '২',
                    done: xadikStep2Done,
                    text: 'নিচের ঘরে Paste করুন।',
                  },
                  {
                    num: '৩',
                    done: xadikStep3Done,
                    text: 'সংরক্ষণ করুন — সাইটে বট চালু হয়ে যাবে।',
                  },
                ].map((step) => (
                  <li
                    key={step.num}
                    className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed"
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        step.done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white border border-slate-300 text-slate-700'
                      }`}
                    >
                      {step.done ? <Check className="w-3 h-3" /> : step.num}
                    </span>
                    <span>{step.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Embed code textarea when xadik or custom is chosen */}
          {selectedProvider !== 'none' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="chat-widget-embed-textarea"
                  className="text-xs font-bold text-slate-800"
                >
                  Embed Code ({CHAT_WIDGET_PROVIDER_LABELS_BN[selectedProvider]})
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePasteCode()}
                    data-testid="chat-widget-paste-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    Paste
                  </button>
                  {embedCodeInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEmbedCodeInput('');
                        setAllowNonEmbedAnyway(false);
                        textareaRef.current?.focus();
                      }}
                      aria-label="Embed code মুছুন"
                      data-testid="chat-widget-clear-btn"
                      className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                ref={textareaRef}
                id="chat-widget-embed-textarea"
                data-testid="chat-widget-embed-textarea"
                rows={6}
                spellCheck={false}
                value={embedCodeInput}
                onChange={(e) => {
                  setEmbedCodeInput(e.target.value);
                  setAllowNonEmbedAnyway(false);
                  setError(null);
                }}
                placeholder='<script src="https://example.com/widget.js" async></script>'
                className="w-full px-3.5 py-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white whitespace-pre-wrap break-all focus:outline-none focus:ring-2 focus:ring-teal-500"
              />

              {pasteHint && (
                <p className="text-[11px] text-teal-700 font-medium">
                  ঘরটি সিলেক্ট করা আছে — Ctrl+V বা লং-প্রেস করে Paste করুন।
                </p>
              )}

              {inspection.noticeBn && !inspection.errorBn && (
                <p className="text-[11px] text-teal-700 font-medium">{inspection.noticeBn}</p>
              )}

              {inspection.warningBn && !inspection.errorBn && (
                <div
                  data-testid="chat-widget-not-embed-warning"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-950"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{inspection.warningBn}</span>
                  </div>
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="chat-widget-confirm-non-embed-checkbox"
                      checked={allowNonEmbedAnyway}
                      onChange={(e) => setAllowNonEmbedAnyway(e.target.checked)}
                      className="rounded border-amber-400 text-amber-700"
                    />
                    আমি নিশ্চিত, এই code-টিই সংরক্ষণ করতে চাই
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            {isSavedActive && isEditingCode && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setIsEditingCode(false);
                  setSelectedProvider(savedConfig?.provider ?? 'none');
                  setEmbedCodeInput(savedConfig?.embedCode ?? '');
                  setError(null);
                  setAllowNonEmbedAnyway(false);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 min-h-[42px]"
              >
                বাতিল (আগের code থাকুক)
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              data-testid="chat-widget-save-btn"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50 min-h-[42px] shadow-xs"
            >
              <Save className="w-4 h-4" />
              {saving
                ? 'সংরক্ষণ হচ্ছে...'
                : selectedProvider === 'none'
                  ? 'Widget বন্ধ হিসেবে সংরক্ষণ করুন'
                  : 'Chat Widget সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
