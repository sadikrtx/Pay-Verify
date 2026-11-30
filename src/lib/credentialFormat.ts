import type { PayStoreDoc } from '../types/payment';

export function formatMaskedWebhookSecret(tail?: string | null): string {
  const cleanTail = (tail || '').trim();
  if (cleanTail.length > 0) {
    return `whsec_••••••••••••••••••••${cleanTail.slice(-4)}`;
  }
  return 'whsec_••••••••••••••••••••••••';
}

export function formatMaskedStoreKeyHash(
  store: Pick<PayStoreDoc, 'storeKeyLegacy' | 'storeKeyHash'>
): string {
  if (store.storeKeyLegacy) {
    return 'পূর্ববর্তী স্টোর কী সক্রিয় রয়েছে (কোনো পরিবর্তন ছাড়াই চলবে)';
  }
  const hash = (store.storeKeyHash || '').trim();
  if (hash.length >= 12) {
    return `কী হ্যাশ: ${hash.slice(0, 8)}••••••••••••${hash.slice(-4)}`;
  }
  if (hash.length > 0) {
    return `কী হ্যাশ: ${hash.slice(0, 4)}••••••••••••`;
  }
  return 'স্টোর API কী সংরক্ষিত আছে';
}
