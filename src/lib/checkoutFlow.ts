import { normalizeBdPhone } from './money';
import { sanitizeRedirectUrl } from './platformLogic';
import {
  STORE_SOCIAL_LINK_KEYS,
  WALLET_META,
  WALLET_METHODS,
  type MethodNumberEntry,
  type NormalizedPaymentAccountsMap,
  type NumberAccountType,
  type PaymentActionType,
  type PaymentAccountsMap,
  type PaymentCategoryKey,
  type PaymentPageTheme,
  type PayStoreDoc,
  type StoreBankDetails,
  type StoreBanglaQrConfig,
  type StorePaymentCategories,
  type StoreSocialLinkKey,
  type StoreSocialLinks,
  type WalletEnabledMap,
  type WalletMethod,
  type WalletNumbersMap,
  type WorkerSessionStatusResponse,
} from '../types/payment';

export const CHECKOUT_METHODS: WalletMethod[] = WALLET_METHODS;
const ALL_SESSION_METHODS: WalletMethod[] = WALLET_METHODS;

export interface CheckoutMethodBrand {
  id: WalletMethod;
  name: string;
  nameBn: string;
  primaryHex: string;
  darkHex: string;
  surfaceTint: string;
  borderTint: string;
  stepsBn: (accountType: NumberAccountType, formattedAmount: string) => string[];
}

export const CHECKOUT_METHOD_BRANDS: Record<WalletMethod, CheckoutMethodBrand> = {
  bkash: {
    id: 'bkash',
    name: 'bKash',
    nameBn: 'বিকাশ',
    primaryHex: '#E2136E',
    darkHex: '#B60D57',
    surfaceTint: '#FDF2F8',
    borderTint: '#FBCFE8',
    stepsBn: (accountType, formattedAmount) => [
      'আপনার ফোনে bKash অ্যাপ খুলুন এবং পিন দিয়ে লগইন করুন।',
      accountType === 'agent'
        ? 'হোম স্ক্রিন থেকে "Cash Out" (ক্যাশ আউট) অপশন বেছে নিন।'
        : 'হোম স্ক্রিন থেকে "Send Money" (সেন্ড মানি) অপশন বেছে নিন।',
      `উপরে দেখানো নম্বরটি দিন এবং ঠিক ${formattedAmount} পাঠিয়ে নিশ্চিত করুন।`,
      'পেমেন্ট সফল হলে SMS বা অ্যাপ থেকে পাওয়া Transaction ID নিচে লিখে ভেরিফাই করুন।',
    ],
  },
  nagad: {
    id: 'nagad',
    name: 'Nagad',
    nameBn: 'নগদ',
    primaryHex: '#E04F16',
    darkHex: '#B83D0D',
    surfaceTint: '#FFF7ED',
    borderTint: '#FED7AA',
    stepsBn: (accountType, formattedAmount) => [
      'আপনার ফোনে Nagad অ্যাপ খুলুন এবং পিন দিয়ে লগইন করুন।',
      accountType === 'agent'
        ? 'হোম স্ক্রিন থেকে "Cash Out" (ক্যাশ আউট) অপশন বেছে নিন।'
        : 'হোম স্ক্রিন থেকে "Send Money" (সেন্ড মানি) অপশন বেছে নিন।',
      `উপরে দেখানো নম্বরটি দিন এবং ঠিক ${formattedAmount} পাঠিয়ে নিশ্চিত করুন।`,
      'পেমেন্ট শেষে প্রাপ্ত Transaction ID নিচে বসিয়ে ভেরিফাই করুন।',
    ],
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket',
    nameBn: 'রকেট',
    primaryHex: '#892B91',
    darkHex: '#691E70',
    surfaceTint: '#FAF5FF',
    borderTint: '#E9D5FF',
    stepsBn: (accountType, formattedAmount) => [
      'আপনার ফোনে Rocket অ্যাপ খুলুন এবং পিন দিয়ে লগইন করুন।',
      accountType === 'agent'
        ? 'মেনু থেকে "Cash Out" (ক্যাশ আউট) অপশন বেছে নিন।'
        : 'মেনু থেকে "Send Money" (সেন্ড মানি) অপশন বেছে নিন।',
      `উপরে দেখানো নম্বরটি দিন এবং ঠিক ${formattedAmount} পাঠিয়ে নিশ্চিত করুন।`,
      'পেমেন্ট সম্পন্ন হলে প্রাপ্ত Transaction ID নিচে লিখে ভেরিফাই করুন।',
    ],
  },
  upay: {
    id: 'upay',
    name: 'Upay',
    nameBn: 'উপায়',
    primaryHex: '#005BAC',
    darkHex: '#004280',
    surfaceTint: '#EFF6FF',
    borderTint: '#BFDBFE',
    stepsBn: (accountType, formattedAmount) => [
      'আপনার ফোনে Upay অ্যাপ খুলুন এবং পিন দিয়ে লগইন করুন।',
      accountType === 'agent'
        ? 'হোম স্ক্রিন থেকে "Cash Out" (ক্যাশ আউট) অপশন বেছে নিন।'
        : 'হোম স্ক্রিন থেকে "Send Money" (সেন্ড মানি) অপশন বেছে নিন।',
      `উপরে দেখানো নম্বরটি দিন এবং ঠিক ${formattedAmount} পাঠিয়ে নিশ্চিত করুন।`,
      'পেমেন্ট সম্পন্ন হলে প্রাপ্ত Transaction ID নিচে লিখে ভেরিফাই করুন।',
    ],
  },
};

export const PAYMENT_ACTION_TYPES: readonly PaymentActionType[] = [
  'send_money',
  'cash_in',
  'cash_out',
  'payment',
];

export const PAYMENT_ACTION_LABELS_BN: Record<PaymentActionType, string> = {
  send_money: 'সেন্ড মানি',
  cash_in: 'ক্যাশ ইন',
  cash_out: 'ক্যাশ আউট',
  payment: 'পেমেন্ট',
};

export function defaultActionForAccountType(type: NumberAccountType): PaymentActionType {
  return type === 'agent' ? 'cash_out' : 'send_money';
}

export function normalizePaymentActionType(
  rawAction: unknown,
  accountType: NumberAccountType
): PaymentActionType {
  if (
    rawAction === 'send_money' ||
    rawAction === 'cash_in' ||
    rawAction === 'cash_out' ||
    rawAction === 'payment'
  ) {
    return rawAction;
  }
  return defaultActionForAccountType(accountType);
}

export function sanitizeCustomInstruction(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, 500);
}

