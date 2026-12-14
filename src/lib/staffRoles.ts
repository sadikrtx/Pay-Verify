import type {
  StaffActionKey,
  StaffAreaCrudRule,
  StaffAreaKey,
  StaffMemberDoc,
  StaffRoleDoc,
  StaffRuleMatrix,
} from '../types/payment';

export type AdminSectionTabId =
  | 'summary'
  | 'accounts'
  | 'plans'
  | 'platform_store'
  | 'payments'
  | 'staff'
  | 'landing'
  | 'notifications'
  | 'stores'
  | 'app_updates'
  | 'changelog'
  | 'merchant_notes';

export interface AdminSectionDefinition {
  key: StaffAreaKey;
  tabId: AdminSectionTabId;
  labelBn: string;
  descBn: string;
  supportsExport?: boolean;
  /**
   * Super Admin views Platform Store payments embedded inside `platform_store`,
   * so we avoid showing a duplicate standalone `payments` sidebar link for Super Admin.
   */
  hideInSuperAdminMenu?: boolean;
}

/**
 * Single source of truth for EVERY Admin section — used to build BOTH
 * the Admin portal navigation menu and the Staff permission matrix editor.
 */
export const ADMIN_SECTIONS: ReadonlyArray<AdminSectionDefinition> = [
  {
    key: 'reports',
    tabId: 'summary',
    labelBn: 'রিপোর্ট ও সারসংক্ষেপ',
    descBn: 'সারসংক্ষেপ ও সিএসভি এক্সপোর্ট',
    supportsExport: true,
  },
  {
    key: 'merchants',
    tabId: 'accounts',
    labelBn: 'মার্চেন্ট',
    descBn: 'তালিকা, বিবরণ, অ্যাক্টিভেশন/ব্লক',
  },
  {
    key: 'plans',
    tabId: 'plans',
    labelBn: 'প্ল্যান ও কুপন',
    descBn: 'প্ল্যান, অ্যাড-অন, কুপন মূল্য ও সীমা',
  },
  {
    key: 'platform_store',
    tabId: 'platform_store',
    labelBn: 'প্ল্যাটফর্ম স্টোর (সাবস্ক্রিপশন)',
    descBn: 'সাবস্ক্রিপশন স্টোর কনফিগারেশন ও নম্বর',
  },
  {
    key: 'payments',
    tabId: 'payments',
    labelBn: 'লেনদেন ও SMS',
    descBn: 'প্ল্যাটফর্ম স্টোরের লাইভ সেশন, মেলেনি SMS ও লগ',
    hideInSuperAdminMenu: true,
  },
  {
    key: 'staff',
    tabId: 'staff',
    labelBn: 'স্টাফ ও রোল',
    descBn: 'স্টাফ অ্যাকাউন্ট ও রোল পারমিশন পরিচালনা',
  },
  {
    key: 'landing',
    tabId: 'landing',
    labelBn: 'ল্যান্ডিং পেজ ও ব্র্যান্ড',
    descBn: 'ল্যান্ডিং সেকশন, সাপোর্ট তথ্য ও চ্যাট উইজেট',
  },
  {
    key: 'notifications',
    tabId: 'notifications',
    labelBn: 'বিজ্ঞপ্তি',
    descBn: 'সতর্কতা, পড়া/নতুন স্ট্যাটাস ও পরিচালনা',
  },
  {
    key: 'stores',
    tabId: 'stores',
    labelBn: 'সব স্টোর',
    descBn: 'সিস্টেমের সব স্টোর দেখা ও সক্রিয়/স্থগিত পরিচালনা',
  },
  {
    key: 'app_updates',
    tabId: 'app_updates',
    labelBn: 'Android App আপডেট',
    descBn: 'APK আপলোড ও পাবলিশ',
  },
  {
    key: 'changelog',
    tabId: 'changelog',
    labelBn: 'নতুন কি এসেছে',
    descBn: 'প্ল্যাটফর্ম চেঞ্জলগ প্রকাশ ও সম্পাদনা',
  },
  {
    key: 'merchant_notes',
    tabId: 'merchant_notes',
    labelBn: 'মার্চেন্ট নোট',
    descBn: 'মার্চেন্ট অ্যাকাউন্টে অভ্যন্তরীণ সাপোর্ট নোট',
  },
];

export const STAFF_AREAS: ReadonlyArray<AdminSectionDefinition> = ADMIN_SECTIONS;

export const STARTER_ROLE_IDS = {
  moderator: 'role_starter_moderator',
  support: 'role_starter_support_staff',
} as const;

export function makeEmptyAreaRule(withExport = false): StaffAreaCrudRule & { export?: boolean } {
  const base: StaffAreaCrudRule = {
    view: false,
    create: false,
    edit: false,
    delete: false,
  };
  if (withExport) {
    return { ...base, export: false };
  }
  return base;
}

