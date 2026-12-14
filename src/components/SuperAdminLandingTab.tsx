import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  Edit3,
  Eye,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Lock,
  Megaphone,
  Monitor,
  Phone,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { BENEFIT_ICON_OPTIONS, normalizeLandingConfig } from '../lib/landingConfig';
import { selectMarketingVisiblePlans } from '../lib/funnelLogic';
import { formatBanglaDateTime } from '../lib/money';
import { resolveStoreCheckoutOptions } from '../lib/checkoutFlow';
import {
  PLATFORM_SUBSCRIPTION_STORE_ID,
  WALLET_META,
  type BenefitIconKey,
  type HeroMediaType,
  type LandingPageConfig,
  type PayPlatformConfig,
} from '../types/payment';
import { BanglaDateInput } from './BanglaDateInput';
import { PublicLandingPage } from './PublicLandingPage';

async function compressImageFileToDataUrl(
  file: File,
  maxWidth: number,
  maxBytes: number
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('সঠিক ছবির ফাইল বেছে নিন (PNG, JPG বা WebP)।'));
    el.src = rawDataUrl;
  });

  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ছবি প্রসেস করা যায়নি।');
  ctx.drawImage(img, 0, 0, width, height);

  for (const quality of [0.85, 0.72, 0.58, 0.45]) {
    const candidate = canvas.toDataURL('image/webp', quality);
    if (candidate.length <= maxBytes && candidate.startsWith('data:image/')) {
      return candidate;
    }
  }
  const pngFallback = canvas.toDataURL('image/jpeg', 0.65);
  if (pngFallback.length > maxBytes) {
    throw new Error('ছবির সাইজ বেশি বড়। ছোট রেজোলিউশনের ছবি দিন অথবা HTTPS URL ব্যবহার করুন।');
  }
  return pngFallback;
}

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type EditableLandingSection =
  | 'announcement'
  | 'hero'
  | 'how_it_works'
  | 'benefits'
  | 'faqs'
  | 'support_brand'
  | 'final_cta';

const HERO_MEDIA_LABELS_BN: Record<HeroMediaType, string> = {
  three_step: '৩-ধাপ ভিজ্যুয়াল',
  image: 'ছবি',
  video: 'ভিডিও (MP4 / YouTube)',
};

export interface SuperAdminLandingTabProps {
  onNavigateTab?: (tab: 'plans' | 'platform_store') => void;
}