export function parseCustomInstructionLines(raw: string | undefined): string[] {
  const cleaned = sanitizeCustomInstruction(raw);
  if (!cleaned) return [];
  return cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function buildActionHeadlineBn(
  actionType: PaymentActionType,
  formattedAmount: string
): string {
  switch (actionType) {
    case 'cash_in':
      return `এই নম্বরে ${formattedAmount} ক্যাশ ইন করুন`;
    case 'cash_out':
      return `এই নম্বরে ${formattedAmount} ক্যাশ আউট করুন`;
    case 'payment':
      return `এই নম্বরে ${formattedAmount} পেমেন্ট করুন`;
    case 'send_money':
    default:
      return `এই নম্বরে ${formattedAmount} সেন্ড মানি করুন`;
  }
}

export function buildActionStepsBn(
  method: WalletMethod,
  actionType: PaymentActionType,
  formattedAmount: string,
  receiverNumber?: string
): string[] {
  const brandName = CHECKOUT_METHOD_BRANDS[method]?.name || WALLET_META[method].name;
  const dialCode = WALLET_META[method].dialCode;
  const numRef = receiverNumber && receiverNumber.trim() ? receiverNumber.trim() : 'উপরের নম্বর';

  switch (actionType) {
    case 'cash_in':
      return [
        `কাছাকাছি যেকোনো ${brandName} এজেন্ট বা দোকানে যান।`,
        `এজেন্টকে ${numRef} নম্বরে ঠিক ${formattedAmount} "Cash In" (ক্যাশ ইন) করতে বলুন।`,
        `টাকা পরিশোধের পর কনফার্মেশন SMS থেকে Transaction ID নিয়ে নিচে ভেরিফাই করুন (প্রয়োজনে ${dialCode} ডায়াল করে দেখুন)।`,
      ];
    case 'cash_out':
      return [
        `আপনার ফোনে ${brandName} অ্যাপ খুলুন অথবা ${dialCode} ডায়াল করুন।`,
        `মেনু থেকে "Cash Out" (ক্যাশ আউট) অপশন বেছে নিন।`,
        `এজেন্ট নম্বরে ${numRef} এবং পরিমাণ ঠিক ${formattedAmount} লিখে পিন দিয়ে নিশ্চিত করুন।`,
        `ক্যাশ আউট সফল হলে কনফার্মেশন SMS-এর Transaction ID নিচে লিখে ভেরিফাই করুন।`,
      ];
    case 'payment':
      return [
        `আপনার ফোনে ${brandName} অ্যাপ খুলুন অথবা ${dialCode} ডায়াল করুন।`,
        `মেনু থেকে "Payment" (পেমেন্ট) অপশন বেছে নিন।`,
        `মার্চেন্ট নম্বরে ${numRef} এবং পরিমাণ ঠিক ${formattedAmount} লিখে পিন দিয়ে কনফার্ম করুন।`,
        `পেমেন্ট সম্পন্ন হলে প্রাপ্ত Transaction ID নিচে লিখে ভেরিফাই করুন।`,
      ];
    case 'send_money':
    default:
      return [
        `আপনার ফোনে ${brandName} অ্যাপ খুলুন অথবা ${dialCode} ডায়াল করুন।`,
        `মেনু থেকে "Send Money" (সেন্ড মানি) অপশন বেছে নিন।`,
        `প্রাপক নম্বরে ${numRef} এবং পরিমাণ ঠিক ${formattedAmount} লিখে পিন দিয়ে পাঠান।`,
        `টাকা পাঠানো হলে কনফার্মেশন SMS বা অ্যাপ থেকে Transaction ID নিয়ে নিচে ভেরিফাই করুন।`,
      ];
  }
}

export function buildTrxIdHintBn(actionType: PaymentActionType): string {
  switch (actionType) {
    case 'cash_in':
      return 'এজেন্ট ক্যাশ ইন করার পর প্রাপ্ত কনফার্মেশন SMS-এ Transaction ID পাবেন।';
    case 'cash_out':
      return 'ক্যাশ আউটের পর প্রাপ্ত কনফার্মেশন SMS-এ Transaction ID পাবেন।';
    case 'payment':
    case 'send_money':
    default:
      return 'টাকা পাঠানোর পর কনফার্মেশন SMS এবং অ্যাপের লেনদেন ইতিহাসে Transaction ID পাবেন।';
  }
}

export function formatCopyableAmount(paisa: number): string {
  const safe = Number.isFinite(paisa) ? Math.max(0, Math.round(paisa)) : 0;
  const whole = Math.floor(safe / 100);
  const rem = safe % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

export interface CheckoutMethodOption {
  method: WalletMethod;
  number: string;
  type: NumberAccountType;
  actionType: PaymentActionType;
  customInstruction?: string;
  accountCount: number;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Formats integer paisa as exact Bangla Taka string (e.g., 125000 -> "৳১,২৫০", 125037 -> "৳১,২৫০.৩৭")
 */
export function formatBanglaTaka(paisa: number): string {
  const safe = Number.isFinite(paisa) ? Math.max(0, Math.round(paisa)) : 0;
  const whole = Math.floor(safe / 100);
  const rem = safe % 100;
  const wholeBn = whole.toLocaleString('bn-BD');
  if (rem === 0) {
    return `৳${wholeBn}`;
  }
  const remStr = toBanglaDigits(String(rem).padStart(2, '0'));
  return `৳${wholeBn}.${remStr}`;
}

export function formatAccountTypeLabel(type: NumberAccountType): string {
  return type === 'agent' ? 'Agent' : 'Personal';
}

export function formatAccountTypeHintBn(type: NumberAccountType, count = 1): string {
  const base = type === 'agent' ? 'Agent নম্বর' : 'Personal নম্বর';
  if (count > 1) {
    return `${base} · ${toBanglaDigits(count)}টি নম্বর সক্রিয়`;
  }
  return base;
}

export function buildEmptyPaymentAccounts(): NormalizedPaymentAccountsMap {
  return { bkash: [], nagad: [], rocket: [], upay: [] };
}

export function normalizePaymentAccounts(
  rawAccounts: Partial<PaymentAccountsMap> | null | undefined,
  legacyNumbers?: Partial<WalletNumbersMap> | null
): NormalizedPaymentAccountsMap {
  const result = buildEmptyPaymentAccounts();

  for (const method of CHECKOUT_METHODS) {
    const entries = Array.isArray(rawAccounts?.[method]) ? rawAccounts[method]! : [];
    const cleaned: MethodNumberEntry[] = [];
    const seen = new Set<string>();

    for (const item of entries) {
      if (!item || typeof item !== 'object') continue;
      const norm = normalizeBdPhone(String(item.number || ''));
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      const entryType: NumberAccountType = item.type === 'agent' ? 'agent' : 'personal';
      const actionType = normalizePaymentActionType(item.actionType, entryType);
      const customInstruction = sanitizeCustomInstruction(item.customInstruction);
      cleaned.push({
        number: norm,
        type: entryType,
        actionType,
        ...(customInstruction ? { customInstruction } : {}),
        active: item.active !== undefined ? Boolean(item.active) : true,
      });
      if (cleaned.length >= 10) break;
    }

    if (cleaned.length === 0 && legacyNumbers?.[method]) {
      const legacyNorm = normalizeBdPhone(String(legacyNumbers[method] || ''));
      if (legacyNorm) {
        cleaned.push({
          number: legacyNorm,
          type: 'personal',
          actionType: 'send_money',
          active: true,
        });
      }
    }

    result[method] = cleaned;
  }

  return result;
}

/**
 * Keeps legacy `numbers` map strictly derived from canonical `paymentAccounts`
 * so Worker / matching / setup-checklist consumers read the exact same source.
 */
export function syncLegacyNumbersFromAccounts(
  accounts: Partial<PaymentAccountsMap> | NormalizedPaymentAccountsMap,
  existingUpay = ''
): WalletNumbersMap {
  const pickPrimary = (list: MethodNumberEntry[] | undefined): string => {
    if (!Array.isArray(list) || list.length === 0) return '';
    const activeFirst = list.find((item) => item.active && item.number);
    return activeFirst?.number || list[0]?.number || '';
  };
  return {
    bkash: pickPrimary(accounts.bkash),
    nagad: pickPrimary(accounts.nagad),
    rocket: pickPrimary(accounts.rocket),
    upay: accounts.upay !== undefined ? pickPrimary(accounts.upay) : existingUpay,
  };
}

export function hasSavedNumberForMethod(
  accounts: Partial<PaymentAccountsMap> | null | undefined,
  method: WalletMethod
): boolean {
  const list = accounts?.[method];
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.some((entry) => Boolean(entry && normalizeBdPhone(String(entry.number || ''))));
}

/**
 * Enforces the Smart Toggle invariant:
 * A method with zero saved numbers can NEVER be ON (`true`).
 */
export function enforceEnabledRequiresSavedNumber(
  enabled: Partial<WalletEnabledMap> | null | undefined,
  accounts: Partial<PaymentAccountsMap> | null | undefined
): WalletEnabledMap {
  return {
    bkash: hasSavedNumberForMethod(accounts, 'bkash') ? Boolean(enabled?.bkash) : false,
    nagad: hasSavedNumberForMethod(accounts, 'nagad') ? Boolean(enabled?.nagad) : false,
    rocket: hasSavedNumberForMethod(accounts, 'rocket') ? Boolean(enabled?.rocket) : false,
    upay: hasSavedNumberForMethod(accounts, 'upay') ? Boolean(enabled?.upay) : false,
  };
}

export function validateStoreWalletNumber(
  raw: string,
  existingEntries: MethodNumberEntry[] = [],
  editingIndex: number | null = null
): FieldValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      errorBn: '১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর লিখুন (যেমন 017XXXXXXXX)।',
    };
  }
  const normalized = normalizeBdPhone(trimmed);
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
    };
  }
  const isDuplicate = existingEntries.some(
    (entry, idx) => idx !== editingIndex && normalizeBdPhone(entry.number) === normalized
  );
  if (isDuplicate) {
    return {
      valid: false,
      normalized,
      errorBn: 'এই নম্বরটি ইতিমধ্যেই সংরক্ষিত আছে। অনুগ্রহ করে ভিন্ন নম্বর দিন।',
    };
  }
  return { valid: true, normalized, errorBn: null };
}

export interface SaveMethodNumberRowResult {
  ok: boolean;
  errorBn: string | null;
  savedIndex: number | null;
  accounts: NormalizedPaymentAccountsMap;
  enabled: WalletEnabledMap;
}

/**
 * Pure Save operation for adding (`rowIndex === null`) or editing (`rowIndex >= 0`) a number row.
 * - Rejects invalid/duplicate numbers without discarding saved state.
 * - NEVER silently forces an OFF method ON when saving a number.
 */
export function saveMethodNumberRow(input: {
  accounts: Partial<PaymentAccountsMap> | null | undefined;
  enabled: Partial<WalletEnabledMap> | null | undefined;
  method: WalletMethod;
  rowIndex: number | null;
  draft: MethodNumberEntry;
}): SaveMethodNumberRowResult {
  const baseAccounts = normalizePaymentAccounts(input.accounts);
  const currentList = baseAccounts[input.method];
  const check = validateStoreWalletNumber(input.draft.number, currentList, input.rowIndex);

  if (!check.valid) {
    return {
      ok: false,
      errorBn: check.errorBn,
      savedIndex: null,
      accounts: baseAccounts,
      enabled: enforceEnabledRequiresSavedNumber(input.enabled, baseAccounts),
    };
  }

  const entryType: NumberAccountType = input.draft.type === 'agent' ? 'agent' : 'personal';
  const actionType = normalizePaymentActionType(input.draft.actionType, entryType);
  const customInstruction = sanitizeCustomInstruction(input.draft.customInstruction);
  const cleanedEntry: MethodNumberEntry = {
    number: check.normalized,
    type: entryType,
    actionType,
    ...(customInstruction ? { customInstruction } : {}),
    active: input.draft.active !== undefined ? Boolean(input.draft.active) : true,
  };

  const nextList = [...currentList];
  let savedIndex: number;
  if (input.rowIndex !== null && input.rowIndex >= 0 && input.rowIndex < nextList.length) {
    nextList[input.rowIndex] = cleanedEntry;
    savedIndex = input.rowIndex;
  } else {
    if (nextList.length >= 10) {
      return {
        ok: false,
        errorBn: 'প্রতি মাধ্যমে সর্বোচ্চ ১০টি নম্বর যোগ করা যায়।',
        savedIndex: null,
        accounts: baseAccounts,
        enabled: enforceEnabledRequiresSavedNumber(input.enabled, baseAccounts),
      };
    }
    nextList.push(cleanedEntry);
    savedIndex = nextList.length - 1;
  }

  const nextAccounts: NormalizedPaymentAccountsMap = {
    ...baseAccounts,
    [input.method]: nextList,
  };

  // CRITICAL: Saving a number MUST NOT silently force `enabled[method]` to `true`.
  const nextEnabled = enforceEnabledRequiresSavedNumber(input.enabled, nextAccounts);

  return {
    ok: true,
    errorBn: null,
    savedIndex,
    accounts: nextAccounts,
    enabled: nextEnabled,
  };
}

/**
 * Pure Delete operation for a saved number row.
 * Deleting the last number of a method returns it to empty and forces OFF.
 */
