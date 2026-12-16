import type { PayDeviceDoc, PaySessionDoc, PaySmsDoc, PayStoreDoc } from '../types/payment';
import { formatCopyAmount } from './money';
import {
  normalizePaymentAccounts,
  normalizeStoreBanglaQr,
  normalizeStoreBankDetails,
  normalizeStorePaymentCategories,
} from './checkoutFlow';

function sanitizeFileSlug(raw: string): string {
  const cleaned = String(raw || 'store')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'store';
}

function escapeCsvCell(raw: unknown): string {
  const text = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function safeIso(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    return new Date(ms).toISOString();
  } catch {
    return '';
  }
}

export function buildStoreBackupFilePrefix(store: Pick<PayStoreDoc, 'id' | 'name' | 'nameEn'>): string {
  const slug = sanitizeFileSlug(store.nameEn || store.name || store.id);
  const datePart = new Date().toISOString().slice(0, 10);
  return `payverify_${slug}_${datePart}`;
}

/**
 * Builds UTF-8 BOM CSV for paid transactions belonging to `store.id`.
 */
export function buildStoreTransactionsCsv(
  store: Pick<PayStoreDoc, 'id' | 'name' | 'nameEn'>,
  sessions: ReadonlyArray<PaySessionDoc>
): { csv: string; rowCount: number; filename: string } {
  const matching = sessions.filter((s) => s.storeId === store.id && s.status === 'paid');
  const headers = [
    'Order ID',
    'Merchant Order ID',
    'Method',
    'Receiving Number',
    'Amount (BDT)',
    'Payable (BDT)',
    'TrxID',
    'Sender',
    'Source',
    'Is Test',
    'Created At (ISO)',
    'Paid At (ISO)',
  ];
  const rows = matching.map((s) => [
    s.displayOrderId || s.orderId || '',
    s.orderId || '',
    s.method || '',
    s.number || '',
    formatCopyAmount(s.amountPaisa),
    formatCopyAmount(s.payablePaisa),
    s.trxId || '',
    s.sender || '',
    s.source || '',
    s.isTest ? 'yes' : 'no',
    safeIso(s.createdAtMs),
    safeIso(s.paidAtMs),
  ]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    rowCount: matching.length,
    filename: `${buildStoreBackupFilePrefix(store)}_transactions.csv`,
  };
}

/**
 * Builds UTF-8 BOM CSV for all payment sessions / orders belonging to `store.id`.
 */
export function buildStoreSessionsCsv(
  store: Pick<PayStoreDoc, 'id' | 'name' | 'nameEn'>,
  sessions: ReadonlyArray<PaySessionDoc>
): { csv: string; rowCount: number; filename: string } {
  const matching = sessions.filter((s) => s.storeId === store.id);
  const headers = [
    'Order ID',
    'Merchant Order ID',
    'Status',
    'Method',
    'Receiving Number',
    'Amount (BDT)',
    'Payable (BDT)',
    'TrxID',
    'Sender',
    'Source',
    'Failure Reason',
    'Created At (ISO)',
    'Expires At (ISO)',
    'Paid At (ISO)',
  ];
  const rows = matching.map((s) => [
    s.displayOrderId || s.orderId || '',
    s.orderId || '',
    s.status || '',
    s.method || '',
    s.number || '',
    formatCopyAmount(s.amountPaisa),
    formatCopyAmount(s.payablePaisa),
    s.trxId || '',
    s.sender || '',
    s.source || '',
    s.failureReason || '',
    safeIso(s.createdAtMs),
    safeIso(s.expiresAtMs),
    safeIso(s.paidAtMs),
  ]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    rowCount: matching.length,
    filename: `${buildStoreBackupFilePrefix(store)}_sessions.csv`,
  };
}

/**
 * Builds UTF-8 BOM CSV for incoming payment SMS logs belonging to `store.id`.
 */
export function buildStoreSmsCsv(
  store: Pick<PayStoreDoc, 'id' | 'name' | 'nameEn'>,
  smsList: ReadonlyArray<PaySmsDoc>
): { csv: string; rowCount: number; filename: string } {
  const matching = smsList.filter((m) => m.storeId === store.id);
  const headers = [
    'Method',
    'Amount (BDT)',
    'TrxID',
    'Sender',
    'Receiver Number',
    'Match Result',
    'Matched',
    'Simulated',
    'SMS Time (ISO)',
    'Received At (ISO)',
    'Raw Text',
  ];
  const rows = matching.map((m) => [
    m.method || '',
    formatCopyAmount(m.amountPaisa),
    m.trxId || '',
    m.sender || '',
    m.receiverNumber || '',
    m.matchResult || '',
    m.matched ? 'yes' : 'no',
    m.simulated ? 'yes' : 'no',
    safeIso(m.smsTimeMs),
    safeIso(m.receivedAtMs),
    m.raw || '',
  ]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    rowCount: matching.length,
    filename: `${buildStoreBackupFilePrefix(store)}_sms_logs.csv`,
  };
}

