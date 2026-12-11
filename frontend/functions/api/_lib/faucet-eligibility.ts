/** Pure faucet Get-test-assets eligibility (unit-tested; no secrets). */

export const FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const FAUCET_KOL_CAP = 1000n;

export type FaucetEligibilityInput = {
  nowMs: number;
  /** Last mint timestamp for payment key and/or stake key (earliest wins). */
  lastMintMs: number | null;
  /** Current wallet `$KOL` balance under the faucet policy. */
  kolBalance: bigint;
};

export type FaucetEligibilityOk = {
  eligible: true;
  reason: null;
  retryAfterMs: null;
  kolBalance: string;
};

export type FaucetEligibilityDenied = {
  eligible: false;
  reason: "cooldown" | "kol_cap";
  message: string;
  retryAfterMs: number | null;
  kolBalance: string;
};

export type FaucetEligibilityResult =
  | FaucetEligibilityOk
  | FaucetEligibilityDenied;

export function evaluateFaucetEligibility(
  input: FaucetEligibilityInput,
): FaucetEligibilityResult {
  const kolBalance = input.kolBalance < 0n ? 0n : input.kolBalance;
  const kolStr = kolBalance.toString();

  if (kolBalance >= FAUCET_KOL_CAP) {
    return {
      eligible: false,
      reason: "kol_cap",
      message: `Wallet already holds ${kolStr} KOL (cap ${FAUCET_KOL_CAP.toString()}). Spend or wait before requesting more.`,
      retryAfterMs: null,
      kolBalance: kolStr,
    };
  }

  if (input.lastMintMs != null) {
    const elapsed = input.nowMs - input.lastMintMs;
    if (elapsed < FAUCET_COOLDOWN_MS) {
      const retryAfterMs = FAUCET_COOLDOWN_MS - elapsed;
      const hours = Math.ceil(retryAfterMs / (60 * 60 * 1000));
      return {
        eligible: false,
        reason: "cooldown",
        message: `Faucet cooldown: try again in ~${hours}h.`,
        retryAfterMs,
        kolBalance: kolStr,
      };
    }
  }

  return {
    eligible: true,
    reason: null,
    retryAfterMs: null,
    kolBalance: kolStr,
  };
}

/** Merge last-mint timestamps; keep the most recent. */
export function latestMintMs(
  ...timestamps: Array<number | null | undefined>
): number | null {
  let best: number | null = null;
  for (const t of timestamps) {
    if (t == null || !Number.isFinite(t)) continue;
    if (best == null || t > best) best = t;
  }
  return best;
}