export function deleteMethodNumberRow(input: {
  accounts: Partial<PaymentAccountsMap> | null | undefined;
  enabled: Partial<WalletEnabledMap> | null | undefined;
  method: WalletMethod;
  rowIndex: number;
}): {
  accounts: NormalizedPaymentAccountsMap;
  enabled: WalletEnabledMap;
  becameEmpty: boolean;
} {
  const baseAccounts = normalizePaymentAccounts(input.accounts);
  const nextList = baseAccounts[input.method].filter((_, idx) => idx !== input.rowIndex);
  const nextAccounts: NormalizedPaymentAccountsMap = {
    ...baseAccounts,
    [input.method]: nextList,
  };
  const nextEnabled = enforceEnabledRequiresSavedNumber(input.enabled, nextAccounts);
  return {
    accounts: nextAccounts,
    enabled: nextEnabled,
    becameEmpty: nextList.length === 0,
  };
}

/**
 * Pure Smart Toggle operation.
 * - Cannot turn ON a method with 0 saved numbers (returns hint `"আগে নম্বর সংরক্ষণ করুন"`).
 * - Turning OFF preserves saved numbers intact and returns inline note.
 */
export function toggleStoreMethodEnabled(input: {
  accounts: Partial<PaymentAccountsMap> | null | undefined;
  enabled: Partial<WalletEnabledMap> | null | undefined;
  method: WalletMethod;
}): {
  changed: boolean;
  blockedReasonBn: string | null;
  turnedOffWithNumbers: boolean;
  inlineNoteBn: string | null;
  enabled: WalletEnabledMap;
} {
  const baseAccounts = normalizePaymentAccounts(input.accounts);
  const currentEnabled = enforceEnabledRequiresSavedNumber(input.enabled, baseAccounts);
  const hasNumbers = baseAccounts[input.method].length > 0;

  if (!hasNumbers) {
    return {
      changed: false,
      blockedReasonBn: 'আগে নম্বর সংরক্ষণ করুন',
      turnedOffWithNumbers: false,
      inlineNoteBn: null,
      enabled: { ...currentEnabled, [input.method]: false },
    };
  }

  const nextValue = !currentEnabled[input.method];
  const nextEnabled: WalletEnabledMap = {
    ...currentEnabled,
    [input.method]: nextValue,
  };

  return {
    changed: true,
    blockedReasonBn: null,
    turnedOffWithNumbers: !nextValue && hasNumbers,
    inlineNoteBn: !nextValue ? 'কাস্টমাররা এই মাধ্যমটি আর দেখতে পাবেন না' : null,
    enabled: nextEnabled,
  };
}

export function resolveStoreCheckoutOptions(
  store: Pick<PayStoreDoc, 'numberEnabled' | 'numbers' | 'paymentAccounts'>
): CheckoutMethodOption[] {
  const accounts = normalizePaymentAccounts(store.paymentAccounts, store.numbers);
  const options: CheckoutMethodOption[] = [];

  for (const method of CHECKOUT_METHODS) {
    if (!store.numberEnabled[method]) continue;
    const activeEntries = accounts[method].filter((entry) => entry.active && entry.number);
    if (activeEntries.length === 0) continue;
    const first = activeEntries[0];
    const customInstruction = sanitizeCustomInstruction(first.customInstruction);
    options.push({
      method,
      number: first.number,
      type: first.type,
      actionType: normalizePaymentActionType(first.actionType, first.type),
      ...(customInstruction ? { customInstruction } : {}),
      accountCount: activeEntries.length,
    });
  }

  return options;
}

/**
 * Resolves enabled checkout methods from a Worker session status response.
 * Priority:
 * 1. If `methodLocked` is true, return ONLY the locked `session.method`.
 * 2. If Worker v5.8 `methods: [{ method, number }]` is present and non-empty, return one option per entry.
 * 3. Legacy `methodNumbers` + `enabledMethods` map (preserves strict empty-list behavior).
 * 4. Old single-method `session.method` + `session.number` fallback.
 */
export function resolveSessionCheckoutOptions(
  session: WorkerSessionStatusResponse
): CheckoutMethodOption[] {
  const isWalletMethod = (val: unknown): val is WalletMethod => {
    const m = String(val || '').trim().toLowerCase();
    return m === 'bkash' || m === 'nagad' || m === 'rocket' || m === 'upay';
  };

  const buildOption = (
    method: WalletMethod,
    number: string,
    meta?: {
      type?: NumberAccountType;
      actionType?: PaymentActionType;
      customInstruction?: string;
    }
  ): CheckoutMethodOption => {
    const fromMap = session.methodNumbers?.[method];
    const isTopMethod = String(session.method || '').trim().toLowerCase() === method;
    const entryType: NumberAccountType =
      meta?.type === 'agent' ||
      (!meta?.type && fromMap?.type === 'agent') ||
      (!meta?.type && !fromMap?.type && isTopMethod && session.numberType === 'agent')
        ? 'agent'
        : 'personal';
    const rawAction =
      meta?.actionType ?? fromMap?.actionType ?? (isTopMethod ? session.actionType : undefined);
    const customInstruction = sanitizeCustomInstruction(
      meta?.customInstruction ??
        fromMap?.customInstruction ??
        (isTopMethod ? session.customInstruction : undefined)
    );
    return {
      method,
      number: number.trim(),
      type: entryType,
      actionType: normalizePaymentActionType(rawAction, entryType),
      ...(customInstruction ? { customInstruction } : {}),
      accountCount: 1,
    };
  };

  // 1. Locked session: show ONLY the session's locked method
  if (session.methodLocked === true) {
    const lockedRaw = String(session.method || '').trim().toLowerCase();
    if (isWalletMethod(lockedRaw)) {
      const lockedMethod = lockedRaw as WalletMethod;
      const fromMethods = Array.isArray(session.methods)
        ? session.methods.find(
            (entry) =>
              String(entry?.method || '').trim().toLowerCase() === lockedMethod &&
              String(entry?.number || '').trim().length > 0
          )
        : undefined;
      const fromMap = session.methodNumbers?.[lockedMethod];
      const lockedNumber =
        String(fromMethods?.number || '').trim() ||
        String(fromMap?.number || '').trim() ||
        String(session.number || '').trim();
      if (lockedNumber) {
        return [buildOption(lockedMethod, lockedNumber, fromMethods)];
      }
    }
  }

  // 2. Worker v5.8 `methods: [{ method, number }]` array
  if (Array.isArray(session.methods) && session.methods.length > 0) {
    const seen = new Set<WalletMethod>();
    const options: CheckoutMethodOption[] = [];
    for (const entry of session.methods) {
      const m = String(entry?.method || '').trim().toLowerCase();
      if (!isWalletMethod(m)) continue;
      const method = m as WalletMethod;
      if (seen.has(method)) continue;
      const num = String(entry?.number || '').trim();
      if (!num) continue;
      seen.add(method);
      options.push(buildOption(method, num, entry));
    }
    if (options.length > 0) {
      return options;
    }
  }

  // 3. Legacy `methodNumbers` + `enabledMethods`
  const options: CheckoutMethodOption[] = [];

  if (session.methodNumbers && typeof session.methodNumbers === 'object') {
    const hasExplicitEnabledList = Array.isArray(session.enabledMethods);
    const allowed = hasExplicitEnabledList
      ? session.enabledMethods!
      : (Object.keys(session.methodNumbers) as WalletMethod[]);

    for (const method of ALL_SESSION_METHODS) {
      if (!allowed.includes(method)) continue;
      const entry = session.methodNumbers[method];
      if (!entry || !entry.number) continue;
      const entryType: NumberAccountType = entry.type === 'agent' ? 'agent' : 'personal';
      const customInstruction = sanitizeCustomInstruction(entry.customInstruction);
      options.push({
        method,
        number: String(entry.number),
        type: entryType,
        actionType: normalizePaymentActionType(entry.actionType, entryType),
        ...(customInstruction ? { customInstruction } : {}),
        accountCount: 1,
      });
    }
    if (hasExplicitEnabledList || options.length > 0) {
      return options;
    }
  }

  // 4. Backward-compatible single-method session (missing/empty `methods`)
  const m = String(session.method || '').toLowerCase();
  if ((m === 'bkash' || m === 'nagad' || m === 'rocket' || m === 'upay') && session.number) {
    if (Array.isArray(session.enabledMethods) && !session.enabledMethods.includes(m)) {
      return [];
    }
    const entryType: NumberAccountType = session.numberType === 'agent' ? 'agent' : 'personal';
    const customInstruction = sanitizeCustomInstruction(session.customInstruction);
    options.push({
      method: m,
      number: String(session.number),
      type: entryType,
      actionType: normalizePaymentActionType(session.actionType, entryType),
      ...(customInstruction ? { customInstruction } : {}),
      accountCount: 1,
    });
  }

  return options;
}

export interface FieldValidationResult {
  valid: boolean;
  normalized: string;
  errorBn: string | null;
}

export function validateTrxId(raw: string): FieldValidationResult {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, normalized: '', errorBn: 'Transaction ID লিখুন।' };
  }
  if (cleaned.length < 6 || cleaned.length > 32) {
    return {
      valid: false,
      normalized: cleaned,
      errorBn: 'সঠিক Transaction ID দিন (সাধারণত ৮–১৬ অক্ষর বা সংখ্যা)।',
    };
  }
  if (!/^[A-Z0-9_-]+$/.test(cleaned)) {
    return {
      valid: false,
      normalized: cleaned,
      errorBn: 'Transaction ID-তে শুধু ইংরেজি অক্ষর ও সংখ্যা থাকতে পারে।',
    };
  }
  return { valid: true, normalized: cleaned, errorBn: null };
}

export function validateSenderPhone(raw: string): FieldValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন।',
    };
  }
  const normalized = normalizeBdPhone(trimmed);
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।',
    };
  }
  return { valid: true, normalized, errorBn: null };
}

export type MerchantReturnStatus = 'paid' | 'failed' | 'cancelled' | 'expired';

export const BUTTON_WAITING_LABEL_BN = 'অপেক্ষা করুন…';
export const UNSAFE_RETURN_URL_MSG_BN =
  'দোকানের পেজে ফেরা যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইটে ফিরে আবার চেষ্টা করুন।';
