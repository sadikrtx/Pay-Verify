import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Edit3,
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
import { copyTextToClipboard, readTextFromClipboard } from '../lib/clipboard';
import { formatBanglaDateTime } from '../lib/money';
import type { ChatWidgetProvider } from '../types/payment';

/**
 * চ্যাট উইজেট সেটিংস কার্ড (লকড-প্রথম ও নিজস্ব সংরক্ষণ বাটনসহ)
 */
export const SuperAdminChatWidgetCard: React.FC = () => {
  const { canAdmin, platformConfig, adminSaveChatWidgetConfig } = usePayVerify();
  const canViewLanding = canAdmin('landing', 'view');
  const canEditLanding = canAdmin('landing', 'edit');

  const savedConfig = platformConfig.chatWidget;
  const effectiveSavedProvider: ChatWidgetProvider = savedConfig?.provider ?? 'xadik';

  const [isEditingSection, setIsEditingSection] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<ChatWidgetProvider>(
    effectiveSavedProvider
  );
  const [embedCodeInput, setEmbedCodeInput] = useState<string>(savedConfig?.embedCode ?? '');
  const [showOptionalXadikEmbed, setShowOptionalXadikEmbed] = useState<boolean>(
    Boolean(savedConfig?.provider === 'xadik' && savedConfig.embedCode.trim())
  );
  const [allowNonEmbedAnyway, setAllowNonEmbedAnyway] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmTurnOff, setConfirmTurnOff] = useState(false);
  const [copiedSaved, setCopiedSaved] = useState(false);
  const [pasteHint, setPasteHint] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resetDraftToSaved = () => {
    const nextProvider: ChatWidgetProvider = savedConfig?.provider ?? 'xadik';
    const nextEmbed = savedConfig?.embedCode ?? '';
    setSelectedProvider(nextProvider);
    setEmbedCodeInput(nextEmbed);
    setShowOptionalXadikEmbed(nextProvider === 'xadik' && Boolean(nextEmbed.trim()));
    setAllowNonEmbedAnyway(false);
    setConfirmTurnOff(false);
    setError(null);
  };

  useEffect(() => {
    resetDraftToSaved();
  }, [savedConfig]);

  const inspection = useMemo(
    () => inspectChatWidgetEmbedCode(embedCodeInput),
    [embedCodeInput]
  );

  if (!canViewLanding) return null;

  const isOff = savedConfig?.provider === 'none';
  const hasSavedEmbed = Boolean(
    savedConfig && savedConfig.provider !== 'none' && savedConfig.embedCode.trim().length > 0
  );

  const statusPillLabel = isOff
    ? 'বন্ধ'
    : savedConfig === null
      ? 'চালু · বিল্ট-ইন সহায়ক'
      : savedConfig.provider === 'xadik' && !savedConfig.embedCode.trim()
        ? 'চালু · বিল্ট-ইন সহায়ক'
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
    if (!canEditLanding) return;
    setError(null);
    setNotice(null);

    if (selectedProvider === 'none') {
      setSaving(true);
      try {
        await adminSaveChatWidgetConfig({ provider: 'none', embedCode: '' });
        setNotice('সাইটের চ্যাট উইজেট বন্ধ করা হয়েছে — এখন পাবলিক সাইটে কোনো চ্যাট উইজেট দেখাবে না।');
        setConfirmTurnOff(false);
        setIsEditingSection(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'চ্যাট উইজেট সংরক্ষণ করা যায়নি।');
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
        setAllowNonEmbedAnyway(false);
        setIsEditingSection(false);
        setNotice(
          'PayVerify সহায়ক (বিল্ট-ইন) চ্যাট বট সক্রিয় হিসেবে সংরক্ষণ করা হয়েছে।'
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'চ্যাট উইজেট সংরক্ষণ করা যায়নি।');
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
      setError('এটা এম্বেড কোড মনে হচ্ছে না — তবুও সংরক্ষণ করতে নিচের চেকবক্সে টিক দিন।');
      return;
    }

    setSaving(true);
    try {
      await adminSaveChatWidgetConfig({
        provider: selectedProvider,
        embedCode: inspection.trimmed,
      });
      setIsEditingSection(false);
      setAllowNonEmbedAnyway(false);
      setNotice(
        'চ্যাট উইজেট সংরক্ষিত হয়েছে — পাবলিক ল্যান্ডিং ও পেমেন্ট পেজে এখনই সক্রিয়।'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'চ্যাট উইজেট সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmTurnOff = async () => {
    if (!canEditLanding) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await adminSaveChatWidgetConfig({ provider: 'none', embedCode: '' });
      setConfirmTurnOff(false);
      setSelectedProvider('none');
      setEmbedCodeInput('');
      setShowOptionalXadikEmbed(false);
      setIsEditingSection(false);
      setNotice('চ্যাট উইজেট বন্ধ করা হয়েছে। স্টোরের API ও পেমেন্ট সংযোগ এতে প্রভাবিত হয়নি।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'চ্যাট উইজেট বন্ধ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const showEmbedEditor =
    selectedProvider === 'custom' || (selectedProvider === 'xadik' && showOptionalXadikEmbed);

  return (
    <section
      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4"
      data-testid="super-admin-chat-widget-card"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquare className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">চ্যাট উইজেট</h3>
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
          <p className="text-xs text-slate-500 leading-relaxed">
            সাইটের নিচের ডান কোণায় কোন চ্যাট বট দেখাবে তা নির্ধারণ করুন। এটি সম্পূর্ণ আলাদা সেটিং।
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="chat-widget-view-site-link"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            সাইটে দেখুন
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          {canEditLanding && !isEditingSection && (
            <button
              type="button"
              data-testid="chat-widget-edit-section-btn"
              onClick={() => {
                resetDraftToSaved();
                setNotice(null);
                setIsEditingSection(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              <Edit3 className="w-3.5 h-3.5" />
              সম্পাদনা
            </button>
          )}
        </div>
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

      {/* LOCKED SUMMARY MODE */}
      {!isEditingSection ? (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          {hasSavedEmbed && savedConfig ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900">
                    সংরক্ষিত এম্বেড কোড ({CHAT_WIDGET_PROVIDER_LABELS_BN[savedConfig.provider]})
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
                      কপি
                    </>
                  )}
                </button>
              </div>
              <pre
                data-testid="chat-widget-saved-code"
                className="p-3 rounded-xl bg-white border border-slate-200 font-mono text-xs text-slate-800 whitespace-pre-wrap break-all max-h-40 overflow-y-auto select-all"
              >
                {savedConfig.embedCode}
              </pre>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <span>
                বর্তমান মাধ্যম:{' '}
                <strong className="text-slate-900">
                  {isOff
                    ? 'বন্ধ (সাইটে কোনো চ্যাট উইজেট দেখানো হচ্ছে না)'
                    : 'বিল্ট-ইন PayVerify সহায়ক চ্যাট বট'}
                </strong>
              </span>
              {savedConfig?.updatedAtMs && (
                <span className="text-[11px] text-slate-500">
                  আপডেট: {formatBanglaDateTime(savedConfig.updatedAtMs)}
                </span>
              )}
            </div>
          )}

          {canEditLanding && !isOff && (
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmTurnOff((v) => !v)}
                data-testid="chat-widget-turn-off-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Power className="w-3.5 h-3.5" />
                চ্যাট উইজেট বন্ধ করুন
              </button>
            </div>
          )}

          {confirmTurnOff && (
            <div
              data-testid="chat-widget-turn-off-confirm"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5"
            >
              <div className="text-sm font-bold text-rose-900">
                সাইটের চ্যাট উইজেট বন্ধ করবেন?
              </div>
              <p className="text-xs text-rose-800">
                বন্ধ করলে পাবলিক সাইটে কোনো চ্যাট উইজেট লোড হবে না। স্টোরের API ও পেমেন্ট সংযোগ সম্পূর্ণ অক্ষুণ্ণ থাকবে।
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
      ) : (
        /* UNLOCKED EDIT MODE */
        <form onSubmit={handleSaveWidget} className="space-y-4 pt-2 border-t border-slate-100" data-testid="chat-widget-form">
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-900">কোন চ্যাট উইজেট ব্যবহার করবেন?</div>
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
                    <span className="text-xs sm:text-sm font-bold leading-snug">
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
              <ol className="space-y-1.5 text-xs sm:text-sm text-teal-900 leading-relaxed list-decimal list-inside">
                <li>একটি মাত্র বাটন (নিচের ডান কোণায়) — ডাবল বাটন বা সংযোগ ত্রুটি ছাড়া চলে।</li>
                <li>গ্রাহক প্যাকেজের দাম জিজ্ঞাসা করলে লাইভ প্যাকেজের আসল দাম উত্তর দেয়।</li>
                <li>চাইলে নিচে ঐচ্ছিক আলাদা এম্বেড কোড দিতে পারেন, অথবা সরাসরি সংরক্ষণ করুন।</li>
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
                ঐচ্ছিক: আলাদা এম্বেড কোড বসাতে চাই
              </label>
            </div>
          )}

          {showEmbedEditor && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                <span>শুধুমাত্র বিশ্বস্ত সার্ভিসের কোড বসান।</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="chat-widget-embed-textarea"
                  className="text-xs font-bold text-slate-800"
                >
                  এম্বেড কোড ({CHAT_WIDGET_PROVIDER_LABELS_BN[selectedProvider]})
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePasteCode()}
                    data-testid="chat-widget-paste-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    পেস্ট
                  </button>
                  {embedCodeInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEmbedCodeInput('');
                        setAllowNonEmbedAnyway(false);
                        textareaRef.current?.focus();
                      }}
                      aria-label="এম্বেড কোড মুছুন"
                      title="এম্বেড কোড মুছুন"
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
                  ঘরটি সিলেক্ট করা আছে — কীবোর্ড থেকে পেস্ট করুন।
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
                    আমি নিশ্চিত, এই কোডটিই সংরক্ষণ করতে চাই
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              data-testid="chat-widget-cancel-btn"
              onClick={() => {
                resetDraftToSaved();
                setIsEditingSection(false);
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="chat-widget-save-btn"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0B3B36] disabled:opacity-50 shadow-xs"
            >
              <Save className="w-4 h-4" />
              {saving
                ? 'সংরক্ষণ হচ্ছে...'
                : selectedProvider === 'none'
                  ? 'চ্যাট উইজেট বন্ধ হিসেবে সংরক্ষণ করুন'
                  : 'সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