/**
 * Builds a complete, secret-safe JSON backup snapshot for `store` before deletion.
 * Sensitive hashes/secrets are never exported in raw form.
 */
export function buildStoreFullBackupJson(input: {
  store: PayStoreDoc;
  sessions: ReadonlyArray<PaySessionDoc>;
  smsList: ReadonlyArray<PaySmsDoc>;
  devices: ReadonlyArray<PayDeviceDoc>;
  exportedAtMs?: number;
}): { json: string; filename: string } {
  const { store, sessions, smsList, devices, exportedAtMs = Date.now() } = input;
  const storeSessions = sessions.filter((s) => s.storeId === store.id);
  const storeSms = smsList.filter((m) => m.storeId === store.id);
  const storeDevices = devices.filter((d) => d.storeId === store.id);

  const payload = {
    schemaVersion: 1,
    exportedAt: safeIso(exportedAtMs),
    store: {
      id: store.id,
      name: store.name,
      nameEn: store.nameEn || '',
      status: store.status || 'active',
      websiteUrl: store.websiteUrl || '',
      socialLinks: store.socialLinks || {},
      accentColor: store.accentColor,
      uniquePaisa: store.uniquePaisa,
      sessionMinutes: store.sessionMinutes,
      numbers: store.numbers,
      numberEnabled: store.numberEnabled,
      paymentAccounts: normalizePaymentAccounts(store.paymentAccounts, store.numbers),
      paymentCategories: normalizeStorePaymentCategories(store.paymentCategories),
      bankDetails: normalizeStoreBankDetails(store.bankDetails),
      banglaQr: normalizeStoreBanglaQr(store.banglaQr),
      webhookUrl: store.webhookUrl || '',
      connectedWebsiteName: store.connectedWebsiteName || '',
      webhookSecretConfigured: Boolean(store.webhookSecretSet),
      webhookSecretTail: store.webhookSecretTail || null,
      apiCredentialConfigured: Boolean(store.apiCredential?.key),
      apiKeyMasked: store.apiCredential?.key
        ? `${store.apiCredential.key.slice(0, 10)}••••`
        : null,
      apiSecretMasked: store.apiCredential?.secretMasked || null,
      createdAt: safeIso(store.createdAtMs),
    },
    counts: {
      paidTransactions: storeSessions.filter((s) => s.status === 'paid').length,
      sessions: storeSessions.length,
      smsLogs: storeSms.length,
      devices: storeDevices.length,
    },
    sessions: storeSessions.map((s) => ({
      orderId: s.displayOrderId || s.orderId || '',
      merchantOrderId: s.orderId || '',
      status: s.status,
      method: s.method,
      number: s.number,
      amountPaisa: s.amountPaisa,
      payablePaisa: s.payablePaisa,
      trxId: s.trxId,
      sender: s.sender,
      source: s.source,
      isTest: Boolean(s.isTest),
      failureReason: s.failureReason ?? null,
      createdAt: safeIso(s.createdAtMs),
      expiresAt: safeIso(s.expiresAtMs),
      paidAt: safeIso(s.paidAtMs),
    })),
    smsLogs: storeSms.map((m) => ({
      method: m.method,
      amountPaisa: m.amountPaisa,
      trxId: m.trxId,
      sender: m.sender,
      receiverNumber: m.receiverNumber ?? null,
      matchResult: m.matchResult,
      matched: m.matched,
      simulated: Boolean(m.simulated),
      smsTime: safeIso(m.smsTimeMs),
      receivedAt: safeIso(m.receivedAtMs),
      raw: m.raw,
    })),
    devices: storeDevices.map((d) => ({
      id: d.id,
      name: d.name,
      model: d.model || null,
      active: d.active,
      pairedAt: safeIso(d.pairedAtMs ?? d.createdAtMs),
      lastSeenAt: safeIso(d.lastSeenAtMs),
    })),
  };

  return {
    json: JSON.stringify(payload, null, 2),
    filename: `${buildStoreBackupFilePrefix(store)}_full_backup.json`,
  };
}

export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string
): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
