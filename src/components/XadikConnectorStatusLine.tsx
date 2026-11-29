import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Plug } from 'lucide-react';
import { usePayVerify } from '../lib/store';
import type { XadikConnectorStatus } from '../lib/workerClient';

interface XadikConnectorStatusLineProps {
  storeId: string;
  onOpenConnector: () => void;
}

/**
 * Slim status line shown ONLY to Super Admin on the platform subscription store
 * (SuperAdminPlatformStoreTab and StoreSettingsView for that store only).
 * Regular merchant stores NEVER render this component.
 */
export const XadikConnectorStatusLine: React.FC<XadikConnectorStatusLineProps> = ({
  storeId,
  onOpenConnector,
}) => {
  const { account, getXadikConnectorStatus } = usePayVerify();
  const isSuperAdmin = Boolean(account?.isSuperAdmin);

  const [status, setStatus] = useState<XadikConnectorStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin || !storeId) return;
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    void getXadikConnectorStatus(storeId)
      .then((res) => {
        if (!cancelled) setStatus(res);
      })
      .catch(() => {
        if (!cancelled) {
          setStatus(null);
          setLoadFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, storeId, getXadikConnectorStatus]);

  if (!isSuperAdmin) return null;

  return (
    <div
      data-testid="xadik-connector-slim-status-line"
      className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            status?.connected
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
              : 'bg-slate-100 border border-slate-200 text-slate-600'
          }`}
        >
          {status?.connected ? (
            <CheckCircle2 className="w-4.5 h-4.5" />
          ) : (
            <Plug className="w-4.5 h-4.5" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className="font-bold text-slate-900">XADIK AI Connector:</span>
          {loading ? (
            <span className="text-slate-700">যাচাই হচ্ছে...</span>
          ) : status?.connected ? (
            <span className="px-3 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 font-semibold">
              সংযুক্ত ✓
            </span>
          ) : loadFailed ? (
            <span className="px-3 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-sm text-amber-900 font-semibold">
              স্ট্যাটাস যাচাই প্রয়োজন
            </span>
          ) : (
            <span className="px-3 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-sm text-slate-700 font-semibold">
              সংযুক্ত নয়
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenConnector}
        data-testid="open-xadik-connector-from-store-btn"
        className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 shrink-0 transition-colors"
      >
        Connector খুলুন
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
};
