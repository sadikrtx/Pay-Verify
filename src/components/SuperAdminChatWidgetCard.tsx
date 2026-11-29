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
 * - Radio selection and saved live status ALWAYS match 1-to-1 (never says "বন্ধ" while active).
 * - Super Admin ONLY.
 */
export const SuperAdminChatWidgetCard: React.FC = () => {
  const { account, platformConfig, adminSaveChatWidgetConfig } = usePayVerify();
  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  const savedConfig = platformConfig.chatWidget;
  const effectiveSavedProvider: ChatWidgetProvider = savedConfig?.provider ?? 'xadik';

  const [selectedProvider, setSelectedProvider] = useState<ChatWidgetProvider>(
    effectiveSavedProvider
  );
  const [embedCodeInput, setEmbedCodeInput] = useState<string>(savedConfig?.embedCode ?? '');
  const [showOptionalXadikEmbed, setShowOptionalXadikEmbed] = useState<boolean>(
    Boolean(savedConfig?.provider === 'xadik' && savedConfig.embedCode.trim())
  );
  const [isEditingCustomCode, setIsEditingCustomCode] = useState<boolean>(false);
  const [allowNonEmbedAnyway, setAllowNonEmbedAnyway] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmTurnOff, setConfirmTurnOff] = useState(false);
  const [copiedSaved, setCopiedSaved] = useState(false);
  const [pasteHint, setPasteHint] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const nextProvider: ChatWidgetProvider = savedConfig?.provider ?? 'xadik';
    const nextEmbed = savedConfig?.embedCode ?? '';
    setSelectedProvider(nextProvider);
    setEmbedCodeInput(nextEmbed);
    setShowOptionalXadikEmbed(nextProvider === 'xadik' && Boolean(nextEmbed.trim()));
    setIsEditingCustomCode(false);
    setAllowNonEmbedAnyway(false);
    setConfirmTurnOff(false);
  }, [savedConfig]);

  const inspection = useMemo(
    () => inspectChatWidgetEmbedCode(embedCodeInput),
    [embedCodeInput]
  );

  if (!isSuperAdmin) return null;

  const isOff = savedConfig?.provider === 'none';
  const hasSavedEmbed = Boolean(
    savedConfig && savedConfig.provider !== 'none' && savedConfig.embedCode.trim().length > 0
  );

  const statusPillLabel = isOff
    ? 'বন্ধ'
    : savedConfig === null
      ? 'চালু · PayVerify সহায়ক (বিল্ট-ইন)'
      : savedConfig.provider === 'xadik' && !savedConfig.embedCode.trim()
        ? 'চালু · PayVerify সহায়ক (বিল্ট-ইন)'
        : `চালু · ${CHAT_WIDGET_PROVIDER_LABELS_BN[savedConfig.provider]}`;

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
        setNotice('সাইটের Chat Widget বন্ধ করা হয়েছে — এখন পাবলিক সাইটে কোনো চ্যাট উইজেট দেখাবে না।');
        setConfirmTurnOff(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chat Widget সংরক্ষণ করা যায়নি।');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (selectedProvider === 'xadik' && (!showOptionalXadikEmbed || !embedCodeInput.trim())) {
      setSaving(true);
      try {
        await adminSaveChatWidgetConfig({ provider: 'xadik', embedCode: '' });
        setShowOptionalXadikEmbed(false);
        setIsEditingCustomCode(false);
        setAllowNonEmbedAnyway(false);
        setNotice(
          'PayVerify সহায়ক (বিল্ট-ইন) চ্যাট বট সক্রিয় হিসেবে সংরক্ষণ করা হয়েছে — গ্রাহকরা লাইভ প্যাকেজের দামসহ সব প্রশ্নের উত্তর পাবেন।'
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chat Widget সংরক্ষণ করা যায়নি।');
      } finally {
        setSaving(false);
      }
      return;
    }

    // Custom embed code validation (for 'custom' OR optional custom script under 'xadik')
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
      setIsEditingCustomCode(false);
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
      setShowOptionalXadikEmbed(false);
      setIsEditingCustomCode(false);
      setNotice('Chat Widget বন্ধ করা হয়েছে। XADIK AI বিলিং সংযোগ এতে প্রভাবিত হয়নি।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat Widget বন্ধ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const showEmbedEditor =
    selectedProvider === 'custom' || (selectedProvider === 'xadik' && showOptionalXadikEmbed);

  return (
    <section
      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5"
      data-testid="super-admin-chat-widget-card"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <MessageSquare className="w-4.5 h-4.5 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">Chat Widget</h3>
            <span
              data-testid="chat-widget-status-badge"
              className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                isOff
                  ? 'bg-slate-100 border-slate-200 text-slate-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {statusPillLabel}
            </span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            সাইটের নিচের ডান কোণায় কোন চ্যাট বট দেখাবে তা এখান থেকে ঠিক করুন। এটি সম্পূর্ণ আলাদা সেটিং — XADIK AI বিলিং সংযোগের সাথে এর কোনো সম্পর্ক নেই।
          </p>
        </div>

        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="chat-widget-view-site-link"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0 min-h-[40px]"
        >
          সাইটে দেখুন
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {error && (
        <div
          data-testid="chat-widget-error"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          data-testid="chat-widget-notice"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Saved Custom Embed Summary (when custom embed snippet is saved and not editing) */}
      {hasSavedEmbed && savedConfig && !isEditingCustomCode && (
        <div
          data-testid="chat-widget-saved-panel"
          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-slate-900">
                সংরক্ষিত Embed Code ({CHAT_WIDGET_PROVIDER_LABELS_BN[savedConfig.provider]})
              </div>
              {savedConfig.updatedAtMs && (
                <div className="text-xs text-slate-500">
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

          <pre
            data-testid="chat-widget-saved-code"
            className="p-3 rounded-xl bg-white border border-slate-200 font-mono text-xs text-slate-800 whitespace-pre-wrap break-all max-h-48 overflow-y-auto select-all"
          >
            {savedConfig.embedCode}
          </pre>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSelectedProvider(savedConfig.provider);
                setEmbedCodeInput(savedConfig.embedCode);
                if (savedConfig.provider === 'xadik') setShowOptionalXadikEmbed(true);
                setIsEditingCustomCode(true);
                setError(null);
                setNotice(null);
              }}
              data-testid="chat-widget-replace-btn"
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 min-h-[42px]"
            >
              Embed code বদলান
            </button>

            <button
              type="button"
              onClick={() => setConfirmTurnOff(true)}
              data-testid="chat-widget-turn-off-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 min-h-[42px]"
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
              <div className="text-sm font-bold text-rose-900">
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

      {/* Provider Choice & Configuration Form (always synced 1-to-1 with saved state) */}
      {(!hasSavedEmbed || isEditingCustomCode) && (
        <form onSubmit={handleSaveWidget} className="space-y-4" data-testid="chat-widget-form">
          <div className="space-y-2.5">
            <div className="text-sm font-bold text-slate-900">কোন চ্যাট উইজেট ব্যবহার করবেন?</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['xadik', 'custom', 'none'] as ChatWidgetProvider[]).map((provider) => {
                const active = selectedProvider === provider;
                return (
                  <label
                    key={provider}
                    data-testid={`chat-widget-provider-${provider}`}
                    className={`flex items-start gap-2.5 p-3.5 rounded-xl border cursor-pointer transition-colors min-h-[54px] ${
                      active
                        ? 'bg-teal-50 border-teal-600 text-teal-950'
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
                        if (provider !== 'xadik') {
                          setShowOptionalXadikEmbed(false);
                        }
                      }}
                      className="mt-0.5 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-sm font-bold leading-snug">
                      {CHAT_WIDGET_PROVIDER_LABELS_BN[provider]}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {selectedProvider === 'xadik' && (
            <div
              className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-3"
              data-testid="chat-widget-xadik-steps"
            >
              <div className="text-sm font-bold text-teal-950">
                PayVerify সহায়ক বিল্ট-ইন চ্যাট বট প্রস্তুত আছে
              </div>
              <ol className="space-y-1.5 text-sm text-teal-900 leading-relaxed list-decimal list-inside">
                <li>একটাই বাটন (নিচের ডান কোণায়) — পুরনো ডাবল বাটন ও সংযোগ ত্রুটি ছাড়া চলে।</li>
                <li>গ্রাহক «প্যাকেজের দাম কত?» জিজ্ঞাসা করলে লাইভ প্যাকেজের আসল দাম উত্তর দেয়।</li>
                <li>চাইলে নিচে অপশনাল এক্সটার্নাল embed code দিতে পারেন, অথবা সরাসরি সংরক্ষণ করুন।</li>
              </ol>

              <label className="inline-flex items-center gap-2 pt-1 text-xs font-bold text-teal-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showOptionalXadikEmbed}
                  onChange={(e) => {
                    setShowOptionalXadikEmbed(e.target.checked);
                    if (!e.target.checked) setEmbedCodeInput('');
                    setError(null);
                  }}
                  className="rounded border-teal-400 text-teal-700"
                />
                ঐচ্ছিক: আলাদা এক্সটার্নাল Embed Code বসাতে চাই
              </label>
            </div>
          )}

          {showEmbedEditor && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                <span>শুধু বিশ্বস্ত সার্ভিসের code বসান।</span>
              </div>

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
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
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
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800"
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
                rows={5}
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
                <p className="text-xs text-teal-700 font-medium">
                  ঘরটি সিলেক্ট করা আছে — Ctrl+V বা লং-প্রেস করে Paste করুন।
                </p>
              )}

              {inspection.noticeBn && !inspection.errorBn && (
                <p className="text-xs text-teal-700 font-medium">{inspection.noticeBn}</p>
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
            {hasSavedEmbed && isEditingCustomCode && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setIsEditingCustomCode(false);
                  setSelectedProvider(savedConfig?.provider ?? 'xadik');
                  setEmbedCodeInput(savedConfig?.embedCode ?? '');
                  setError(null);
                  setAllowNonEmbedAnyway(false);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                বাতিল (আগের code থাকুক)
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              data-testid="chat-widget-save-btn"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#0B3B36] disabled:opacity-50 min-h-[44px] shadow-xs"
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