export const SuperAdminLandingTab: React.FC<SuperAdminLandingTabProps> = ({ onNavigateTab }) => {
  const {
    platformConfig,
    plans,
    plansLoading,
    plansError,
    retryLoadPlans,
    allStores,
    canAdmin,
    adminSavePlatformSettings,
  } = usePayVerify();
  const canEditLanding = canAdmin('landing', 'edit');

  const [editingSection, setEditingSection] = useState<EditableLandingSection | null>(null);

  const [brandLogoUrl, setBrandLogoUrl] = useState(platformConfig.brandLogoUrl);
  const [brandLogoDataUrl, setBrandLogoDataUrl] = useState(platformConfig.brandLogoDataUrl);
  const [supportWhatsApp, setSupportWhatsApp] = useState(platformConfig.supportWhatsApp);
  const [supportPhone, setSupportPhone] = useState(platformConfig.supportPhone);
  const [draft, setDraft] = useState<LandingPageConfig>(() =>
    normalizeLandingConfig(platformConfig.landing)
  );
  const [offerEndLocal, setOfferEndLocal] = useState(() =>
    toDatetimeLocalValue(platformConfig.landing.announcement.offerEndsAtMs)
  );

  const [showPreview, setShowPreview] = useState(true);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [savingSection, setSavingSection] = useState<EditableLandingSection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const syncDraftFromPlatform = () => {
    setBrandLogoUrl(platformConfig.brandLogoUrl);
    setBrandLogoDataUrl(platformConfig.brandLogoDataUrl);
    setSupportWhatsApp(platformConfig.supportWhatsApp);
    setSupportPhone(platformConfig.supportPhone);
    const normalized = normalizeLandingConfig(platformConfig.landing);
    setDraft(normalized);
    setOfferEndLocal(toDatetimeLocalValue(normalized.announcement.offerEndsAtMs));
  };

  useEffect(() => {
    syncDraftFromPlatform();
  }, [platformConfig]);

  const savedNormalizedLanding = useMemo(
    () => normalizeLandingConfig(platformConfig.landing),
    [platformConfig.landing]
  );

  const previewPlatformConfig: PayPlatformConfig = useMemo(
    () => ({
      ...platformConfig,
      brandLogoUrl: brandLogoUrl.trim(),
      brandLogoDataUrl,
      supportWhatsApp: supportWhatsApp.trim(),
      supportPhone: supportPhone.trim(),
      landing: {
        ...draft,
        announcement: {
          ...draft.announcement,
          offerEndsAtMs: offerEndLocal ? new Date(offerEndLocal).getTime() || null : null,
        },
      },
    }),
    [platformConfig, brandLogoUrl, brandLogoDataUrl, supportWhatsApp, supportPhone, draft, offerEndLocal]
  );

  const marketingPlans = useMemo(() => selectMarketingVisiblePlans(plans), [plans]);

  const platformStore = useMemo(
    () =>
      allStores.find(
        (s) => s.id === PLATFORM_SUBSCRIPTION_STORE_ID || s.type === 'platform'
      ) || null,
    [allStores]
  );

  const activePlatformWallets = useMemo(() => {
    if (!platformStore) return [];
    return resolveStoreCheckoutOptions({
      numberEnabled: platformStore.numberEnabled,
      numbers: platformStore.numbers,
      paymentAccounts: platformStore.paymentAccounts,
    });
  }, [platformStore]);

  const openSectionEdit = (sec: EditableLandingSection) => {
    syncDraftFromPlatform();
    setError(null);
    setNotice(null);
    setEditingSection(sec);
  };

  const cancelSectionEdit = () => {
    syncDraftFromPlatform();
    setError(null);
    setEditingSection(null);
  };

  const handleUploadBrandLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 256, 62_000);
      setBrandLogoDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লোগো আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const handleUploadHeroMediaImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'hero' | 'poster'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 960, 190_000);
      setDraft((prev) => ({
        ...prev,
        hero: {
          ...prev.hero,
          ...(target === 'hero' ? { imageDataUrl: dataUrl } : { videoPosterDataUrl: dataUrl }),
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const moveBenefit = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draft.benefits.length) return;
    setDraft((prev) => {
      const next = [...prev.benefits];
      const [item] = next.splice(index, 1);
      next.splice(nextIdx, 0, item);
      return { ...prev, benefits: next };
    });
  };

  const moveFaq = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draft.faqs.length) return;
    setDraft((prev) => {
      const next = [...prev.faqs];
      const [item] = next.splice(index, 1);
      next.splice(nextIdx, 0, item);
      return { ...prev, faqs: next };
    });
  };

  const saveSingleSection = async (section: EditableLandingSection) => {
    if (!canEditLanding) return;
    setError(null);
    setNotice(null);
    setSavingSection(section);

    try {
      const base = normalizeLandingConfig(platformConfig.landing);

      if (section === 'support_brand') {
        await adminSavePlatformSettings(
          {
            brandLogoUrl: brandLogoUrl.trim(),
            brandLogoDataUrl,
            supportWhatsApp: supportWhatsApp.trim(),
            supportPhone: supportPhone.trim(),
          },
          'সাপোর্ট ও ব্র্যান্ড সেটিংস আপডেট'
        );
        setNotice('সাপোর্ট ও ব্র্যান্ড সেটিংস সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'announcement') {
        const offerEndsAtMs = offerEndLocal ? new Date(offerEndLocal).getTime() : null;
        const cleanLanding = normalizeLandingConfig({
          ...base,
          announcement: {
            ...draft.announcement,
            offerEndsAtMs:
              offerEndsAtMs && Number.isFinite(offerEndsAtMs) ? Math.trunc(offerEndsAtMs) : null,
          },
        });
        await adminSavePlatformSettings(
          { landing: cleanLanding },
          'ঘোষণা বার সেটিংস আপডেট'
        );
        setNotice('ঘোষণা বার সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'hero') {
        const cleanLanding = normalizeLandingConfig({
          ...base,
          hero: draft.hero,
        });
        await adminSavePlatformSettings({ landing: cleanLanding }, 'হিরো সেকশন আপডেট');
        setNotice('হিরো সেকশন সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'how_it_works') {
        const cleanLanding = normalizeLandingConfig({
          ...base,
          howItWorksSteps: draft.howItWorksSteps,
        });
        await adminSavePlatformSettings({ landing: cleanLanding }, 'কীভাবে কাজ করে ধাপসমূহ আপডেট');
        setNotice('কীভাবে কাজ করে সেকশন সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'benefits') {
        const cleanLanding = normalizeLandingConfig({
          ...base,
          benefits: draft.benefits,
        });
        await adminSavePlatformSettings({ landing: cleanLanding }, 'সুবিধাসমূহ আপডেট');
        setNotice('সুবিধাসমূহ সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'faqs') {
        const cleanLanding = normalizeLandingConfig({
          ...base,
          faqs: draft.faqs,
        });
        await adminSavePlatformSettings({ landing: cleanLanding }, 'সচরাচর জিজ্ঞাসা (FAQ) আপডেট');
        setNotice('সচরাচর জিজ্ঞাসা (FAQ) সংরক্ষিত হয়েছে।');
        setEditingSection(null);
        return;
      }

      if (section === 'final_cta') {
        const cleanLanding = normalizeLandingConfig({
          ...base,
          finalCtaHeadline: draft.finalCtaHeadline,
          finalCtaButtonText: draft.finalCtaButtonText,
        });
        await adminSavePlatformSettings({ landing: cleanLanding }, 'শেষ ব্যানার আপডেট');
        setNotice('শেষ ব্যানার সংরক্ষিত হয়েছে।');
        setEditingSection(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingSection(null);
    }
  };

  const renderSectionActions = (
    sec: EditableLandingSection,
    testIdPrefix: string
  ) => {
    if (!canEditLanding) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-500">
          <Lock className="w-3 h-3" />
          শুধুমাত্র দেখার অনুমতি
        </span>
      );
    }
    if (editingSection === sec) {
      return (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={savingSection !== null}
            onClick={cancelSectionEdit}
            data-testid={`${testIdPrefix}-cancel-btn`}
            className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={savingSection !== null}
            onClick={() => void saveSingleSection(sec)}
            data-testid={`${testIdPrefix}-save-btn`}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSection === sec ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      );
    }
    return (
      <button
        type="button"
        onClick={() => openSectionEdit(sec)}
        data-testid={`${testIdPrefix}-edit-btn`}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shrink-0"
      >
        <Edit3 className="w-3.5 h-3.5" />
        সম্পাদনা
      </button>
    );
  };

  const emptyHiddenLabel = 'সেট করা নেই (সাইটে লুকানো)';

  return (
    <div className="space-y-4" data-testid="super-admin-landing-tab">
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Header bar (NO global Save button — each section saves independently) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-slate-900">ল্যান্ডিং পেজ / বিজ্ঞাপন সম্পাদক</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            প্রতিটি অংশ লক করা অবস্থায় রয়েছে। যে অংশ বদলাতে চান কেবল সেই অংশের «সম্পাদনা» বাটনে ক্লিক করে সংরক্ষণ করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          data-testid="toggle-landing-preview-btn"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Eye className="w-4 h-4" />
          {showPreview ? 'প্রিভিউ লুকান' : 'লাইভ প্রিভিউ দেখুন'}
        </button>
      </div>

      {/* 1. ঘোষণা বার */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-announcement">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Megaphone className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">ঘোষণা বার</h3>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                savedNormalizedLanding.announcement.enabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              {savedNormalizedLanding.announcement.enabled ? 'চালু' : 'বন্ধ'}
            </span>
          </div>
          {renderSectionActions('announcement', 'landing-announcement')}
        </div>

        {editingSection !== 'announcement' ? (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 space-y-1">
            <div>
              <span className="text-slate-500">ঘোষণার লেখা:</span>{' '}
              <span className="font-semibold text-slate-900">
                {savedNormalizedLanding.announcement.text.trim() || emptyHiddenLabel}
              </span>
            </div>
            <div>
              <span className="text-slate-500">অফার শেষের সময়:</span>{' '}
              <span className="font-semibold text-slate-900">
                {savedNormalizedLanding.announcement.offerEndsAtMs
                  ? formatBanglaDateTime(savedNormalizedLanding.announcement.offerEndsAtMs)
                  : 'নির্ধারিত নেই'}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.announcement.enabled}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    announcement: { ...prev.announcement, enabled: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-teal-600"
              />
              পাবলিক পেজে ঘোষণা বার চালু রাখুন
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ঘোষণার লেখা</label>
                <input
                  type="text"
                  maxLength={200}
                  value={draft.announcement.text}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      announcement: { ...prev.announcement, text: e.target.value },
                    }))
                  }
                  placeholder="যেমন: নতুন মার্চেন্টদের জন্য বাৎসরিক প্যাকেজে বিশেষ ছাড়"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  অফার শেষের তারিখ ও সময় (ঐচ্ছিক)
                </label>
                <BanglaDateInput
                  mode="datetime"
                  value={offerEndLocal}
                  onChange={setOfferEndLocal}
                  clearable
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. হিরো */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-hero">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Sparkles className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">হিরো</h3>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
              {HERO_MEDIA_LABELS_BN[savedNormalizedLanding.hero.mediaType]}
            </span>
          </div>
          {renderSectionActions('hero', 'landing-hero')}
        </div>

        {editingSection !== 'hero' ? (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 space-y-1">
            <div>
              <span className="text-slate-500">মূল শিরোনাম:</span>{' '}
              <span className="font-bold text-slate-900">{savedNormalizedLanding.hero.headline}</span>
            </div>
            <div>
              <span className="text-slate-500">সহায়ক লাইন:</span>{' '}
              <span>{savedNormalizedLanding.hero.supportingLine}</span>
            </div>
            <div>
              <span className="text-slate-500">মূল বাটন:</span>{' '}
              <span className="font-semibold text-teal-800">{savedNormalizedLanding.hero.ctaText}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">মূল শিরোনাম</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={draft.hero.headline}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      hero: { ...prev.hero, headline: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">মূল বাটনের লেখা</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draft.hero.ctaText}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      hero: { ...prev.hero, ctaText: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সহায়ক লাইন (১ লাইন)
                </label>
                <input
                  type="text"
                  maxLength={260}
                  value={draft.hero.supportingLine}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      hero: { ...prev.hero, supportingLine: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="text-xs font-bold text-slate-700">হিরো মিডিয়ার ধরন</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'three_step', label: '৩-ধাপ ভিজ্যুয়াল (ডিফল্ট)', icon: CheckCircle2 },
                    { id: 'image', label: 'ছবি', icon: ImageIcon },
                    { id: 'video', label: 'ভিডিও (MP4 বা YouTube)', icon: Video },
                  ] as Array<{
                    id: HeroMediaType;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = draft.hero.mediaType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          hero: { ...prev.hero, mediaType: opt.id },
                        }))
                      }
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-teal-50 border-teal-500 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {draft.hero.mediaType === 'image' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ছবির HTTPS লিংক
                    </label>
                    <input
                      type="url"
                      value={draft.hero.imageUrl}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          hero: { ...prev.hero, imageUrl: e.target.value },
                        }))
                      }
                      placeholder="https://example.com/hero.jpg"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      অথবা ছবি আপলোড করুন
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        ছবি বেছে নিন
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void handleUploadHeroMediaImage(e, 'hero')}
                          className="hidden"
                        />
                      </label>
                      {draft.hero.imageDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              hero: { ...prev.hero, imageDataUrl: '' },
                            }))
                          }
                          className="text-xs font-semibold text-rose-700"
                        >
                          ছবি সরান
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {draft.hero.mediaType === 'video' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ভিডিও লিংক (MP4 বা YouTube লিংক)
                    </label>
                    <input
                      type="url"
                      value={draft.hero.videoUrl}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          hero: { ...prev.hero, videoUrl: e.target.value },
                        }))
                      }
                      placeholder="https://youtu.be/... অথবা https://example.com/demo.mp4"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      পোস্টার ছবির লিংক
                    </label>
                    <input
                      type="url"
                      value={draft.hero.videoPosterUrl}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          hero: { ...prev.hero, videoPosterUrl: e.target.value },
                        }))
                      }
                      placeholder="https://example.com/poster.jpg"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      অথবা পোস্টার আপলোড করুন
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        পোস্টার আপলোড
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void handleUploadHeroMediaImage(e, 'poster')}
                          className="hidden"
                        />
                      </label>
                      {draft.hero.videoPosterDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              hero: { ...prev.hero, videoPosterDataUrl: '' },
                            }))
                          }
                          className="text-xs font-semibold text-rose-700"
                        >
                          পোস্টার সরান
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. কীভাবে কাজ করে */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-how-it-works">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">কীভাবে কাজ করে (৩টি ধাপ)</h3>
          </div>
          {renderSectionActions('how_it_works', 'landing-how-it-works')}
        </div>

        {editingSection !== 'how_it_works' ? (
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {savedNormalizedLanding.howItWorksSteps.map((step, idx) => (
              <li
                key={idx}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-800"
              >
                <span className="font-bold text-teal-700">
                  ধাপ {(idx + 1).toLocaleString('bn-BD')}:
                </span>{' '}
                {step}
              </li>
            ))}
          </ol>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            {[0, 1, 2].map((idx) => (
              <div key={idx}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ধাপ {(idx + 1).toLocaleString('bn-BD')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={draft.howItWorksSteps[idx]}
                  onChange={(e) => {
                    const nextSteps = [...draft.howItWorksSteps] as [string, string, string];
                    nextSteps[idx] = e.target.value;
                    setDraft((prev) => ({ ...prev, howItWorksSteps: nextSteps }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. সুবিধাসমূহ */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-benefits">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              সুবিধাসমূহ ({savedNormalizedLanding.benefits.length.toLocaleString('bn-BD')}টি সারি)
            </h3>
          </div>
          {renderSectionActions('benefits', 'landing-benefits')}
        </div>

        {editingSection !== 'benefits' ? (
          <ul className="space-y-1.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            {savedNormalizedLanding.benefits.map((b) => (
              <li key={b.id} className="text-xs text-slate-800 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0" />
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex justify-end">
              <button
                type="button"
                disabled={draft.benefits.length >= 12}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    benefits: [
                      ...prev.benefits,
                      { id: `ben_${Date.now()}`, icon: 'shield', text: '' },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                নতুন সুবিধা যোগ করুন
              </button>
            </div>
            <div className="space-y-2">
              {draft.benefits.map((b, idx) => (
                <div key={b.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <select
                    aria-label="সুবিধার আইকন"
                    value={b.icon}
                    onChange={(e) => {
                      const icon = e.target.value as BenefitIconKey;
                      setDraft((prev) => ({
                        ...prev,
                        benefits: prev.benefits.map((item, i) =>
                          i === idx ? { ...item, icon } : item
                        ),
                      }));
                    }}
                    className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white shrink-0"
                  >
                    {BENEFIT_ICON_OPTIONS.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.labelBn}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={b.text}
                    onChange={(e) => {
                      const text = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        benefits: prev.benefits.map((item, i) =>
                          i === idx ? { ...item, text } : item
                        ),
                      }));
                    }}
                    placeholder="সুবিধার সংক্ষিপ্ত লাইন"
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBenefit(idx, -1)}
                      aria-label="সুবিধাটি উপরে নিন"
                      title="উপরে নিন"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.benefits.length - 1}
                      onClick={() => moveBenefit(idx, 1)}
                      aria-label="সুবিধাটি নিচে নিন"
                      title="নিচে নিন"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={draft.benefits.length <= 1}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          benefits: prev.benefits.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="সুবিধাটি মুছুন"
                      title="মুছুন"
                      className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 5. প্ল্যান (প্ল্যান পাতায় লিংক — এখানে ডুপ্লিকেট সম্পাদনা নয়) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3" data-testid="landing-section-plans-link">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">প্ল্যান</h3>
          </div>
          <p className="text-xs text-slate-600">
            ল্যান্ডিং পেজে বর্তমানে দৃশ্যমান প্ল্যান:{' '}
            <strong className="text-slate-900">
              {marketingPlans.length.toLocaleString('bn-BD')}টি
            </strong>
            {marketingPlans.length > 0 && ` (${marketingPlans.map((p) => p.name).join(', ')})`}
          </p>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            data-testid="landing-goto-plans-btn"
            onClick={() => onNavigateTab('plans')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 hover:bg-slate-100 shrink-0"
          >
            প্ল্যান পাতায় যান
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </section>

      {/* 6. সচরাচর জিজ্ঞাসা (FAQ) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-faqs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              সচরাচর জিজ্ঞাসা (FAQ) ({savedNormalizedLanding.faqs.length.toLocaleString('bn-BD')}টি)
            </h3>
          </div>
          {renderSectionActions('faqs', 'landing-faqs')}
        </div>

        {editingSection !== 'faqs' ? (
          <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            {savedNormalizedLanding.faqs.length === 0 ? (
              <div className="text-xs text-slate-500">কোনো প্রশ্ন যোগ করা হয়নি</div>
            ) : (
              savedNormalizedLanding.faqs.map((faq) => (
                <div key={faq.id} className="text-xs">
                  <div className="font-bold text-slate-900">{faq.question}</div>
                  <div className="text-slate-600 line-clamp-1">{faq.answer}</div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex justify-end">
              <button
                type="button"
                disabled={draft.faqs.length >= 20}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    faqs: [...prev.faqs, { id: `faq_${Date.now()}`, question: '', answer: '' }],
                  }))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                নতুন প্রশ্ন যোগ করুন
              </button>
            </div>
            <div className="space-y-3">
              {draft.faqs.map((faq, idx) => (
                <div
                  key={faq.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      maxLength={180}
                      value={faq.question}
                      onChange={(e) => {
                        const question = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          faqs: prev.faqs.map((item, i) =>
                            i === idx ? { ...item, question } : item
                          ),
                        }));
                      }}
                      placeholder="প্রশ্ন লিখুন"
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveFaq(idx, -1)}
                      aria-label="প্রশ্নটি উপরে নিন"
                      title="উপরে নিন"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.faqs.length - 1}
                      onClick={() => moveFaq(idx, 1)}
                      aria-label="প্রশ্নটি নিচে নিন"
                      title="নিচে নিন"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          faqs: prev.faqs.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="প্রশ্নটি মুছুন"
                      title="মুছুন"
                      className="p-1.5 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    required
                    maxLength={600}
                    value={faq.answer}
                    onChange={(e) => {
                      const answer = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        faqs: prev.faqs.map((item, i) =>
                          i === idx ? { ...item, answer } : item
                        ),
                      }));
                    }}
                    placeholder="উত্তর লিখুন"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 7. পেমেন্ট মাধ্যম (প্ল্যাটফর্ম স্টোরে লিংক) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3" data-testid="landing-section-payment-methods-link">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">পেমেন্ট মাধ্যম</h3>
          </div>
          <p className="text-xs text-slate-600">
            সাবস্ক্রিপশন চেকআউটে সক্রিয় মাধ্যম:{' '}
            <strong className="text-slate-900">
              {activePlatformWallets.length > 0
                ? activePlatformWallets
                    .map((w) => WALLET_META[w.method].name)
                    .join(', ')
                : 'কোনো পেমেন্ট নম্বর সক্রিয় নেই'}
            </strong>
          </p>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            data-testid="landing-goto-platform-store-btn"
            onClick={() => onNavigateTab('platform_store')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 hover:bg-slate-100 shrink-0"
          >
            প্ল্যাটফর্ম স্টোর পাতায় যান
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </section>

      {/* 8. সাপোর্ট ও ব্র্যান্ড */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-support-brand">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">সাপোর্ট ও ব্র্যান্ড</h3>
          </div>
          {renderSectionActions('support_brand', 'landing-support-brand')}
        </div>

        {editingSection !== 'support_brand' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-500 block">ব্র্যান্ড লোগো</span>
              <span className="font-semibold text-slate-900">
                {platformConfig.brandLogoDataUrl || platformConfig.brandLogoUrl
                  ? 'কাস্টম লোগো সেট করা আছে'
                  : 'ডিফল্ট PayVerify লোগো'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">সাপোর্ট হোয়াটসঅ্যাপ</span>
              <span className="font-semibold text-slate-900">
                {platformConfig.supportWhatsApp.trim() || emptyHiddenLabel}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">সাপোর্ট ফোন নম্বর</span>
              <span className="font-semibold text-slate-900">
                {platformConfig.supportPhone.trim() || emptyHiddenLabel}
              </span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                নিজের লোগো আপলোড বা HTTPS লিংক
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  লোগো আপলোড
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUploadBrandLogo(e)}
                    className="hidden"
                  />
                </label>
                {brandLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setBrandLogoDataUrl('')}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    লোগো সরান
                  </button>
                )}
              </div>
              <input
                type="url"
                value={brandLogoUrl}
                onChange={(e) => setBrandLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png (ঐচ্ছিক)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সাপোর্ট হোয়াটসঅ্যাপ নম্বর
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={supportWhatsApp}
                  onChange={(e) => setSupportWhatsApp(e.target.value)}
                  placeholder="017XXXXXXXX (ফাঁকা রাখলে লুকানো)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সাপোর্ট ফোন নম্বর
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={supportPhone}
                  onChange={(e) => setSupportPhone(e.target.value)}
                  placeholder="017XXXXXXXX (ফাঁকা রাখলে লুকানো)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 9. শেষ ব্যানার */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4" data-testid="landing-section-final-cta">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">শেষ ব্যানার</h3>
          {renderSectionActions('final_cta', 'landing-final-cta')}
        </div>

        {editingSection !== 'final_cta' ? (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 space-y-1">
            <div>
              <span className="text-slate-500">শিরোনাম:</span>{' '}
              <span className="font-bold text-slate-900">{savedNormalizedLanding.finalCtaHeadline}</span>
            </div>
            <div>
              <span className="text-slate-500">বাটনের লেখা:</span>{' '}
              <span className="font-semibold text-teal-800">{savedNormalizedLanding.finalCtaButtonText}</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                শেষ ব্যানারের শিরোনাম
              </label>
              <input
                type="text"
                maxLength={180}
                value={draft.finalCtaHeadline}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, finalCtaHeadline: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                শেষ বাটনের লেখা
              </label>
              <input
                type="text"
                maxLength={60}
                value={draft.finalCtaButtonText}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, finalCtaButtonText: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>
        )}
      </section>

      {/* Live Preview Panel with Desktop / Mobile Toggle */}
      {showPreview && (
        <div
          className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
          data-testid="landing-live-preview-panel"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
            <span className="text-sm font-bold text-slate-900">লাইভ প্রিভিউ (সংরক্ষণের আগে দেখুন)</span>
            <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                data-testid="preview-desktop-btn"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  previewViewport === 'desktop'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                ডেস্কটপ
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                data-testid="preview-mobile-btn"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  previewViewport === 'mobile'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                মোবাইল
              </button>
            </div>
          </div>

          <div className="p-4 bg-slate-100/80 flex justify-center">
            <div
              className={`bg-[#FFF9EC] border border-slate-300 rounded-2xl overflow-y-auto max-h-[680px] shadow-md transition-all ${
                previewViewport === 'mobile' ? 'w-[375px] max-w-full' : 'w-full'
              }`}
            >
              <PublicLandingPage
                platformConfig={previewPlatformConfig}
                plans={plans}
                plansLoading={plansLoading}
                plansError={plansError}
                onRetryLoadPlans={retryLoadPlans}
                onSelectPaidPlan={() => {}}
                onStartTrial={() => {}}
                previewMode={previewViewport}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
