import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SECTIONS,
  areRuleMatricesEqual,
  buildStarterStaffRoles,
  checkAdminPermission,
  getPermittedAdminSections,
  isAdminTabPermitted,
  makeEmptyStaffRuleMatrix,
  makeFullSuperAdminRuleMatrix,
  normalizeStaffRuleMatrix,
  resolveStaffEffectiveRules,
  STAFF_AREAS,
  toggleStaffRuleSwitch,
} from './staffRoles';
import type { StaffMemberDoc } from '../types/payment';

test('STAFF_AREAS and ADMIN_SECTIONS share the single 12-section source of truth', () => {
  assert.equal(ADMIN_SECTIONS.length, 12);
  assert.strictEqual(STAFF_AREAS, ADMIN_SECTIONS);
  const keys = new Set(ADMIN_SECTIONS.map((s) => s.key));
  for (const required of [
    'reports',
    'merchants',
    'plans',
    'platform_store',
    'payments',
    'staff',
    'landing',
    'notifications',
    'stores',
    'app_updates',
    'changelog',
    'merchant_notes',
  ]) {
    assert.ok(keys.has(required as never), `Missing admin section '${required}'`);
  }
});

test('normalizeStaffRuleMatrix defaults all missing/ungranted sections to false (default deny)', () => {
  const legacySixKeyRules = {
    merchants: { view: true, create: false, edit: false, delete: false },
  };
  const normalized = normalizeStaffRuleMatrix(legacySixKeyRules);
  assert.equal(normalized.merchants.view, true);
  assert.equal(normalized.platform_store.view, false);
  assert.equal(normalized.staff.view, false);
  assert.equal(normalized.landing.view, false);
  assert.equal(normalized.notifications.view, false);
  assert.equal(normalized.stores.view, false);
  assert.equal(normalized.changelog.view, false);

  const full = makeFullSuperAdminRuleMatrix();
  for (const area of ADMIN_SECTIONS) {
    assert.equal(full[area.key].view, true);
    assert.equal(full[area.key].edit, true);
  }
});

test('getPermittedAdminSections and isAdminTabPermitted hide ungranted sections by default', () => {
  let rules = makeEmptyStaffRuleMatrix();
  rules = toggleStaffRuleSwitch(rules, 'notifications', 'view', true);
  rules = toggleStaffRuleSwitch(rules, 'landing', 'edit', true);

  const checker = (area: keyof typeof rules, action: 'view' | 'create' | 'edit' | 'delete' | 'export') =>
    checkAdminPermission(
      false,
      {
        id: 's1',
        name: 'Staff',
        email: 's@payverify.app',
        phone: '01700000000',
        roleId: 'r1',
        roleName: 'Test',
        hasCustomOverride: false,
        overrideRules: null,
        effectiveRules: rules,
        status: 'active',
        mustChangePassword: false,
        lastLoginAtMs: null,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      },
      area,
      action
    );

  const staffSections = getPermittedAdminSections(false, checker).map((s) => s.tabId);
  assert.deepEqual(staffSections, ['landing', 'notifications']);
  assert.equal(isAdminTabPermitted('landing', false, checker), true);
  assert.equal(isAdminTabPermitted('staff', false, checker), false);
  assert.equal(isAdminTabPermitted('platform_store', false, checker), false);

  // Super Admin sees all sections except hideInSuperAdminMenu ('payments', merged into platform_store)
  const superSections = getPermittedAdminSections(true, () => true).map((s) => s.tabId);
  assert.ok(superSections.includes('platform_store'));
  assert.ok(!superSections.includes('payments'));
});

test('toggleStaffRuleSwitch enforces Part C View dependency (turning View off clears Create/Edit/Delete/Export; turning any on turns View on)', () => {
  let matrix = makeEmptyStaffRuleMatrix();

  matrix = toggleStaffRuleSwitch(matrix, 'payments', 'edit', true);
  assert.equal(matrix.payments.view, true);
  assert.equal(matrix.payments.edit, true);
  assert.equal(matrix.payments.create, false);

  matrix = toggleStaffRuleSwitch(matrix, 'payments', 'delete', true);
  assert.equal(matrix.payments.delete, true);

  matrix = toggleStaffRuleSwitch(matrix, 'payments', 'view', false);
  assert.equal(matrix.payments.view, false);
  assert.equal(matrix.payments.create, false);
  assert.equal(matrix.payments.edit, false);
  assert.equal(matrix.payments.delete, false);

  matrix = toggleStaffRuleSwitch(matrix, 'reports', 'export', true);
  assert.equal(matrix.reports.view, true);
  assert.equal(matrix.reports.export, true);
  matrix = toggleStaffRuleSwitch(matrix, 'reports', 'view', false);
  assert.equal(matrix.reports.view, false);
  assert.equal(matrix.reports.export, false);
});

test('buildStarterStaffRoles ships "মডারেটর" and "সাপোর্ট স্টাফ" editable starter roles with default-deny on ungranted areas', () => {
  const starters = buildStarterStaffRoles(1000);
  assert.equal(starters.length, 2);
  assert.equal(starters[0].name, 'মডারেটর');
  assert.equal(starters[1].name, 'সাপোর্ট স্টাফ');
  assert.equal(starters[0].rules.staff.view, false);
  assert.equal(starters[0].rules.platform_store.view, false);
  assert.equal(starters[1].rules.landing.view, false);
});

test('checkAdminPermission enforces custom role (e.g., "হিসাবরক্ষক" with পেমেন্ট = View only) and blocks disabled staff', () => {
  let accountantRules = makeEmptyStaffRuleMatrix();
  accountantRules = toggleStaffRuleSwitch(accountantRules, 'payments', 'view', true);
  accountantRules = toggleStaffRuleSwitch(accountantRules, 'reports', 'view', true);

  const activeAccountant: StaffMemberDoc = {
    id: 'staff_acc_1',
    name: 'রহিম আহমেদ',
    email: 'accountant@payverify.app',
    phone: '01711000000',
    roleId: 'role_accountant',
    roleName: 'হিসাবরক্ষক',
    hasCustomOverride: false,
    overrideRules: null,
    effectiveRules: resolveStaffEffectiveRules(accountantRules, false, null),
    status: 'active',
    mustChangePassword: false,
    lastLoginAtMs: 2000,
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };

  assert.equal(checkAdminPermission(false, activeAccountant, 'payments', 'view'), true);
  assert.equal(checkAdminPermission(false, activeAccountant, 'payments', 'edit'), false);
  assert.equal(checkAdminPermission(false, activeAccountant, 'payments', 'delete'), false);
  assert.equal(checkAdminPermission(false, activeAccountant, 'merchants', 'view'), false);
  assert.equal(checkAdminPermission(false, activeAccountant, 'plans', 'view'), false);

  const updatedRoleRules = toggleStaffRuleSwitch(accountantRules, 'payments', 'edit', true);
  const reResolved = resolveStaffEffectiveRules(updatedRoleRules, false, null);
  assert.equal(areRuleMatricesEqual(reResolved, updatedRoleRules), true);

  const disabledAccountant: StaffMemberDoc = {
    ...activeAccountant,
    status: 'disabled',
  };
  assert.equal(checkAdminPermission(false, disabledAccountant, 'payments', 'view'), false);
});
