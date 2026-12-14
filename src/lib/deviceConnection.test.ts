import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectNewlyConnectedPhone,
  resolvePairingTokenVisualState,
} from './deviceConnection';
import { filterActivePairingTokens } from './merchantTruth';
import { buildPairingQrPayload } from './planEngine';
import type { PairingTokenDoc, PayDeviceDoc } from '../types/payment';

function makeToken(overrides: Partial<PairingTokenDoc> = {}): PairingTokenDoc {
  const createdAtMs = overrides.createdAtMs ?? 1_700_000_000_000;
  return {
    id: overrides.id ?? 'tok_1',
    code: overrides.code ?? 'PV-884210',
    accountId: overrides.accountId ?? 'acct_1',
    deviceName: overrides.deviceName ?? 'কাউন্টার ফোন',
    expiresAtMs: overrides.expiresAtMs ?? createdAtMs + 10 * 60 * 1000,
    usedAtMs: overrides.usedAtMs ?? null,
    createdAtMs,
  };
}

function makeDevice(overrides: Partial<PayDeviceDoc> = {}): PayDeviceDoc {
  const createdAtMs = overrides.createdAtMs ?? 1_700_000_000_000;
  return {
    id: overrides.id ?? 'dev_1',
    accountId: overrides.accountId ?? 'acct_1',
    storeId: overrides.storeId ?? null,
    name: overrides.name ?? 'কাউন্টার ফোন',
    model: overrides.model ?? 'Pixel 8',
    installId: overrides.installId ?? 'inst_abc123',
    keyHash: overrides.keyHash ?? 'hash_123',
    pairedAtMs: overrides.pairedAtMs ?? createdAtMs,
    createdAtMs,
    lastSeenAtMs: overrides.lastSeenAtMs ?? createdAtMs,
    active: overrides.active ?? true,
  };
}

test('State A (waiting): active token keeps exact same QR payload on reopen and remains waiting before expiry', () => {
  const t0 = 1_700_000_000_000;
  const tok = makeToken({ createdAtMs: t0, expiresAtMs: t0 + 600_000, usedAtMs: null });

  assert.equal(resolvePairingTokenVisualState(tok, t0 + 120_000), 'waiting');
  assert.equal(filterActivePairingTokens([tok], t0 + 120_000).length, 1);

  const generatedPayload = buildPairingQrPayload('https://api.payverify.example/', tok.code);
  const reopenedPayload = buildPairingQrPayload('https://api.payverify.example/', tok.code);
  assert.equal(reopenedPayload, generatedPayload);
});

test('State B (phone connected): detects used token or new device even when modal closed, hides token, never false-triggers on old devices', () => {
  const t0 = 1_700_000_000_000;
  const oldDevice = makeDevice({
    id: 'dev_old',
    name: 'পুরোনো ফোন',
    createdAtMs: t0 - 86_400_000,
    pairedAtMs: t0 - 86_400_000,
  });

  // Delayed initial load of historical device must NOT trigger "phone just connected"
  const initialRes = detectNewlyConnectedPhone({
    watchedTokensById: new Map(),
    pairingTokens: [],
    knownActiveDeviceIds: new Set(),
    activeDevices: [oldDevice],
    nowMs: t0,
    mountedAtMs: t0,
  });
  assert.equal(initialRes, null);

  // Active token watched while user is on page (whether modal open or closed)
  const activeTok = makeToken({ id: 'tok_live', code: 'PV-991122', deviceName: 'ক্যাশিয়ার ফোন', createdAtMs: t0 });
  const watched = new Map<string, PairingTokenDoc>([[activeTok.id, activeTok]]);

  // Phone pairs -> token becomes used and new active device arrives
  const usedTok = makeToken({ ...activeTok, usedAtMs: t0 + 15_000 });
  const newDev = makeDevice({
    id: 'dev_new',
    name: 'ক্যাশিয়ার ফোন',
    createdAtMs: t0 + 15_000,
    pairedAtMs: t0 + 15_000,
  });

  assert.equal(resolvePairingTokenVisualState(usedTok, t0 + 15_000), 'connected');
  assert.equal(filterActivePairingTokens([usedTok], t0 + 15_000).length, 0);

  const connected = detectNewlyConnectedPhone({
    watchedTokensById: watched,
    pairingTokens: [usedTok],
    knownActiveDeviceIds: new Set([oldDevice.id]),
    activeDevices: [oldDevice, newDev],
    nowMs: t0 + 15_000,
    mountedAtMs: t0,
  });
  assert.ok(connected);
  assert.equal(connected.deviceId, 'dev_new');
  assert.equal(connected.deviceName, 'ক্যাশিয়ার ফোন');
});

test('State C (expired unused): marks token expired at expiresAtMs and removes it from active tokens', () => {
  const t0 = 1_700_000_000_000;
  const tok = makeToken({ createdAtMs: t0, expiresAtMs: t0 + 600_000, usedAtMs: null });

  assert.equal(resolvePairingTokenVisualState(tok, t0 + 600_000), 'expired');
  assert.equal(filterActivePairingTokens([tok], t0 + 600_000).length, 0);
});

test('DeviceConnectionView wires QR reopen button, waiting indicator, auto-close/banner, and expired regenerate button', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DeviceConnectionView.tsx'),
    'utf8'
  );
  assert.match(src, /QR দেখুন/);
  assert.match(src, /কোড কপি করুন/);
  assert.match(src, /ফোনে স্ক্যানের অপেক্ষায় আছি\.\.\./);
  assert.match(src, /ফোন সংযুক্ত হয়েছে/);
  assert.match(src, /মেয়াদ শেষ/);
  assert.match(src, /নতুন কোড তৈরি করুন/);
  assert.match(src, /buildPairingQrPayload/);
});
