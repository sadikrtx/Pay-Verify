import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  QrCode,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  X,
} from 'lucide-react';
import { usePayVerify } from '../lib/store';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatBanglaDateTime, formatCountdown } from '../lib/money';
import { evaluateDeviceFreshness } from '../lib/platformLogic';
import { filterActivePairingTokens } from '../lib/merchantTruth';
import { buildPairingQrPayload, canPairAnotherDevice, formatLimitBn } from '../lib/planEngine';
import {
  detectNewlyConnectedPhone,
  resolvePairingTokenVisualState,
  type PhoneConnectionSuccessState,
} from '../lib/deviceConnection';
import type { PairingTokenDoc } from '../types/payment';

async function generateQrImageDataUrl(workerBaseUrl: string, code: string): Promise<string> {
  const qrPayload = buildPairingQrPayload(workerBaseUrl, code);
  return QRCode.toDataURL(qrPayload, {
    width: 240,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
}

export const DeviceConnectionView: React.FC = () => {
  const {
    account,
    effectivePlan,
    platformConfig,
    devices,
    pairingTokens,
    deviceRejectedAlerts,
    issueSingleUsePairingToken,
    revokeDevice,
  } = usePayVerify();

  const [deviceName, setDeviceName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [openModalToken, setOpenModalToken] = useState<PairingTokenDoc | null>(null);
  const [modalQrDataUrl, setModalQrDataUrl] = useState<string>('');
  const [justConnected, setJustConnected] = useState<PhoneConnectionSuccessState | null>(null);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedInstallId, setCopiedInstallId] = useState<string | null>(null);
  const [copiedActiveTokenId, setCopiedActiveTokenId] = useState<string | null>(null);

  const mountedAtMsRef = useRef<number>(Date.now());
  const watchedTokensRef = useRef<Map<string, PairingTokenDoc>>(new Map());
  const knownActiveDeviceIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Strictly active devices only — removed/cancelled devices never occupy a row
  const activeDevices = useMemo(() => devices.filter((d) => d.active), [devices]);

  // Strictly active, unused, unexpired pairing tokens (at most 1) — used/expired tokens disappear automatically
  const activePairingTokens = useMemo(
    () => filterActivePairingTokens(pairingTokens, nowMs),
    [pairingTokens, nowMs]
  );

  // Record every active token observed during this view so connection detection works even if the modal is closed
  useEffect(() => {
    for (const tok of activePairingTokens) {
      watchedTokensRef.current.set(tok.id, tok);
    }
  }, [activePairingTokens]);

  // Keep the open modal token synced with live Firestore updates & auto-close on connection
  const liveModalToken = useMemo(() => {
    if (!openModalToken) return null;
    return pairingTokens.find((t) => t.id === openModalToken.id) ?? openModalToken;
  }, [openModalToken, pairingTokens]);

  // Detect State B (phone just connected): auto-close modal, hide token card, show emerald success banner + highlight device
  useEffect(() => {
    if (knownActiveDeviceIdsRef.current === null) {
      knownActiveDeviceIdsRef.current = new Set(activeDevices.map((d) => d.id));
    }

    const detected = detectNewlyConnectedPhone({
      watchedTokensById: watchedTokensRef.current,
      pairingTokens,
      knownActiveDeviceIds: knownActiveDeviceIdsRef.current,
      activeDevices,
      nowMs,
      mountedAtMs: mountedAtMsRef.current,
    });

    // Update known device IDs after evaluating transition
    knownActiveDeviceIdsRef.current = new Set(activeDevices.map((d) => d.id));

    if (detected) {
      // Clear consumed watched tokens so transition triggers once per pairing
      for (const tok of pairingTokens) {
        if (tok.usedAtMs !== null) {
          watchedTokensRef.current.delete(tok.id);
        }
      }
      setOpenModalToken(null);
      setModalQrDataUrl('');
      setJustConnected(detected);
    }
  }, [pairingTokens, activeDevices, nowMs]);

  const pairCheck = useMemo(() => {
    if (!account || !effectivePlan) {
      return { allowed: false, limit: 1, planName: '', reasonBn: null };
    }
    return canPairAnotherDevice(account, effectivePlan, activeDevices.length, nowMs);
  }, [account, effectivePlan, activeDevices.length, nowMs]);

  const issueAndOpenTokenModal = useCallback(
    async (targetDeviceName: string) => {
      setError(null);
      setGenerating(true);
      try {
        const cleanName = targetDeviceName.trim() || 'দোকানের ফোন';
        const { token, qrPayload } = await issueSingleUsePairingToken(cleanName);
        const qrDataUrl = await QRCode.toDataURL(qrPayload, {
          width: 240,
          margin: 2,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        watchedTokensRef.current.set(token.id, token);
        setJustConnected(null);
        setOpenModalToken(token);
        setModalQrDataUrl(qrDataUrl);
        setDeviceName('');
        setCopiedCode(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'এককালীন পেয়ারিং টোকেন তৈরি করা যায়নি।');
      } finally {
        setGenerating(false);
      }
    },
    [issueSingleUsePairingToken]
  );

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await issueAndOpenTokenModal(deviceName);
  };

  // Reopen QR modal for an already-active token using exact same payload (never creates a new token)
  const handleReopenActiveTokenQr = async (tok: PairingTokenDoc) => {
    setError(null);
    setCopiedCode(false);
    watchedTokensRef.current.set(tok.id, tok);
    setOpenModalToken(tok);
    try {
      const qrUrl = await generateQrImageDataUrl(platformConfig.workerBaseUrl, tok.code);
      setModalQrDataUrl(qrUrl);
    } catch {
      setError('QR কোড তৈরি করা যায়নি।');
    }
  };

  // Refresh modal QR if workerBaseUrl updates while modal is open and active
  useEffect(() => {
    if (!liveModalToken) return;
    if (resolvePairingTokenVisualState(liveModalToken, nowMs) !== 'waiting') return;
    let active = true;
    void generateQrImageDataUrl(platformConfig.workerBaseUrl, liveModalToken.code)
      .then((url) => {
        if (active) setModalQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [liveModalToken?.id, liveModalToken?.code, platformConfig.workerBaseUrl]);

  const handleCopyCode = async () => {
    if (!liveModalToken) return;
    const ok = await copyTextToClipboard(liveModalToken.code);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } else {
      setError('কোড কপি করা যায়নি।');
    }
  };

  const handleCopyInstallId = async (deviceId: string, installId: string) => {
    const ok = await copyTextToClipboard(installId);
    if (ok) {
      setCopiedInstallId(deviceId);
      window.setTimeout(() => {
        setCopiedInstallId((curr) => (curr === deviceId ? null : curr));
      }, 2000);
    }
  };

  const handleRevoke = async (deviceId: string) => {
    setError(null);
    setRevokingId(deviceId);
    try {
      await revokeDevice(deviceId);
      setJustConnected((prev) => (prev?.deviceId === deviceId ? null : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ডিভাইস বিচ্ছিন্ন করা যায়নি।');
    } finally {
      setRevokingId(null);
    }
  };

  const modalVisualState = liveModalToken
    ? resolvePairingTokenVisualState(liveModalToken, nowMs)
    : null;
  const modalRemainingMs = liveModalToken
    ? Math.max(0, liveModalToken.expiresAtMs - nowMs)
    : 0;
  const isModalExpiryWarning = modalRemainingMs > 0 && modalRemainingMs <= 120_000;

  return (
    <div className="space-y-6 max-w-4xl" data-testid="device-connection-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">ফোন সংযোগ</h1>
        {effectivePlan && (
          <span className="px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 tabular-nums">
            {`সক্রিয় ডিভাইস: ${activeDevices.length.toLocaleString('bn-BD')} / ${formatLimitBn(effectivePlan.deviceLimit)}`}
          </span>
        )}
      </div>

      {/* State B: Auto-shown emerald success banner when phone connects */}
      {justConnected && (
        <div
          data-testid="phone-connected-banner"
          className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 transition-opacity duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-emerald-950">ফোন সংযুক্ত হয়েছে</div>
              <div className="text-xs font-semibold text-emerald-800 truncate">
                {justConnected.deviceName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setJustConnected(null)}
            aria-label="বন্ধ করুন"
            className="p-2 rounded-lg text-emerald-700 hover:bg-emerald-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Server-reported device_rejected alerts (shown ONLY if any exist) */}
      {deviceRejectedAlerts.length > 0 && (
        <div
          className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-2"
          data-testid="device-rejected-alerts"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-rose-800">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>অঅনুমোদিত বা বাতিল ডিভাইসের সংযোগ চেষ্টা প্রত্যাখ্যাত হয়েছে</span>
          </div>
          <div className="space-y-1.5">
            {deviceRejectedAlerts.slice(0, 5).map((alert) => (
              <div
                key={alert.id}
                className="text-xs text-rose-900 bg-white/80 border border-rose-200/80 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <span>{alert.detail || alert.note}</span>
                <span className="text-rose-700 font-mono tabular-nums">
                  {formatBanglaDateTime(alert.createdAtMs)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Account identity notice */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-teal-50/70 border border-teal-200/80 text-xs text-teal-900">
        <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
        <span>
          অ্যান্ড্রয়েড অ্যাপ শুধু আপনার ড্যাশবোর্ডের এককালীন পেয়ারিং টোকেন দিয়েই যুক্ত হয় — আলাদা কোনো অ্যাপ সাইন-আপ নেই। প্রতিটি টোকেন ১০ মিনিট পর মেয়াদোত্তীর্ণ হয়।
        </span>
      </div>

      {/* State A: Active Pairing Token Card — visible ONLY while unused & unexpired, auto-hides on connect or expiry */}
      {activePairingTokens.length > 0 && (
        <div
          className="bg-white rounded-2xl border border-teal-200 p-4 sm:p-5 space-y-3.5 transition-opacity duration-200"
          data-testid="active-pairing-token-card"
        >
          {activePairingTokens.map((tok) => {
            const remaining = Math.max(0, tok.expiresAtMs - nowMs);
            const isWarning = remaining > 0 && remaining <= 120_000;
            const isCopied = copiedActiveTokenId === tok.id;
            return (
              <div key={tok.id} className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-teal-600 animate-pulse motion-reduce:animate-none shrink-0" />
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      সক্রিয় পেয়ারিং টোকেন
                    </h2>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold font-mono tabular-nums whitespace-nowrap ${
                      isWarning
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-teal-50 border-teal-200 text-teal-800'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{`বাকি ${formatCountdown(remaining)}`}</span>
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-3">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {tok.deviceName || 'দোকানের ফোন'}
                  </div>
                  <code
                    data-testid="active-pairing-token-code"
                    className="font-mono font-bold text-sm sm:text-base tracking-wider text-slate-900 select-all tabular-nums"
                  >
                    {tok.code}
                  </code>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="active-token-copy-btn"
                    onClick={() => {
                      void copyTextToClipboard(tok.code).then((ok) => {
                        if (ok) {
                          setCopiedActiveTokenId(tok.id);
                          window.setTimeout(() => {
                            setCopiedActiveTokenId((curr) => (curr === tok.id ? null : curr));
                          }, 2000);
                        }
                      });
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        <span>কোড কপি করুন</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="active-token-qr-btn"
                    onClick={() => void handleReopenActiveTokenQr(tok)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>QR দেখুন</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* ONE Unified Active Devices Section (each active device shown ONCE) */}
        <div
          className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
          data-testid="connected-devices-section"
        >
          <h2 className="text-base font-bold text-slate-900">সংযুক্ত ডিভাইস</h2>

          {activeDevices.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">কোনো সক্রিয় ফোন নেই</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  এককালীন টোকেন স্ক্যান করে আপনার অ্যান্ড্রয়েড ফোন যুক্ত করুন
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {activeDevices.map((dev, idx) => {
                const freshness = evaluateDeviceFreshness(dev.lastSeenAtMs, nowMs);
                const isCopied = copiedInstallId === dev.id;
                const isHighlightedConnected = Boolean(
                  justConnected &&
                    (justConnected.deviceId === dev.id ||
                      (!justConnected.deviceId && idx === 0))
                );
                return (
                  <div
                    key={dev.id}
                    data-testid={`active-device-card-${dev.id}`}
                    className={`p-4 rounded-2xl border space-y-3 transition-colors duration-200 ${
                      isHighlightedConnected
                        ? 'bg-emerald-50/40 border-emerald-300'
                        : 'bg-slate-50 border-slate-200/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isHighlightedConnected || freshness.status === 'fresh'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <Smartphone className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {dev.name}
                          </div>
                          {dev.model && (
                            <div className="text-[11px] text-slate-500 truncate">{dev.model}</div>
                          )}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
                          freshness.status === 'fresh'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            freshness.status === 'fresh' ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        <span>{freshness.labelBn}</span>
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1 tabular-nums">
                      <div>
                        যুক্ত হওয়ার সময়: {formatBanglaDateTime(dev.pairedAtMs ?? dev.createdAtMs)}
                      </div>
                      <div>শেষ যোগাযোগ: {formatBanglaDateTime(dev.lastSeenAtMs)}</div>
                    </div>

                    {/* Full Install ID with Copy button (never truncated) */}
                    {dev.installId && (
                      <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[11px] font-semibold text-slate-500">Install ID</div>
                          <code
                            data-testid={`device-install-id-${dev.id}`}
                            className="block font-mono text-[11px] text-slate-800 break-all select-all"
                          >
                            {dev.installId}
                          </code>
                        </div>
                        <button
                          type="button"
                          data-testid={`copy-install-id-${dev.id}`}
                          onClick={() => void handleCopyInstallId(dev.id, dev.installId!)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold shrink-0 transition-colors ${
                            isCopied
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 shrink-0" />
                              <span>কপি হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 shrink-0" />
                              <span>কপি</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {freshness.status === 'stale' ? (
                        <span className="text-[11px] text-amber-800">
                          ফোন অফলাইন থাকলে পেমেন্ট নিশ্চিত হতে দেরি হতে পারে
                        </span>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        disabled={revokingId === dev.id}
                        data-testid={`disconnect-device-${dev.id}`}
                        onClick={() => void handleRevoke(dev.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 shrink-0"
                      >
                        <ShieldOff className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {revokingId === dev.id ? 'বিচ্ছিন্ন হচ্ছে...' : 'সংযোগ বিচ্ছিন্ন করুন'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Single-Use 10-Minute Pairing Token Form */}
        <form
          onSubmit={handleGenerate}
          className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">নতুন এককালীন পেয়ারিং টোকেন</h2>

          {!pairCheck.allowed && pairCheck.reasonBn && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {pairCheck.reasonBn}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ফোনের নাম (চেনার জন্য)
            </label>
            <input
              type="text"
              maxLength={64}
              disabled={!pairCheck.allowed}
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="যেমন: দোকানের Android ফোন"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          {!platformConfig.workerBaseUrl && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              প্ল্যাটফর্মের Worker URL এখনো সেট করা হয়নি; QR কোড তৈরি হলেও অ্যাপে Worker URL দরকার হবে।
            </div>
          )}

          <button
            type="submit"
            disabled={generating || !pairCheck.allowed}
            data-testid="issue-pairing-token-btn"
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 transition-colors"
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>
              {generating ? 'টোকেন তৈরি হচ্ছে...' : 'এককালীন পেয়ারিং কোড ও QR তৈরি করুন'}
            </span>
          </button>
        </form>
      </div>

      {/* Single-Use 10-Minute Pairing Token + QR Modal (State A waiting / State C expired; auto-closes in State B) */}
      {liveModalToken && modalVisualState !== 'connected' && (
        <div
          className="pv-modal-backdrop"
          data-testid="pairing-token-modal"
        >
          <div className="pv-modal-sheet sm:max-w-md p-5 sm:p-6 space-y-4">
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">
                এককালীন পেয়ারিং কোড ও QR
              </h2>
              <button
                type="button"
                onClick={() => {
                  setOpenModalToken(null);
                  setModalQrDataUrl('');
                }}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalVisualState === 'expired' ? (
              /* State C: Expired unused — replace dead QR with clear "মেয়াদ শেষ" and regenerate CTA */
              <div className="space-y-4">
                <div className="flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>মেয়াদ শেষ</span>
                  </span>
                </div>

                <div
                  data-testid="pairing-modal-expired-box"
                  className="rounded-2xl bg-amber-50/70 border border-amber-200 p-6 text-center space-y-2"
                >
                  <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
                    <Clock className="w-6 h-6" />
                  </div>
                  <div className="text-base font-bold text-amber-950">মেয়াদ শেষ</div>
                </div>

                {pairCheck.allowed ? (
                  <button
                    type="button"
                    disabled={generating}
                    data-testid="regenerate-expired-token-btn"
                    onClick={() =>
                      void issueAndOpenTokenModal(liveModalToken.deviceName || 'দোকানের ফোন')
                    }
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 transition-colors"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    <span>{generating ? 'টোকেন তৈরি হচ্ছে...' : 'নতুন কোড তৈরি করুন'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenModalToken(null);
                      setModalQrDataUrl('');
                    }}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50"
                  >
                    বন্ধ করুন
                  </button>
                )}
              </div>
            ) : (
              /* State A: Waiting to connect — countdown pill, large centered QR, phone name, code + copy, live waiting indicator */
              <>
                <div className="flex justify-center">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold font-mono tabular-nums ${
                      isModalExpiryWarning
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-teal-50 border-teal-200 text-teal-800'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{`বাকি ${formatCountdown(modalRemainingMs)}`}</span>
                  </span>
                </div>

                <div className="flex flex-col items-center space-y-2.5">
                  <div className="p-3.5 rounded-2xl bg-white border border-slate-200">
                    {modalQrDataUrl ? (
                      <img
                        src={modalQrDataUrl}
                        alt="এককালীন ফোন পেয়ারিং QR কোড"
                        className="w-52 h-52 sm:w-56 sm:h-56 object-contain"
                      />
                    ) : (
                      <div className="w-52 h-52 sm:w-56 sm:h-56 rounded-xl bg-slate-50" />
                    )}
                  </div>
                  <div className="text-sm font-bold text-slate-900">
                    {liveModalToken.deviceName || 'দোকানের ফোন'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={liveModalToken.code}
                    aria-label="এককালীন পেয়ারিং কোড"
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-mono text-sm font-bold tracking-wider text-slate-900 tabular-nums"
                  />
                  <button
                    type="button"
                    data-testid="modal-copy-code-btn"
                    onClick={() => void handleCopyCode()}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        <span>কপি</span>
                      </>
                    )}
                  </button>
                </div>

                <div
                  data-testid="qr-modal-waiting-indicator"
                  className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-teal-50/70 border border-teal-200/70 text-xs font-semibold text-teal-900"
                >
                  <span className="w-2 h-2 rounded-full bg-teal-600 animate-pulse motion-reduce:animate-none shrink-0" />
                  <span>ফোনে স্ক্যানের অপেক্ষায় আছি...</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