export const NO_RETURN_URL_GUIDANCE_BN =
  'নতুন করে পেমেন্ট শুরু করুন — অনুগ্রহ করে দোকানের ওয়েবসাইটে ফিরে আবার অর্ডার করুন।';

export type UnsafeReturnUrlReason =
  | 'invalid_scheme'
  | 'worker_host'
  | 'api_host'
  | 'api_path'
  | 'json_endpoint';

export type ShopReturnUrlEvaluation =
  | { kind: 'missing' }
  | { kind: 'safe'; url: string }
  | { kind: 'unsafe'; reason: UnsafeReturnUrlReason };

const KNOWN_PAYVERIFY_WORKER_HOSTS = new Set(['pay-verify.sadikulislam45974.workers.dev']);

const API_HOST_PREFIX_RE = /^(api|webhooks?|gateway|rpc|worker|workers)\./i;
const API_PATH_PREFIX_RE =
  /^\/(api|v[1-9]\d*|graphql|rpc|rest|wp-json|_api|sessions?|webhooks?|ingest)(\/|$)/i;
const API_PATH_SUFFIX_RE = /\/(status|claim|verify|ingest|health|ping|metrics|webhook|webhooks)\/?$/i;
const RAW_DATA_EXT_RE = /\.(json|ndjson|xml|js|mjs|cjs|ts|txt|yaml|yml|csv)$/i;

/**
 * Validates that a merchant return URL (successUrl / failUrl) points to a real shop web page
 * and NEVER to a Cloudflare Worker, API endpoint, webhook, or raw JSON/code response.
 */
export function evaluateShopReturnUrl(
  rawUrl: string | null | undefined,
  options?: { workerBaseUrl?: string | null }
): ShopReturnUrlEvaluation {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return { kind: 'missing' };

  const safe = sanitizeRedirectUrl(trimmed);
  if (!safe) return { kind: 'unsafe', reason: 'invalid_scheme' };

  try {
    const parsed = new URL(safe);
    if (parsed.username || parsed.password) {
      return { kind: 'unsafe', reason: 'invalid_scheme' };
    }

    const host = parsed.hostname.toLowerCase();
    if (!host) {
      return { kind: 'unsafe', reason: 'invalid_scheme' };
    }

    if (host === 'workers.dev' || host.endsWith('.workers.dev') || KNOWN_PAYVERIFY_WORKER_HOSTS.has(host)) {
      return { kind: 'unsafe', reason: 'worker_host' };
    }

    if (options?.workerBaseUrl) {
      try {
        const workerHost = new URL(options.workerBaseUrl.trim()).hostname.toLowerCase();
        if (workerHost && host === workerHost) {
          return { kind: 'unsafe', reason: 'worker_host' };
        }
      } catch {
        // ignore invalid workerBaseUrl
      }
    }

    if (API_HOST_PREFIX_RE.test(host)) {
      return { kind: 'unsafe', reason: 'api_host' };
    }

    const pathname = parsed.pathname || '/';
    if (RAW_DATA_EXT_RE.test(pathname)) {
      return { kind: 'unsafe', reason: 'json_endpoint' };
    }

    const formatParam = (
      parsed.searchParams.get('format') ||
      parsed.searchParams.get('output') ||
      parsed.searchParams.get('alt') ||
      ''
    )
      .trim()
      .toLowerCase();
    const rawParam = (parsed.searchParams.get('raw') || '').trim().toLowerCase();
    if (formatParam === 'json' || formatParam === 'xml' || rawParam === '1' || rawParam === 'true') {
      return { kind: 'unsafe', reason: 'json_endpoint' };
    }

    if (API_PATH_PREFIX_RE.test(pathname) || API_PATH_SUFFIX_RE.test(pathname)) {
      return { kind: 'unsafe', reason: 'api_path' };
    }

    return { kind: 'safe', url: parsed.toString() };
  } catch {
    return { kind: 'unsafe', reason: 'invalid_scheme' };
  }
}

export function buildMerchantReturnUrl(
  baseUrl: string | null | undefined,
  params: {
    status: MerchantReturnStatus;
    sessionId: string;
    orderId?: string;
    trxId?: string | null;
    method?: string;
    reason?: string | null;
    workerBaseUrl?: string | null;
  }
): string | null {
  const checked = evaluateShopReturnUrl(baseUrl, { workerBaseUrl: params.workerBaseUrl });
  if (checked.kind !== 'safe') return null;
  try {
    const parsed = new URL(checked.url);
    parsed.searchParams.set('status', params.status);
    parsed.searchParams.set('sessionId', params.sessionId);
    if (params.orderId) parsed.searchParams.set('orderId', params.orderId);
    if (params.trxId) parsed.searchParams.set('trxId', params.trxId);
    if (params.method) parsed.searchParams.set('method', params.method);
    if (params.reason) parsed.searchParams.set('reason', params.reason);
    return parsed.toString();
  } catch {
    return null;
  }
}

export type MerchantReturnTarget =
  | { kind: 'safe'; href: string }
  | { kind: 'unsafe'; reason: UnsafeReturnUrlReason; messageBn: string }
  | { kind: 'none' };

/**
 * Resolves the buyer return destination for any checkout outcome.
 * - Rejects workers.dev, Worker hosts, API/webhook endpoints, and raw JSON endpoints.
 * - If an explicit failUrl/successUrl was supplied but is unsafe/API-like, returns `{ kind: 'unsafe' }`
 *   so the UI shows a clean Bangla message instead of navigating the buyer to raw JSON/code.
 */
export function resolveMerchantReturnTarget(input: {
  status: MerchantReturnStatus;
  successUrl?: string | null;
  failUrl?: string | null;
  fallbackSuccessUrl?: string | null;
  fallbackFailUrl?: string | null;
  workerBaseUrl?: string | null;
  sessionId: string;
  orderId?: string;
  trxId?: string | null;
  method?: string;
  reason?: string | null;
}): MerchantReturnTarget {
  const buildForCandidate = (candidate: string): MerchantReturnTarget => {
    const evaluated = evaluateShopReturnUrl(candidate, { workerBaseUrl: input.workerBaseUrl });
    if (evaluated.kind === 'missing') return { kind: 'none' };
    if (evaluated.kind === 'unsafe') {
      return {
        kind: 'unsafe',
        reason: evaluated.reason,
        messageBn: UNSAFE_RETURN_URL_MSG_BN,
      };
    }
    const href = buildMerchantReturnUrl(evaluated.url, {
      status: input.status,
      sessionId: input.sessionId,
      orderId: input.orderId,
      trxId: input.trxId,
      method: input.method,
      reason: input.reason,
      workerBaseUrl: input.workerBaseUrl,
    });
    if (!href) {
      return {
        kind: 'unsafe',
        reason: 'invalid_scheme',
        messageBn: UNSAFE_RETURN_URL_MSG_BN,
      };
    }
    return { kind: 'safe', href };
  };

  const primarySuccess = (input.successUrl || '').trim();
  const secondarySuccess = (input.fallbackSuccessUrl || '').trim();
  const primaryFail = (input.failUrl || '').trim();
  const secondaryFail = (input.fallbackFailUrl || '').trim();

  if (input.status === 'paid') {
    if (primarySuccess) return buildForCandidate(primarySuccess);
    if (secondarySuccess) return buildForCandidate(secondarySuccess);
    return { kind: 'none' };
  }

  // Non-paid outcomes (failed / expired / cancelled):
  // Prefer failUrl; if an explicit failUrl is unsafe, DO NOT silently fall back to successUrl.
  if (primaryFail) return buildForCandidate(primaryFail);
  if (secondaryFail) return buildForCandidate(secondaryFail);
  if (primarySuccess) return buildForCandidate(primarySuccess);
  if (secondarySuccess) return buildForCandidate(secondarySuccess);
  return { kind: 'none' };
}

/**
 * Computes a bounded 0..100 percentage of remaining session time for the
 * slim Marigold progress bar in the session header card.
 */
export function computeSessionTimerProgress(
  remainingMs: number,
  totalWindowMs = 15 * 60_000
): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  const denom = Number.isFinite(totalWindowMs) && totalWindowMs > 0 ? totalWindowMs : 15 * 60_000;
  return Math.max(0, Math.min(100, Math.round((remainingMs / denom) * 100)));
}


