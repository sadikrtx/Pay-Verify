import React from 'react';
import { Link2Off } from 'lucide-react';
import {
  WALLET_META,
  type SessionStatus,
  type SmsMatchResult,
  type StoreLifecycleStatus,
  type WalletMethod,
} from '../types/payment';
import type { StoreConnectionStatus } from '../lib/webhookConnection';
import { PaymentLogo } from './PaymentLogo';

export const WalletMethodChip: React.FC<{ method: WalletMethod | null | undefined }> = ({
  method,
}) => {
  const meta = method ? WALLET_META[method] : undefined;
  if (!method || !meta) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap border bg-slate-100 text-slate-600 border-slate-200">
        নির্বাচিত হয়নি
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-2 pr-2.5 pl-1 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap border"
      style={{
        backgroundColor: meta.softBg,
        color: meta.color,
        borderColor: meta.borderColor,
      }}
    >
      <PaymentLogo method={method} size="sm" />
      <span>{meta.name}</span>
    </span>
  );
};

export const SessionStatusChip: React.FC<{ status: SessionStatus; manual?: boolean }> = ({
  status,
  manual,
}) => {
  const config: Record<SessionStatus, { label: string; classes: string }> = {
    waiting: {
      label: 'অপেক্ষমাণ',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    paid: {
      label: manual ? 'পরিশোধিত (ম্যানুয়াল)' : 'পরিশোধিত',
      classes: 'bg-emerald-50 text-[#059669] border-emerald-200',
    },
    expired: {
      label: 'মেয়াদ শেষ',
      classes: 'bg-rose-50 text-[#E11D48] border-rose-200',
    },
    cancelled: {
      label: 'বাতিল',
      classes: 'bg-slate-100 text-slate-600 border-slate-200',
    },
    failed: {
      label: 'ব্যর্থ',
      classes: 'bg-rose-50 text-[#E11D48] border-rose-200',
    },
  };
  const item = config[status];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${item.classes}`}
    >
      {item.label}
    </span>
  );
};

export const SmsMatchChip: React.FC<{ result: SmsMatchResult }> = ({ result }) => {
  const config: Record<SmsMatchResult, { label: string; classes: string }> = {
    matched: {
      label: 'মিলেছে',
      classes: 'bg-emerald-50 text-[#059669] border-emerald-200',
    },
    unmatched: {
      label: 'মেলেনি',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    duplicate_trxid: {
      label: 'ডুপ্লিকেট TrxID',
      classes: 'bg-rose-50 text-[#E11D48] border-rose-200',
    },
    late: {
      label: 'দেরিতে এসেছে',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
  };
  const item = config[result] || config.unmatched;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${item.classes}`}
    >
      {item.label}
    </span>
  );
};

export const TestModeBadge: React.FC<{ label?: string }> = ({ label = 'TEST' }) => (
  <span
    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide bg-amber-50 text-[#B45309] border border-amber-200 whitespace-nowrap"
    data-testid="test-mode-badge"
  >
    {label}
  </span>
);

export const UnattributedStoreChip: React.FC = () => (
  <span
    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap bg-amber-50 border-amber-200 text-[#B45309]"
    data-testid="unattributed-store-chip"
  >
    <span
      className="w-1.5 h-1.5 rounded-full bg-[#B45309] shrink-0"
      aria-hidden="true"
    />
    <span>স্টোর নির্ধারণ হয়নি</span>
  </span>
);

export const TestResultChip: React.FC<{
  result: 'pending' | 'verified' | 'verified_simulated' | 'failed';
  cancelled?: boolean;
}> = ({ result, cancelled }) => {
  if (cancelled) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap bg-slate-100 text-slate-600 border-slate-200">
        বাতিল হয়েছে
      </span>
    );
  }
  const config: Record<
    'pending' | 'verified' | 'verified_simulated' | 'failed',
    { label: string; classes: string }
  > = {
    pending: {
      label: 'অপেক্ষমাণ',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    verified: {
      label: 'যাচাই হয়েছে',
      classes: 'bg-emerald-50 text-[#059669] border-emerald-200',
    },
    verified_simulated: {
      label: 'সিমুলেশনে যাচাই হয়েছে',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    failed: {
      label: 'ব্যর্থ',
      classes: 'bg-rose-50 text-[#E11D48] border-rose-200',
    },
  };
  const item = config[result] || config.pending;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${item.classes}`}
    >
      {item.label}
    </span>
  );
};

export const StoreStatusPill: React.FC<{
  status: StoreLifecycleStatus;
  testId?: string;
}> = ({ status, testId }) => {
  const config: Record<
    StoreLifecycleStatus,
    { label: string; classes: string }
  > = {
    active: {
      label: 'সক্রিয়',
      classes: 'bg-emerald-50 text-[#059669] border-emerald-200',
    },
    suspended: {
      label: 'স্থগিত',
      classes: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    inactive: {
      label: 'নিষ্ক্রিয়',
      classes: 'bg-slate-100 text-slate-600 border-slate-200',
    },
  };
  const item = config[status] || config.active;
  return (
    <span
      data-testid={testId}
      data-store-status={status}
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap shrink-0 ${item.classes}`}
    >
      {item.label}
    </span>
  );
};

export const StoreConnectionBadge: React.FC<{
  status: StoreConnectionStatus;
  testId?: string;
  compact?: boolean;
}> = ({ status, testId, compact = false }) => {
  if (status.connected) {
    return (
      <span
        data-testid={testId}
        data-connection-state="connected"
        title={status.badgeLabelBn}
        className={`inline-flex items-center gap-1.5 rounded-full border bg-emerald-50 border-emerald-200 text-[#059669] font-semibold max-w-full ${
          compact ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs'
        }`}
      >
        <span
          className="w-2 h-2 rounded-full bg-[#059669] shrink-0"
          aria-hidden="true"
        />
        <span className="truncate">{status.badgeLabelBn}</span>
      </span>
    );
  }

  const isFailed = status.tone === 'failed';
  return (
    <span
      data-testid={testId}
      data-connection-state={isFailed ? 'failed' : 'disconnected'}
      title={status.statusDescriptionBn}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap ${
        compact ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs'
      } ${
        isFailed
          ? 'bg-rose-50 border-rose-200 text-[#E11D48]'
          : 'bg-slate-100 border-slate-200 text-slate-600'
      }`}
    >
      <Link2Off
        className={`w-3.5 h-3.5 shrink-0 ${isFailed ? 'text-[#E11D48]' : 'text-slate-500'}`}
        aria-hidden="true"
      />
      <span>{status.badgeLabelBn}</span>
    </span>
  );
};
