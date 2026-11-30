import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNotificationReadState,
  countUnreadNotifications,
  dismissNotificationState,
  markAllNotificationsReadState,
  markNotificationReadState,
  type NotificationReadStateMap,
  type SuperAdminNotification,
} from './platformLogic';
import { formatBanglaDateTime, formatIsoDateBn } from './money';

const SAMPLE_NOTIFICATIONS: SuperAdminNotification[] = [
  {
    id: 'n1',
    kind: 'new_signup',
    severity: 'info',
    messageBn: 'নতুন মার্চেন্ট সাইনআপ: a@example.com',
    accountId: 'acc1',
    accountEmail: 'a@example.com',
    timestampMs: 1_764_400_000_000,
  },
  {
    id: 'n2',
    kind: 'device_rejected',
    severity: 'danger',
    messageBn: 'অস্বীকৃত ডিভাইস সতর্কতা',
    accountId: 'acc2',
    accountEmail: 'b@example.com',
    timestampMs: 1_764_390_000_000,
  },
  {
    id: 'n3',
    kind: 'paid_expired',
    severity: 'warning',
    messageBn: 'ট্রায়াল মেয়াদ শেষ',
    accountId: 'acc3',
    accountEmail: 'c@example.com',
    timestampMs: 1_764_380_000_000,
  },
];

test('Prompt 56 #4: Notification read/unread/dismiss state tracks exact unread badge count', () => {
  let state: NotificationReadStateMap = {};

  // All 3 unread initially
  let list = applyNotificationReadState(SAMPLE_NOTIFICATIONS, state);
  assert.equal(list.length, 3);
  assert.equal(countUnreadNotifications(SAMPLE_NOTIFICATIONS, state), 3);

  // Clicking one marks it read -> unread count drops from 3 to 2
  state = markNotificationReadState(state, 'n1', 100);
  list = applyNotificationReadState(SAMPLE_NOTIFICATIONS, state);
  assert.equal(list.find((n) => n.id === 'n1')?.isRead, true);
  assert.equal(countUnreadNotifications(SAMPLE_NOTIFICATIONS, state), 2);

  // Dismissing n2 removes it from list -> unread count drops to 1
  state = dismissNotificationState(state, 'n2', 200);
  list = applyNotificationReadState(SAMPLE_NOTIFICATIONS, state);
  assert.equal(list.length, 2);
  assert.equal(list.some((n) => n.id === 'n2'), false);
  assert.equal(countUnreadNotifications(SAMPLE_NOTIFICATIONS, state), 1);

  // Mark all remaining read -> unread count is 0 while items stay visible
  state = markAllNotificationsReadState(state, list, 300);
  list = applyNotificationReadState(SAMPLE_NOTIFICATIONS, state);
  assert.equal(list.length, 2);
  assert.equal(countUnreadNotifications(SAMPLE_NOTIFICATIONS, state), 0);
});

test('Prompt 56 #6: Bangla date helpers format ISO dates and timestamps cleanly in Bangla', () => {
  const bnDate = formatIsoDateBn('2026-11-29');
  assert.ok(bnDate.includes('২৯'));
  assert.ok(bnDate.includes('নভেম্বর'));
  assert.ok(bnDate.includes('২০২৬'));

  const bnDt = formatBanglaDateTime(Date.UTC(2026, 10, 29, 10, 30));
  assert.ok(bnDt.includes('২০২৬'));
  assert.ok(bnDt.includes('নভে'));
});