export function makeEmptyStaffRuleMatrix(): StaffRuleMatrix {
  return {
    reports: { view: false, create: false, edit: false, delete: false, export: false },
    merchants: { view: false, create: false, edit: false, delete: false },
    plans: { view: false, create: false, edit: false, delete: false },
    platform_store: { view: false, create: false, edit: false, delete: false },
    payments: { view: false, create: false, edit: false, delete: false },
    staff: { view: false, create: false, edit: false, delete: false },
    landing: { view: false, create: false, edit: false, delete: false },
    notifications: { view: false, create: false, edit: false, delete: false },
    stores: { view: false, create: false, edit: false, delete: false },
    app_updates: { view: false, create: false, edit: false, delete: false },
    changelog: { view: false, create: false, edit: false, delete: false },
    merchant_notes: { view: false, create: false, edit: false, delete: false },
  };
}

export function makeFullSuperAdminRuleMatrix(): StaffRuleMatrix {
  return {
    reports: { view: true, create: true, edit: true, delete: true, export: true },
    merchants: { view: true, create: true, edit: true, delete: true },
    plans: { view: true, create: true, edit: true, delete: true },
    platform_store: { view: true, create: true, edit: true, delete: true },
    payments: { view: true, create: true, edit: true, delete: true },
    staff: { view: true, create: true, edit: true, delete: true },
    landing: { view: true, create: true, edit: true, delete: true },
    notifications: { view: true, create: true, edit: true, delete: true },
    stores: { view: true, create: true, edit: true, delete: true },
    app_updates: { view: true, create: true, edit: true, delete: true },
    changelog: { view: true, create: true, edit: true, delete: true },
    merchant_notes: { view: true, create: true, edit: true, delete: true },
  };
}

/**
 * Enforces dependency invariant on a single area rule:
 * - If view is false, create/edit/delete/export cannot remain true.
 * - If any of create/edit/delete/export is true, view must be true.
 * - Missing/ungranted sections always default to false (default deny).
 */
export function normalizeAreaRule(
  raw: unknown,
  withExport = false
): StaffAreaCrudRule & { export: boolean } {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  let view = Boolean(obj.view);
  const create = Boolean(obj.create);
  const edit = Boolean(obj.edit);
  const del = Boolean(obj.delete);
  const exp = withExport ? Boolean(obj.export) : false;

  if (create || edit || del || exp) {
    view = true;
  }

  return {
    view,
    create: view ? create : false,
    edit: view ? edit : false,
    delete: view ? del : false,
    export: withExport ? (view ? exp : false) : false,
  };
}

export function normalizeStaffRuleMatrix(raw: unknown): StaffRuleMatrix {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = makeEmptyStaffRuleMatrix();

  for (const area of ADMIN_SECTIONS) {
    const normalized = normalizeAreaRule(obj[area.key], Boolean(area.supportsExport));
    if (area.key === 'reports') {
      result.reports = {
        view: normalized.view,
        create: normalized.create,
        edit: normalized.edit,
        delete: normalized.delete,
        export: normalized.export,
      };
    } else {
      result[area.key] = {
        view: normalized.view,
        create: normalized.create,
        edit: normalized.edit,
        delete: normalized.delete,
      };
    }
  }

  return result;
}

/**
 * Toggles a specific switch (view | create | edit | delete | export) in an area while enforcing:
 * - Turning 'view' off automatically turns off create, edit, delete, and export.
 * - Turning any of create, edit, delete, or export on automatically turns 'view' on.
 */
export function toggleStaffRuleSwitch(
  matrix: StaffRuleMatrix,
  area: StaffAreaKey,
  action: StaffActionKey,
  nextValue: boolean
): StaffRuleMatrix {
  const cloned = normalizeStaffRuleMatrix(matrix);
  const current = { ...cloned[area] } as StaffAreaCrudRule & { export?: boolean };

  if (action === 'view') {
    if (!nextValue) {
      current.view = false;
      current.create = false;
      current.edit = false;
      current.delete = false;
      if (area === 'reports') {
        current.export = false;
      }
    } else {
      current.view = true;
    }
  } else if (action === 'export') {
    if (area === 'reports') {
      current.export = nextValue;
      if (nextValue) {
        current.view = true;
      }
    }
  } else {
    current[action] = nextValue;
    if (nextValue) {
      current.view = true;
    }
  }

  if (area === 'reports') {
    cloned.reports = {
      view: Boolean(current.view),
      create: Boolean(current.create),
      edit: Boolean(current.edit),
      delete: Boolean(current.delete),
      export: Boolean(current.export),
    };
  } else {
    cloned[area] = {
      view: Boolean(current.view),
      create: Boolean(current.create),
      edit: Boolean(current.edit),
      delete: Boolean(current.delete),
    };
  }

  return cloned;
}