export function mapFailureReasonBn(
  rawReason?: string | null,
  expectedAmountPaisa?: number | null,
  receivedAmountPaisa?: number | null
): {
  headline: string;
  reasons: string[];
} {
  const lower = (rawReason || '').toLowerCase();
  if (lower.includes('duplicate') || lower.includes('used') || lower === 'trxid_used') {
    return {
      headline: 'এই Transaction ID আগেই ব্যবহার করা হয়েছে',
      reasons: [
        'এই Transaction ID দিয়ে আগে একটি পেমেন্ট নিশ্চিত হয়েছে।',
        'নতুন পেমেন্ট করে থাকলে সঠিক নতুন Transaction ID লিখুন।',
      ],
    };
  }
  if (lower.includes('expir') || lower === 'expired') {
    return {
      headline: 'সেশনের নির্ধারিত সময় (১৫ মিনিট) শেষ হয়ে গেছে',
      reasons: [
        'নির্ধারিত সময়ের মধ্যে পেমেন্ট যাচাই সম্পন্ন হয়নি।',
        'অনুগ্রহ করে নতুন পেমেন্ট সেশন তৈরি করে আবার চেষ্টা করুন।',
      ],
    };
  }
  if (lower.includes('amount') || lower.includes('mismatch') || lower === 'amount_mismatch') {
    const detailLine =
      typeof expectedAmountPaisa === 'number' &&
      expectedAmountPaisa > 0 &&
      typeof receivedAmountPaisa === 'number' &&
      receivedAmountPaisa > 0
        ? `প্রত্যাশিত পরিমাণ ছিল ${formatBanglaTaka(expectedAmountPaisa)}, কিন্তু SMS-এ পাওয়া গেছে ${formatBanglaTaka(receivedAmountPaisa)}।`
        : 'নির্ধারিত ঠিক পরিমাণ টাকা পাঠানো না হলে স্বয়ংক্রিয় যাচাই ব্যর্থ হয়।';
    return {
      headline: 'পাঠানো টাকার পরিমাণ নির্ধারিত পরিমাণের সাথে মেলেনি',
      reasons: [
        detailLine,
        'সঠিক পরিমাণ পাঠিয়ে আবার চেষ্টা করুন অথবা দোকানের সাথে যোগাযোগ করুন।',
      ],
    };
  }
  if (lower === 'no_sms_yet' || lower.includes('no_sms')) {
    return {
      headline: 'এখনো কোনো ম্যাচিং SMS আসেনি',
      reasons: [
        'SMS পৌঁছাতে কয়েক সেকেন্ড সময় লাগতে পারে — একটু পর আবার চেষ্টা করুন।',
        'ফোনের PayVerify অ্যাপটি চালু এবং ইন্টারনেটে যুক্ত আছে কিনা নিশ্চিত করুন।',
      ],
    };
  }
  if (lower.includes('trx') || lower.includes('not_found') || lower.includes('unmatched')) {
    return {
      headline: 'প্রদত্ত Transaction ID খুঁজে পাওয়া যায়নি',
      reasons: [
        'Transaction ID-তে কোনো অক্ষর বা সংখ্যা ভুল হয়েছে কিনা দেখে নিন।',
        'SMS পৌঁছাতে কয়েক সেকেন্ড দেরি হতে পারে — একটু পর আবার চেষ্টা করুন।',
        'সঠিক নম্বরে ও ঠিক নির্ধারিত পরিমাণ টাকা পাঠানো হয়েছে কিনা নিশ্চিত করুন।',
      ],
    };
  }
  return {
    headline: 'পেমেন্টটি যাচাই করা যায়নি',
    reasons: [
      'Transaction ID ভুলভাবে লেখা হয়ে থাকতে পারে।',
      'পাঠানো টাকার পরিমাণ নির্ধারিত পরিমাণের সাথে নাও মিলতে পারে।',
      'এই Transaction ID আগেই অন্য অর্ডারে ব্যবহৃত হয়ে থাকতে পারে।',
    ],
  };
}

export const DEFAULT_CLAIM_WAIT_SECONDS = 30;
export const MIN_CLAIM_WAIT_SECONDS = 10;
export const MAX_CLAIM_WAIT_SECONDS = 300;
export const CLAIM_WAIT_TIMEOUT_MS = DEFAULT_CLAIM_WAIT_SECONDS * 1000;
export const PRE_CLAIM_POLL_INTERVAL_MS = 5_000;
export const CLAIM_ACTIVE_POLL_INTERVAL_MS = 3_000;
export const CLAIM_BACKGROUND_POLL_INTERVAL_MS = 10_000;
export const PAID_REDIRECT_DELAY_SECONDS = 5;
export const DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS = 5;
export const DEFAULT_SUCCESS_REDIRECT_DELAY_SECONDS = 8;
export const MIN_REDIRECT_DELAY_SECONDS = 0;
export const MAX_REDIRECT_DELAY_SECONDS = 60;

const BN_DIGIT_TO_ASCII: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function toAsciiDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => BN_DIGIT_TO_ASCII[ch] ?? ch);
}

/**
 * Normalizes a persisted or server-returned `claimWaitSeconds` value into a safe integer
 * bounded to [10, 300], defaulting to 30 when missing or invalid.
 */
export function normalizeClaimWaitSeconds(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_CLAIM_WAIT_SECONDS;
  const normalized = typeof raw === 'string' ? toAsciiDigits(raw).trim() : raw;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return DEFAULT_CLAIM_WAIT_SECONDS;
  const whole = Math.trunc(num);
  if (whole < MIN_CLAIM_WAIT_SECONDS) return MIN_CLAIM_WAIT_SECONDS;
  if (whole > MAX_CLAIM_WAIT_SECONDS) return MAX_CLAIM_WAIT_SECONDS;
  return whole;
}

export function validateClaimWaitSecondsInput(raw: string): {
  valid: boolean;
  value: number;
  errorBn: string | null;
} {
  const cleaned = toAsciiDigits(String(raw ?? '')).trim();
  if (!cleaned) {
    return {
      valid: false,
      value: DEFAULT_CLAIM_WAIT_SECONDS,
      errorBn: 'অপেক্ষার সময় লিখুন (১০ থেকে ৩০০ সেকেন্ডের মধ্যে)।',
    };
  }
  if (!/^\d+$/.test(cleaned)) {
    return {
      valid: false,
      value: DEFAULT_CLAIM_WAIT_SECONDS,
      errorBn: 'শুধুমাত্র পূর্ণ সংখ্যা লিখুন (যেমন ৩০)।',
    };
  }
  const num = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(num) || num < MIN_CLAIM_WAIT_SECONDS || num > MAX_CLAIM_WAIT_SECONDS) {
    return {
      valid: false,
      value: DEFAULT_CLAIM_WAIT_SECONDS,
      errorBn: 'অপেক্ষার সময় ন্যূনতম ১০ সেকেন্ড এবং সর্বোচ্চ ৩০০ সেকেন্ড হতে হবে।',
    };
  }
  return { valid: true, value: num, errorBn: null };
}

/**
 * Normalizes a per-store auto-redirect delay (seconds) into an integer bounded to [0, 60],
 * falling back to the given default when missing or invalid. `0` means immediate redirect.
 */
export function normalizeRedirectDelaySeconds(raw: unknown, fallback: number): number {
  const safeFallback =
    Number.isFinite(fallback) && fallback >= MIN_REDIRECT_DELAY_SECONDS && fallback <= MAX_REDIRECT_DELAY_SECONDS
      ? Math.trunc(fallback)
      : DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS;
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') {
    return safeFallback;
  }
  const normalized = typeof raw === 'string' ? toAsciiDigits(raw).trim() : raw;
  if (normalized === '') return safeFallback;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return safeFallback;
  const whole = Math.trunc(num);
  if (whole < MIN_REDIRECT_DELAY_SECONDS) return MIN_REDIRECT_DELAY_SECONDS;
  if (whole > MAX_REDIRECT_DELAY_SECONDS) return MAX_REDIRECT_DELAY_SECONDS;
  return whole;
}

export function validateRedirectDelaySecondsInput(
  raw: string | number,
  fallback: number
): {
  valid: boolean;
  value: number;
  errorBn: string | null;
} {
  const safeFallback = normalizeRedirectDelaySeconds(fallback, DEFAULT_CANCEL_REDIRECT_DELAY_SECONDS);
  const cleaned = toAsciiDigits(String(raw ?? '')).trim();
  if (!cleaned) {
    return {
      valid: false,
      value: safeFallback,
      errorBn: '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।',
    };
  }
  if (!/^\d+$/.test(cleaned)) {
    return {
      valid: false,
      value: safeFallback,
      errorBn: '০ থেকে ৬০-এর মধ্যে পূর্ণ সংখ্যা লিখুন।',
    };
  }
  const num = Number.parseInt(cleaned, 10);
  if (
    !Number.isFinite(num) ||
    num < MIN_REDIRECT_DELAY_SECONDS ||
    num > MAX_REDIRECT_DELAY_SECONDS
  ) {
    return {
      valid: false,
      value: safeFallback,
      errorBn: '০ থেকে ৬০ সেকেন্ডের মধ্যে সংখ্যা লিখুন।',
    };
  }
  return { valid: true, value: num, errorBn: null };
}

/**
 * Computes bounded countdown seconds and smooth 0..100 progress percentage for the
 * verifying screen so the buyer sees intentional progress during the wait window.
 */
export function computeClaimWaitProgress(
  elapsedMs: number,
  claimWaitSeconds?: number | null
): {
  totalSeconds: number;
  remainingSeconds: number;
  progressPct: number;
} {
  const totalSeconds = normalizeClaimWaitSeconds(claimWaitSeconds);
  const totalMs = totalSeconds * 1000;
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const remainingMs = Math.max(0, totalMs - safeElapsed);
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const progressPct = Math.max(0, Math.min(100, Math.round((safeElapsed / totalMs) * 100)));
  return {
    totalSeconds,
    remainingSeconds,
    progressPct,
  };
}

export function formatClaimAmountMismatchBn(
  receivedAmountPaisa?: number | null,
  expectedAmountPaisa?: number | null
): string {
  const hasReceived = typeof receivedAmountPaisa === 'number' && receivedAmountPaisa > 0;
  const hasExpected = typeof expectedAmountPaisa === 'number' && expectedAmountPaisa > 0;
  if (hasReceived && hasExpected) {
    return `পরিমাণ মেলেনি — পাঠানো হয়েছে ${formatBanglaTaka(receivedAmountPaisa)}, দরকার ${formatBanglaTaka(expectedAmountPaisa)}`;
  }
  if (hasExpected) {
    return `পরিমাণ মেলেনি — দরকার ${formatBanglaTaka(expectedAmountPaisa)}`;
  }
  return 'পরিমাণ মেলেনি — নির্ধারিত ঠিক পরিমাণ টাকা পাঠানো হয়েছে কিনা যাচাই করুন।';
}

export function formatClaimFailureHeadlineBn(
  rawReason?: string | null,
  expectedAmountPaisa?: number | null,
  receivedAmountPaisa?: number | null
): string {
  const lower = (rawReason || '').trim().toLowerCase();
  if (lower === 'amount_mismatch' || lower.includes('amount') || lower.includes('mismatch')) {
    return formatClaimAmountMismatchBn(receivedAmountPaisa, expectedAmountPaisa);
  }
  if (lower === 'trxid_used' || lower.includes('duplicate') || lower.includes('used')) {
    return 'এই TrxID আগেই ব্যবহার হয়েছে';
  }
  return mapFailureReasonBn(rawReason, expectedAmountPaisa, receivedAmountPaisa).headline;
}

export type ClaimPollOutcome =
  | 'paid'
  | 'expired'
  | 'cancelled'
  | 'failed'
  | 'not_found'
  | 'waiting';

