export type StoreSettingsTab = 'general' | 'numbers' | 'connections' | 'team';

export interface StoreSettingsTabMeta {
  id: StoreSettingsTab;
  label: string;
}

export const STORE_SETTINGS_TABS: ReadonlyArray<StoreSettingsTabMeta> = [
  { id: 'general', label: 'সাধারণ' },
  { id: 'numbers', label: 'পেমেন্ট নম্বর' },
  { id: 'connections', label: 'সংযোগ' },
  { id: 'team', label: 'টিম' },
];

const VALID_STORE_SETTINGS_TABS = new Set<string>(STORE_SETTINGS_TABS.map((t) => t.id));

export function isExplicitStoreSettingsTab(raw: string | null | undefined): raw is StoreSettingsTab {
  if (!raw) return false;
  return VALID_STORE_SETTINGS_TABS.has(raw.trim().toLowerCase());
}

export function parseStoreSettingsTab(raw: string | null | undefined): StoreSettingsTab {
  if (!raw) return 'general';
  const normalized = raw.trim().toLowerCase();
  if (VALID_STORE_SETTINGS_TABS.has(normalized)) {
    return normalized as StoreSettingsTab;
  }
  return 'general';
}

export function readStoreSettingsTabFromSearch(search: string): StoreSettingsTab {
  const params = new URLSearchParams(search);
  return parseStoreSettingsTab(params.get('tab'));
}

export function buildStoreSettingsTabUrl(currentHref: string, tab: StoreSettingsTab): string {
  const url = new URL(currentHref);
  url.searchParams.set('section', 'store_settings');
  url.searchParams.set('tab', tab);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function readInitialMerchantSectionFromSearch<T extends string>(
  search: string,
  validSections: ReadonlyArray<T>,
  storeSettingsSection: T
): T | null {
  const params = new URLSearchParams(search);
  const rawSection = params.get('section')?.trim() || '';
  if (rawSection && (validSections as readonly string[]).includes(rawSection)) {
    return rawSection as T;
  }
  if (isExplicitStoreSettingsTab(params.get('tab'))) {
    return storeSettingsSection;
  }
  return null;
}

export function buildMerchantSectionUrl<T extends string>(
  currentHref: string,
  section: T,
  defaultSection: T,
  storeSettingsSection: T
): string {
  const url = new URL(currentHref);
  if (section === defaultSection) {
    url.searchParams.delete('section');
  } else {
    url.searchParams.set('section', section);
  }
  if (section !== storeSettingsSection) {
    url.searchParams.delete('tab');
  } else if (!isExplicitStoreSettingsTab(url.searchParams.get('tab'))) {
    url.searchParams.set('tab', 'general');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