export function areRuleMatricesEqual(a: StaffRuleMatrix, b: StaffRuleMatrix): boolean {
  const na = normalizeStaffRuleMatrix(a);
  const nb = normalizeStaffRuleMatrix(b);
  for (const area of ADMIN_SECTIONS) {
    const ra = na[area.key] as StaffAreaCrudRule & { export?: boolean };
    const rb = nb[area.key] as StaffAreaCrudRule & { export?: boolean };
    if (
      ra.view !== rb.view ||
      ra.create !== rb.create ||
      ra.edit !== rb.edit ||
      ra.delete !== rb.delete
    ) {
      return false;
    }
    if (area.key === 'reports' && Boolean(ra.export) !== Boolean(rb.export)) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves the effective rule matrix for a staff member given their role and optional custom override.
 */
export function resolveStaffEffectiveRules(
  roleRules: StaffRuleMatrix | null | undefined,
  hasCustomOverride: boolean,
  overrideRules: StaffRuleMatrix | null | undefined
): StaffRuleMatrix {
  if (hasCustomOverride && overrideRules) {
    return normalizeStaffRuleMatrix(overrideRules);
  }
  if (roleRules) {
    return normalizeStaffRuleMatrix(roleRules);
  }
  return makeEmptyStaffRuleMatrix();
}

/**
 * Checks if the actor (Super Admin or active Staff Member) has permission for (area, action).
 * Deny-by-default for any ungranted or unrecognized section.
 */
export function checkAdminPermission(
  isSuperAdmin: boolean,
  staffMember: StaffMemberDoc | null | undefined,
  area: StaffAreaKey,
  action: StaffActionKey
): boolean {
  if (isSuperAdmin) return true;
  if (!staffMember || staffMember.status !== 'active') return false;
  const areaRule = staffMember.effectiveRules[area] as
    | (StaffAreaCrudRule & { export?: boolean })
    | undefined;
  if (!areaRule) return false;
  if (action === 'export') {
    return Boolean(areaRule.view && areaRule.export);
  }
  if (action === 'view') {
    return Boolean(areaRule.view);
  }
  return Boolean(areaRule.view && areaRule[action]);
}

export function getAdminSectionByTabId(
  tabId: string
): AdminSectionDefinition | undefined {
  return ADMIN_SECTIONS.find((sec) => sec.tabId === tabId);
}

/**
 * Returns ONLY the Admin sections permitted for the current user from the single ADMIN_SECTIONS list.
 * Any ungranted section is hidden (default deny).
 */
export function getPermittedAdminSections(
  isSuperAdmin: boolean,
  canAdmin: (area: StaffAreaKey, action: StaffActionKey) => boolean
): AdminSectionDefinition[] {
  return ADMIN_SECTIONS.filter((sec) => {
    if (isSuperAdmin) {
      return !sec.hideInSuperAdminMenu;
    }
    return canAdmin(sec.key, 'view');
  });
}

export function isAdminTabPermitted(
  tabId: string,
  isSuperAdmin: boolean,
  canAdmin: (area: StaffAreaKey, action: StaffActionKey) => boolean
): boolean {
  if (isSuperAdmin) return true;
  const sec = getAdminSectionByTabId(tabId);
  if (!sec) return false;
  return canAdmin(sec.key, 'view');
}

/**
 * Two built-in starter roles ("মডারেটর" and "সাপোর্ট স্টাফ") shipped as ordinary editable roles.
 * All newly-added sections start denied (false) unless explicitly granted by Super Admin.
 */
export function buildStarterStaffRoles(nowMs = Date.now()): StaffRoleDoc[] {
  const moderatorRules = normalizeStaffRuleMatrix({
    reports: { view: true, create: false, edit: false, delete: false, export: true },
    merchants: { view: true, create: false, edit: true, delete: false },
    plans: { view: true, create: false, edit: false, delete: false },
    payments: { view: true, create: false, edit: true, delete: false },
    app_updates: { view: true, create: true, edit: true, delete: false },
    merchant_notes: { view: true, create: true, edit: true, delete: true },
  });

  const supportStaffRules = normalizeStaffRuleMatrix({
    reports: { view: true, create: false, edit: false, delete: false, export: false },
    merchants: { view: true, create: false, edit: false, delete: false },
    plans: { view: true, create: false, edit: false, delete: false },
    payments: { view: true, create: false, edit: false, delete: false },
    app_updates: { view: false, create: false, edit: false, delete: false },
    merchant_notes: { view: true, create: true, edit: true, delete: false },
  });

  return [
    {
      id: STARTER_ROLE_IDS.moderator,
      name: 'মডারেটর',
      rules: moderatorRules,
      isStarter: true,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    },
    {
      id: STARTER_ROLE_IDS.support,
      name: 'সাপোর্ট স্টাফ',
      rules: supportStaffRules,
      isStarter: true,
      createdAtMs: nowMs + 1,
      updatedAtMs: nowMs + 1,
    },
  ];
}