/**
 * Pure state resolver for TrxID claim polling.
 * - Only Worker `status === 'paid'` confirms payment.
 * - Non-empty `failureReason` during an active claim immediately stops the spinner.
 * - After `claimWaitSeconds` (default 30s) from `waitAnchorMs` (or Worker `claimedAtMs`),
 *   flips from `verifying` to `not_found`.
 */
export function resolveClaimPollOutcome(input: {
  status: string;
  failureReason?: string | null;
  claimedAtMs?: number | null;
  waitAnchorMs?: number | null;
  claimWaitSeconds?: number | null;
  nowMs: number;
  expiresAtMs?: number | null;
  hasActiveClaim: boolean;
  isVerifying: boolean;
}): ClaimPollOutcome {
  const normalizedStatus = String(input.status || 'waiting').trim().toLowerCase();
  if (normalizedStatus === 'paid') return 'paid';
  if (normalizedStatus === 'cancelled') return 'cancelled';
  if (
    normalizedStatus === 'expired' ||
    (typeof input.expiresAtMs === 'number' && input.expiresAtMs > 0 && input.nowMs >= input.expiresAtMs)
  ) {
    return 'expired';
  }

  const trimmedReason = typeof input.failureReason === 'string' ? input.failureReason.trim() : '';
  if (normalizedStatus === 'failed' || (input.hasActiveClaim && trimmedReason.length > 0)) {
    return 'failed';
  }

  if (input.isVerifying) {
    const anchor =
      typeof input.waitAnchorMs === 'number' && input.waitAnchorMs > 0
        ? input.waitAnchorMs
        : typeof input.claimedAtMs === 'number' && input.claimedAtMs > 0
          ? input.claimedAtMs
          : null;
    const timeoutMs = normalizeClaimWaitSeconds(input.claimWaitSeconds) * 1000;
    if (anchor !== null && input.nowMs - anchor >= timeoutMs) {
      return 'not_found';
    }
  }

  return 'waiting';
}

export const MAX_LOGO_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_STORE_WEBSITE_LENGTH = 512;

export interface StoreWebsiteValidationResult {
  valid: boolean;
  normalized: string;
  displayHost: string;
  errorBn: string | null;
}

/**
 * Optional store website URL validator:
 * - Blank is valid (returns empty normalized string).
 * - Non-empty URL MUST use https:// with a valid domain host (max 512 chars).
 */
export function validateStoreWebsiteUrl(raw: string | null | undefined): StoreWebsiteValidationResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { valid: true, normalized: '', displayHost: '', errorBn: null };
  }
  if (trimmed.length > MAX_STORE_WEBSITE_LENGTH) {
    return {
      valid: false,
      normalized: '',
      displayHost: '',
      errorBn: 'ওয়েবসাইট URL সর্বোচ্চ ৫১২ অক্ষরের মধ্যে হতে হবে।',
    };
  }
  if (/\s/.test(trimmed) || !/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      displayHost: '',
      errorBn: 'ওয়েবসাইট URL অবশ্যই https:// দিয়ে শুরু হতে হবে (যেমন: https://yourshop.com)।',
    };
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      !host ||
      !host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.')
    ) {
      return {
        valid: false,
        normalized: '',
        displayHost: '',
        errorBn: 'সঠিক ওয়েবসাইট ঠিকানা লিখুন (যেমন: https://yourshop.com)।',
      };
    }
    const hasOnlyRoot = parsed.pathname === '/' && !parsed.search && !parsed.hash;
    const normalized = (hasOnlyRoot ? parsed.origin : parsed.toString()).slice(
      0,
      MAX_STORE_WEBSITE_LENGTH
    );
    const displayHost = host.replace(/^www\./, '');
    return { valid: true, normalized, displayHost, errorBn: null };
  } catch {
    return {
      valid: false,
      normalized: '',
      displayHost: '',
      errorBn: 'সঠিক ওয়েবসাইট ঠিকানা লিখুন (যেমন: https://yourshop.com)।',
    };
  }
}

export function formatStoreWebsiteDisplay(rawUrl: string | null | undefined): string {
  const check = validateStoreWebsiteUrl(rawUrl);
  if (check.valid && check.displayHost) return check.displayHost;
  return '';
}

export const MAX_STORE_LOGO_URL_LENGTH = 512;
export const MAX_STORE_SOCIAL_LINK_LENGTH = 300;

export interface StoreLogoUrlValidationResult {
  valid: boolean;
  normalized: string;
  errorBn: string | null;
}

export function validateStoreLogoUrl(
  raw: string | null | undefined
): StoreLogoUrlValidationResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { valid: true, normalized: '', errorBn: null };
  }
  if (trimmed.length > MAX_STORE_LOGO_URL_LENGTH) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'লোগো URL সর্বোচ্চ ৫১২ অক্ষরের মধ্যে হতে হবে।',
    };
  }
  if (/\s/.test(trimmed) || !/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'লোগো URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।',
    };
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !host ||
      !host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.')
    ) {
      return {
        valid: false,
        normalized: '',
        errorBn: 'সঠিক লোগো URL লিখুন (যেমন: https://yourshop.com/logo.png)।',
      };
    }
    return {
      valid: true,
      normalized: parsed.toString().slice(0, MAX_STORE_LOGO_URL_LENGTH),
      errorBn: null,
    };
  } catch {
    return {
      valid: false,
      normalized: '',
      errorBn: 'সঠিক লোগো URL লিখুন (যেমন: https://yourshop.com/logo.png)।',
    };
  }
}

export interface StoreSocialFieldMeta {
  key: StoreSocialLinkKey;
  label: string;
  placeholder: string;
}

export const STORE_SOCIAL_FIELDS: readonly StoreSocialFieldMeta[] = [
  { key: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/yourpage' },
  { key: 'whatsapp', label: 'WhatsApp', placeholder: 'https://wa.me/8801700000000 অথবা 01700000000' },
  { key: 'telegram', label: 'Telegram', placeholder: 'https://t.me/yourchannel' },
  { key: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@yourchannel' },
  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourshop' },
];

export type NormalizedStoreSocialLinks = Record<StoreSocialLinkKey, string>;

export function createEmptyStoreSocialLinks(): NormalizedStoreSocialLinks {
  return {
    facebook: '',
    whatsapp: '',
    telegram: '',
    youtube: '',
    instagram: '',
  };
}

function validateSingleSocialValue(
  key: StoreSocialLinkKey,
  rawVal: unknown
): { valid: boolean; normalized: string; errorBn: string | null } {
  const label = STORE_SOCIAL_FIELDS.find((f) => f.key === key)?.label || key;
  const trimmed = typeof rawVal === 'string' ? rawVal.trim() : '';
  if (!trimmed) {
    return { valid: true, normalized: '', errorBn: null };
  }
  if (trimmed.length > MAX_STORE_SOCIAL_LINK_LENGTH) {
    return {
      valid: false,
      normalized: '',
      errorBn: `${label} লিংক সর্বোচ্চ ৩০০ অক্ষরের মধ্যে হতে হবে।`,
    };
  }
  if (key === 'whatsapp' && /^\+?[0-9][0-9\-\s]{5,24}$/.test(trimmed)) {
    return { valid: true, normalized: trimmed, errorBn: null };
  }
  if (/\s/.test(trimmed) || !/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      errorBn:
        key === 'whatsapp'
          ? 'WhatsApp লিংক অবশ্যই https://wa.me/... অথবা সঠিক ফোন নম্বর হতে হবে।'
          : `${label} লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।`,
    };
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      !host ||
      !host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.')
    ) {
      return {
        valid: false,
        normalized: '',
        errorBn: `সঠিক ${label} লিংক লিখুন (https://...)।`,
      };
    }
    const hasOnlyRoot = parsed.pathname === '/' && !parsed.search && !parsed.hash;
    const normalized = (hasOnlyRoot ? parsed.origin : parsed.toString()).slice(
      0,
      MAX_STORE_SOCIAL_LINK_LENGTH
    );
    return { valid: true, normalized, errorBn: null };
  } catch {
    return {
      valid: false,
      normalized: '',
      errorBn: `সঠিক ${label} লিংক লিখুন (https://...)।`,
    };
  }
}

export function validateStoreSocialLinks(
  raw: Partial<StoreSocialLinks> | null | undefined
): {
  valid: boolean;
  normalized: NormalizedStoreSocialLinks;
  errorBn: string | null;
  invalidKey: StoreSocialLinkKey | null;
} {
  const normalized = createEmptyStoreSocialLinks();
  if (!raw || typeof raw !== 'object') {
    return { valid: true, normalized, errorBn: null, invalidKey: null };
  }
  for (const key of STORE_SOCIAL_LINK_KEYS) {
    const res = validateSingleSocialValue(key, raw[key]);
    if (!res.valid) {
      return {
        valid: false,
        normalized,
        errorBn: res.errorBn,
        invalidKey: key,
      };
    }
    normalized[key] = res.normalized;
  }
  return { valid: true, normalized, errorBn: null, invalidKey: null };
}

export function normalizeStoreSocialLinks(raw: unknown): NormalizedStoreSocialLinks {
  const normalized = createEmptyStoreSocialLinks();
  if (!raw || typeof raw !== 'object') return normalized;
  const obj = raw as Record<string, unknown>;
  for (const key of STORE_SOCIAL_LINK_KEYS) {
    const res = validateSingleSocialValue(key, obj[key]);
    normalized[key] = res.valid ? res.normalized : '';
  }
  return normalized;
}

export function formatSocialLinkHref(key: StoreSocialLinkKey, value: string): string | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (key === 'whatsapp') {
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return null;
    const e164Digits =
      digits.length === 11 && digits.startsWith('01') ? `88${digits}` : digits;
    return `https://wa.me/${e164Digits}`;
  }
  return null;
}

export function getStoreInitials(name: string, nameEn?: string): string {
  const source = (nameEn && nameEn.trim()) || name.trim();
  if (!source) return 'PV';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function isValidLogoDataUrl(val: string): boolean {
  if (!val) return true;
  if (val.length > 65000) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val);
}

