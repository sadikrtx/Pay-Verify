import type { PairingTokenDoc, PayDeviceDoc } from '../types/payment';

export type ModalTokenVisualState = 'waiting' | 'connected' | 'expired';

export interface PhoneConnectionSuccessState {
  deviceId: string | null;
  deviceName: string;
  connectedAtMs: number;
}

/**
 * Resolves the live state of a pairing token shown in the QR modal or token card:
 * - 'connected': token has been marked used (phone paired)
 * - 'expired': token reached expiresAtMs without being used
 * - 'waiting': token is still active, unused, and within its 10-minute window
 */
export function resolvePairingTokenVisualState(
  token: Pick<PairingTokenDoc, 'usedAtMs' | 'expiresAtMs'>,
  nowMs: number
): ModalTokenVisualState {
  if (token.usedAtMs !== null) {
    return 'connected';
  }
  if (nowMs >= token.expiresAtMs) {
    return 'expired';
  }
  return 'waiting';
}

/**
 * Detects whether a previously active/watched pairing token was just used OR a brand-new
 * active device just appeared, returning the connected-device success banner payload.
 */
export function detectNewlyConnectedPhone(input: {
  watchedTokensById: ReadonlyMap<string, PairingTokenDoc>;
  pairingTokens: ReadonlyArray<PairingTokenDoc>;
  knownActiveDeviceIds: ReadonlySet<string> | null;
  activeDevices: ReadonlyArray<PayDeviceDoc>;
  nowMs: number;
  mountedAtMs?: number;
}): PhoneConnectionSuccessState | null {
  const {
    watchedTokensById,
    pairingTokens,
    knownActiveDeviceIds,
    activeDevices,
    nowMs,
    mountedAtMs,
  } = input;

  let usedWatchedToken: PairingTokenDoc | null = null;
  if (watchedTokensById.size > 0) {
    for (const tok of pairingTokens) {
      if (watchedTokensById.has(tok.id) && tok.usedAtMs !== null) {
        usedWatchedToken = tok;
        break;
      }
    }
  }

  const newDevice =
    knownActiveDeviceIds !== null
      ? activeDevices.find((d) => {
          if (knownActiveDeviceIds.has(d.id)) return false;
          if (usedWatchedToken) return true;
          if (typeof mountedAtMs === 'number') {
            const pairedTime = d.pairedAtMs ?? d.createdAtMs;
            return pairedTime >= mountedAtMs - 60_000;
          }
          return true;
        }) ?? null
      : null;

  if (!newDevice && !usedWatchedToken) {
    return null;
  }

  const matchedDevice =
    newDevice ??
    (usedWatchedToken
      ? [...activeDevices].sort(
          (a, b) => (b.pairedAtMs ?? b.createdAtMs) - (a.pairedAtMs ?? a.createdAtMs)
        )[0] ?? null
      : null);

  return {
    deviceId: matchedDevice?.id ?? null,
    deviceName:
      matchedDevice?.name ||
      usedWatchedToken?.deviceName ||
      'দোকানের ফোন',
    connectedAtMs: nowMs,
  };
}