export function computeSquareCropRect(
  width: number,
  height: number
): { sx: number; sy: number; side: number } {
  const safeW = Math.max(1, Math.round(width || 1));
  const safeH = Math.max(1, Math.round(height || 1));
  const side = Math.min(safeW, safeH);
  const sx = Math.floor((safeW - side) / 2);
  const sy = Math.floor((safeH - side) / 2);
  return { sx, sy, side };
}

/**
 * Center-crops an uploaded image File to a square and compresses it into a compact
 * PNG/WebP data URL (< 60KB) suitable for Firestore storage without broken URLs.
 */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধুমাত্র ইমেজ ফাইল (PNG, JPG, WebP) আপলোড করা যাবে।');
  }
  if (file.size > MAX_LOGO_FILE_BYTES) {
    throw new Error('ইমেজ ফাইল সর্বোচ্চ ৫ মেগাবাইট হতে পারবে।');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ইমেজ পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('ইমেজ লোড করা যায়নি।'));
    image.src = rawDataUrl;
  });

  const { sx, sy, side } = computeSquareCropRect(img.width || 1, img.height || 1);
  const targetSide = Math.min(160, Math.max(1, side));

  const canvas = document.createElement('canvas');
  canvas.width = targetSide;
  canvas.height = targetSide;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ইমেজ প্রসেস করা যায়নি।');
  }
  ctx.clearRect(0, 0, targetSide, targetSide);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSide, targetSide);

  // Prefer WebP for crisp transparency + tiny payload; fall back to PNG then JPEG
  let out = canvas.toDataURL('image/webp', 0.85);
  if (!out.startsWith('data:image/webp') || out.length > 58000) {
    out = canvas.toDataURL('image/png');
  }
  if (out.length > 58000) {
    out = canvas.toDataURL('image/jpeg', 0.8);
  }
  if (!isValidLogoDataUrl(out)) {
    throw new Error('ইমেজটির আকার অনেক বড় — আরেকটু ছোট লোগো ব্যবহার করুন।');
  }
  return out;
}

export function buildEmptyEnabledMap(): WalletEnabledMap {
  return { bkash: false, nagad: false, rocket: false, upay: false };
}

export interface PaymentCategoryTabMeta {
  key: PaymentCategoryKey;
  labelBn: string;
}

export const PAYMENT_CATEGORY_TABS: readonly PaymentCategoryTabMeta[] = [
  { key: 'mobile_banking', labelBn: 'মোবাইল ব্যাংকিং' },
  { key: 'card', labelBn: 'কার্ড' },
  { key: 'bank', labelBn: 'ব্যাংক' },
  { key: 'bangla_qr', labelBn: 'বাংলা QR' },
];

export const DEFAULT_STORE_PAYMENT_CATEGORIES: StorePaymentCategories = {
  mobileBanking: true,
  card: false,
  bank: false,
  banglaQr: false,
};

export const DEFAULT_STORE_BANK_DETAILS: StoreBankDetails = {
  bankName: '',
  accountName: '',
  accountNumber: '',
  branch: '',
  routingNumber: '',
};

export const DEFAULT_STORE_BANGLA_QR: StoreBanglaQrConfig = {
  merchantId: '',
  qrImageDataUrl: '',
};

export function normalizeStorePaymentCategories(raw: unknown): StorePaymentCategories {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STORE_PAYMENT_CATEGORIES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    mobileBanking: obj.mobileBanking !== undefined ? Boolean(obj.mobileBanking) : true,
    card: Boolean(obj.card),
    bank: Boolean(obj.bank),
    banglaQr: Boolean(obj.banglaQr),
  };
}

export function normalizeStoreBankDetails(raw: unknown): StoreBankDetails {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STORE_BANK_DETAILS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    bankName: typeof obj.bankName === 'string' ? obj.bankName.trim().slice(0, 120) : '',
    accountName: typeof obj.accountName === 'string' ? obj.accountName.trim().slice(0, 120) : '',
    accountNumber: typeof obj.accountNumber === 'string' ? obj.accountNumber.trim().slice(0, 64) : '',
    branch: typeof obj.branch === 'string' ? obj.branch.trim().slice(0, 120) : '',
    routingNumber: typeof obj.routingNumber === 'string' ? obj.routingNumber.trim().slice(0, 40) : '',
  };
}

export function validateStoreBankDetails(raw: Partial<StoreBankDetails> | null | undefined): {
  valid: boolean;
  normalized: StoreBankDetails;
  errorBn: string | null;
} {
  const normalized = normalizeStoreBankDetails(raw);
  const anyFilled = Boolean(
    normalized.bankName ||
      normalized.accountName ||
      normalized.accountNumber ||
      normalized.branch ||
      normalized.routingNumber
  );
  if (!anyFilled) {
    return { valid: true, normalized, errorBn: null };
  }
  if (!normalized.bankName) {
    return { valid: false, normalized, errorBn: 'ব্যাংকের নাম লিখুন।' };
  }
  if (!normalized.accountName) {
    return { valid: false, normalized, errorBn: 'অ্যাকাউন্টের নাম লিখুন।' };
  }
  if (!normalized.accountNumber) {
    return { valid: false, normalized, errorBn: 'অ্যাকাউন্ট নম্বর লিখুন।' };
  }
  return { valid: true, normalized, errorBn: null };
}

export function hasConfiguredBankDetails(
  bankDetails: Partial<StoreBankDetails> | null | undefined
): boolean {
  const norm = normalizeStoreBankDetails(bankDetails);
  return Boolean(norm.bankName && norm.accountName && norm.accountNumber);
}

export function normalizeStoreBanglaQr(raw: unknown): StoreBanglaQrConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STORE_BANGLA_QR };
  }
  const obj = raw as Record<string, unknown>;
  const rawQr = typeof obj.qrImageDataUrl === 'string' ? obj.qrImageDataUrl.trim() : '';
  return {
    merchantId: typeof obj.merchantId === 'string' ? obj.merchantId.trim().slice(0, 80) : '',
    qrImageDataUrl: rawQr && isValidLogoDataUrl(rawQr) ? rawQr : '',
  };
}

export function hasConfiguredBanglaQr(
  banglaQr: Partial<StoreBanglaQrConfig> | null | undefined
): boolean {
  const norm = normalizeStoreBanglaQr(banglaQr);
  return Boolean(norm.qrImageDataUrl || norm.merchantId);
}

export function validateStoreBanglaQr(raw: Partial<StoreBanglaQrConfig> | null | undefined): {
  valid: boolean;
  normalized: StoreBanglaQrConfig;
  errorBn: string | null;
} {
  const rawQr = typeof raw?.qrImageDataUrl === 'string' ? raw.qrImageDataUrl.trim() : '';
  if (rawQr && !isValidLogoDataUrl(rawQr)) {
    return {
      valid: false,
      normalized: normalizeStoreBanglaQr(raw),
      errorBn: 'আপলোড করা QR ইমেজটি সঠিক নয় বা আকার অনেক বড়।',
    };
  }
  return {
    valid: true,
    normalized: normalizeStoreBanglaQr(raw),
    errorBn: null,
  };
}

/**
 * Compresses an uploaded Bangla QR image File into a crisp square data URL (< 60KB)
 * preserving white background so scanners read the QR cleanly in light and dark modes.
 */
export async function compressQrFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধুমাত্র ইমেজ ফাইল (PNG, JPG, WebP) আপলোড করা যাবে।');
  }
  if (file.size > MAX_LOGO_FILE_BYTES) {
    throw new Error('ইমেজ ফাইল সর্বোচ্চ ৫ মেগাবাইট হতে পারবে।');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ইমেজ পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('ইমেজ লোড করা যায়নি।'));
    image.src = rawDataUrl;
  });

  const maxSide = 320;
  const srcW = Math.max(1, img.width || 1);
  const srcH = Math.max(1, img.height || 1);
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('QR ইমেজ প্রসেস করা যায়নি।');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let out = canvas.toDataURL('image/webp', 0.85);
  if (!out.startsWith('data:image/webp') || out.length > 58000) {
    out = canvas.toDataURL('image/png');
  }
  if (out.length > 58000) {
    out = canvas.toDataURL('image/jpeg', 0.82);
  }
  if (!isValidLogoDataUrl(out)) {
    throw new Error('QR ইমেজটির আকার অনেক বড় — আরেকটু ছোট ফাইল ব্যবহার করুন।');
  }
  return out;
}

/**
 * Returns ONLY the payment categories enabled for the store in display order.
 * Disabled or unconfigured categories are strictly excluded — never shown as placeholders.
 */
export function resolveEnabledPaymentCategories(
  categories: Partial<StorePaymentCategories> | null | undefined,
  options?: {
    hasMobileMethods?: boolean;
    hasCardGateway?: boolean;
    hasBankDetails?: boolean;
    hasBanglaQr?: boolean;
  }
): PaymentCategoryKey[] {
  const norm = normalizeStorePaymentCategories(categories);
  const list: PaymentCategoryKey[] = [];
  if (norm.mobileBanking && options?.hasMobileMethods !== false) list.push('mobile_banking');
  if (norm.card && options?.hasCardGateway !== false) list.push('card');
  if (norm.bank && options?.hasBankDetails !== false) list.push('bank');
  if (norm.banglaQr && options?.hasBanglaQr !== false) list.push('bangla_qr');
  // Fallback: if no configured category resolved, keep mobile_banking when mobile methods exist
  if (list.length === 0 && options?.hasMobileMethods !== false) {
    list.push('mobile_banking');
  }
  return list;
}

/**
 * Builds the compact 3 numbered steps for the Daraz/SSLCommerz-style checkout panel.
 */
export function buildCompactThreeStepsBn(
  method: WalletMethod,
  actionType: PaymentActionType,
  formattedAmount: string
): [string, string, string] {
  const brandName = CHECKOUT_METHOD_BRANDS[method]?.name || WALLET_META[method].name;
  let step1: string;
  switch (actionType) {
    case 'cash_out':
      step1 = `${brandName} অ্যাপে Cash Out খুলুন`;
      break;
    case 'cash_in':
      step1 = `${brandName} এজেন্ট থেকে Cash In করুন`;
      break;
    case 'payment':
      step1 = `${brandName} অ্যাপে Payment খুলুন`;
      break;
    case 'send_money':
    default:
      step1 = `${brandName} অ্যাপে Send Money খুলুন`;
      break;
  }
  return [
    step1,
    `নিচের নম্বরে ${formattedAmount} পাঠান`,
    'TrxID বসিয়ে যাচাই করুন',
  ];
}

/**
 * Returns the buyer-facing order ID ONLY when explicitly provided and distinct from the internal session ID.
 * Guarantees internal session IDs are NEVER rendered anywhere in the payment UI.
 */
export function resolveDisplayOrderId(
  orderId: string | null | undefined,
  sessionId: string | null | undefined
): string {
  const cleanOrder = typeof orderId === 'string' ? orderId.trim() : '';
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanOrder) return '';
  if (cleanSession && cleanOrder === cleanSession) return '';
  return cleanOrder;
}

export type HostedCheckoutStep =
  | 'choose'
  | 'method'
  | 'verifying'
  | 'not_found'
  | 'network_error'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled';

/**
 * Resolves the effective rendered step for the hosted payment page.
 * Ensures that once the session clock expires, EVERY non-paid / non-cancelled state
 * (including `failed`, `verifying`, `not_found`, and `network_error`) transitions cleanly to `expired`.
 */
export function resolveHostedCheckoutEffectiveStep(input: {
  step: HostedCheckoutStep;
  isExpiredByClock: boolean;
}): HostedCheckoutStep {
  if (input.step === 'paid') return 'paid';
  if (input.step === 'cancelled') return 'cancelled';
  if (input.isExpiredByClock) return 'expired';
  return input.step;
}

const TECHNICAL_ERROR_LEAK_RE =
  /(https?:\/\/|workers\.dev|\/session\/|\/api\/|\/v[1-9]\d*\/|\{.*\}|\[.*\]|typeerror|syntaxerror|referenceerror|failed to fetch|networkerror|aborterror|err_|econn|status\s*\(?\d{3}\)?|http\s+\d{3}|\bworker\b|\bjson\b|\bstack\b|\bses_[a-z0-9_-]+)/i;

const HAS_BANGLA_CHAR_RE = /[\u0980-\u09FF]/;

/**
 * Guarantees that buyer-facing error messages on the hosted payment page are always
 * clean, plain Bangla without timestamps, worker URLs, API paths, session IDs, or raw JSON.
 */
export function sanitizeBuyerFacingErrorBn(
  rawMessage: string | null | undefined,
  fallbackBn = 'সার্ভারের সাথে সংযোগ করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
): string {
  const trimmed = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (!trimmed) return fallbackBn;

  // Map common technical/HTTP error patterns to friendly Bangla
  if (/(404|not[\s_-]*found|খুঁজে পাওয়া যায়নি)/i.test(trimmed) && !/মার্চেন্ট তথ্য/.test(trimmed)) {
    return 'পেমেন্ট সেশনটি খুঁজে পাওয়া যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইট থেকে নতুন করে পেমেন্ট শুরু করুন।';
  }
  if (/(\(410\)|expired|মেয়াদ শেষ)/i.test(trimmed)) {
    return 'এই পেমেন্ট সেশনের সময় শেষ হয়ে গেছে। অনুগ্রহ করে দোকানের ওয়েবসাইট থেকে নতুন করে পেমেন্ট শুরু করুন।';
  }

  // Block any message containing URLs, worker/API paths, JSON, raw HTTP status codes, or non-Bangla technical errors
  if (TECHNICAL_ERROR_LEAK_RE.test(trimmed) || !HAS_BANGLA_CHAR_RE.test(trimmed)) {
    return fallbackBn;
  }

  // Strip trailing parenthetical numeric status codes like "(500)" if any slipped through
  const cleaned = trimmed.replace(/\s*\(\d{3}\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fallbackBn;
}

/**
 * Produces clear, timestamp-free Bangla feedback after a manual retry on the fatal error screen
 * so clicking "আবার চেষ্টা করুন" NEVER appears silent even if the same error repeats.
 */
export function buildFatalRetryFeedbackBn(
  sanitizedErrorBn: string,
  attemptCount: number
): string {
  const isNotFound = /খুঁজে পাওয়া যায়নি|পাওয়া যায়নি/.test(sanitizedErrorBn);
  if (isNotFound) {
    if (attemptCount <= 1) {
      return 'আবার যাচাই করা হয়েছে — সেশনটি এখনো পাওয়া যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইট থেকে নতুন করে পেমেন্ট শুরু করুন।';
    }
    return 'পুনরায় যাচাই করেও এই পেমেন্ট সেশনটি খোলা যায়নি। লিঙ্কটি অকার্যকর বা মেয়াদোত্তীর্ণ হয়ে থাকতে পারে — দোকানের ওয়েবসাইটে ফিরে নতুন করে শুরু করুন।';
  }
  if (attemptCount <= 1) {
    return 'আবার চেষ্টা করা হয়েছে, তবে এখনো সার্ভারের সাথে সংযোগ পাওয়া যায়নি। ইন্টারনেট সংযোগ দেখে একটু পর আবার চেষ্টা করুন।';
  }
  return 'পুনরায় চেষ্টা করেও সংযোগ স্থাপন করা যায়নি। অনুগ্রহ করে দোকানের ওয়েবসাইটে ফিরে নতুন করে পেমেন্ট শুরু করুন।';
}

/**
 * Resolves the primary human-friendly Order ID for display everywhere:
 * prefers Worker-generated `displayOrderId` (e.g. `SE-1001`, `KE-1001`),
 * and cleanly falls back to merchant `orderId` for older sessions without `displayOrderId`.
 * Never returns internal `sessionId` when `excludeSessionId` is provided.
 */
export function resolvePrimaryOrderId(input: {
  displayOrderId?: string | null;
  orderId?: string | null;
  sessionId?: string | null;
}): string {
  const cleanSession = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  const cleanDisplay = typeof input.displayOrderId === 'string' ? input.displayOrderId.trim() : '';
  if (cleanDisplay && (!cleanSession || cleanDisplay !== cleanSession)) {
    return cleanDisplay;
  }
  const cleanOrder = typeof input.orderId === 'string' ? input.orderId.trim() : '';
  if (cleanOrder && (!cleanSession || cleanOrder !== cleanSession)) {
    return cleanOrder;
  }
  return '';
}

/**
 * Returns the merchant's own original `orderId` as a secondary reference ONLY when
 * a distinct human `displayOrderId` is already being displayed as primary.
 */
export function resolveSecondaryMerchantOrderId(input: {
  displayOrderId?: string | null;
  orderId?: string | null;
}): string | null {
  const cleanDisplay = typeof input.displayOrderId === 'string' ? input.displayOrderId.trim() : '';
  const cleanOrder = typeof input.orderId === 'string' ? input.orderId.trim() : '';
  if (!cleanDisplay || !cleanOrder) return null;
  if (cleanDisplay.toLowerCase() === cleanOrder.toLowerCase()) return null;
  return cleanOrder;
}

/**
 * Masks the middle digits of a sender mobile number so the full sender number is
 * NEVER exposed on buyer success pages or downloaded payment slips.
 * Examples:
 * - "01712345678" -> "017****5678"
 * - "+8801712345678" -> "017****5678"
 * - "8801812345678" -> "018****5678"
 */
export function maskSenderPhone(raw: string | null | undefined): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  const ascii = toAsciiDigits(trimmed);
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (normalized.startsWith('8801') && normalized.length === 13) {
    normalized = normalized.slice(2);
  }
  if (normalized.length >= 10) {
    return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
  }
  if (normalized.length >= 6) {
    return `${normalized.slice(0, 2)}****${normalized.slice(-2)}`;
  }
  return '****';
}

/**
 * Case-insensitive search matcher across `displayOrderId`, merchant `orderId`,
 * `id`, receiving `number`, `trxId`, and `sender`.
 */
export function matchesSessionOrderSearch(
  session: {
    id: string;
    orderId?: string | null;
    displayOrderId?: string | null;
    number?: string | null;
    trxId?: string | null;
    sender?: string | null;
  },
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return (
    (session.displayOrderId || '').toLowerCase().includes(q) ||
    (session.orderId || '').toLowerCase().includes(q) ||
    (session.id || '').toLowerCase().includes(q) ||
    (session.number || '').toLowerCase().includes(q) ||
    (session.trxId || '').toLowerCase().includes(q) ||
    (session.sender || '').toLowerCase().includes(q)
  );
}

/**
 * Builds the canonical PNG download file name `payment-slip-<displayOrderId>.png`
 * with unsafe filesystem characters stripped cleanly.
 */
export function buildPaymentSlipFileName(orderId: string | null | undefined): string {
  const clean = (typeof orderId === 'string' ? orderId.trim() : '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `payment-slip-${clean || 'receipt'}.png`;
}

export const PAYMENT_PAGE_THEMES: readonly PaymentPageTheme[] = ['system', 'dark', 'light'];

export const DEFAULT_PAYMENT_PAGE_THEME: PaymentPageTheme = 'system';

export const PAYMENT_PAGE_THEME_LABELS_BN: Record<PaymentPageTheme, string> = {
  system: 'ডিফল্ট (সিস্টেম অনুযায়ী)',
  dark: 'নাইট',
  light: 'লাইট',
};

export function normalizePaymentPageTheme(raw: unknown): PaymentPageTheme {
  if (raw === 'dark' || raw === 'light' || raw === 'system') return raw;
  return DEFAULT_PAYMENT_PAGE_THEME;
}

export function resolveEffectiveCheckoutTheme(
  configuredTheme: unknown,
  systemPrefersDark: boolean
): 'dark' | 'light' {
  const mode = normalizePaymentPageTheme(configuredTheme);
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

export function normalizeStoreThemeLookupName(name: string | null | undefined): string {
  return typeof name === 'string' ? name.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}




