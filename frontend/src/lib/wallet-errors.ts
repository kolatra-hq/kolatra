/**
 * Map Mesh / CIP-30 / browser wallet / proxy failures to short, actionable copy.
 * Falls back to the original message when nothing matches.
 */

import { PREPROD_DEPLOYMENT } from "./preprod-deployment";

export const ERR_WALLET_REJECTED =
  "You rejected the request in the wallet. Nothing was submitted.";

export const ERR_WRONG_NETWORK =
  "Wallet is on the wrong network. Switch to the network shown in the app header, then reconnect.";

/** Prefer this exact preprod/mainnet copy when present on the error. */
export const ERR_WALLET_ON_MAINNET_FOR_PREPROD =
  "This wallet is on Mainnet. Switch it to Preprod and connect again.";

export const ERR_INSUFFICIENT_COLLATERAL =
  "Collateral is below this offer’s minimum. Enter at least the minimum collateral and try again.";

export const ERR_INSUFFICIENT_BALANCE =
  "Insufficient ADA in the wallet for this transaction (principal, collateral, and fees).";

export const ERR_BORROW_PAUSED =
  "Borrow is paused by protocol Settings. Repay, Claim, and Cancel still work; try Borrow again after unpause.";

export const ERR_PROVIDER_RATE_LIMITED =
  "Chain provider rate-limited this request (HTTP 429). Wait a moment and try again.";

/** Coin selection / UTxO lag right after a confirmed submit. */
export const ERR_TX_SETTLING =
  "Your previous transaction is still settling. Try again in a minute.";

function rawMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return String(err ?? "Unknown error");
}

function utf8Hex(value: string): string {
  return Array.from(new TextEncoder().encode(value))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Known preprod faucet asset unit (full or truncated) → display name. */
function knownAssetName(unitOrFragment: string): string | null {
  const raw = unitOrFragment.trim().toLowerCase();
  const policy = PREPROD_DEPLOYMENT.testAssets.policyId.toLowerCase();
  const names = [
    PREPROD_DEPLOYMENT.testAssets.kolAssetName,
    ...PREPROD_DEPLOYMENT.testAssets.demoNftNames,
  ];
  const compact = raw.replace(/[^0-9a-f]/g, "");
  const ellipsisParts = raw.split(/…|\.{2,}/).map((p) => p.replace(/[^0-9a-f]/g, ""));
  const head = (ellipsisParts[0] || compact).slice(0, 12);
  const tail = (ellipsisParts[ellipsisParts.length - 1] || compact).slice(-12);

  for (const name of names) {
    const assetHex = utf8Hex(name);
    const unit = `${policy}${assetHex}`;
    if (compact === unit) return name;
    // Truncated forms like b91c4c…914b4f4c (policy prefix + … + …||asset hex).
    const prefixHit = policy.startsWith(head) || head.length >= 6 && policy.startsWith(head.slice(0, 6));
    const suffixHit =
      unit.endsWith(tail) ||
      assetHex.endsWith(tail) ||
      tail.endsWith(assetHex);
    if (prefixHit && suffixHit) return name;
  }
  return null;
}

/**
 * Map Mesh-style "N of <unit> are missing" into a named balance message.
 * Example: Not enough KOL: this needs 5000 KOL and your wallet has 0.
 */
/** True when Mesh/CIP-30 reports inputs that are still settling after submit. */
export function isTxSettlingError(text: string): boolean {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned === ERR_TX_SETTLING) return true;
  const lower = cleaned.toLowerCase();
  if (lower.includes("still settling")) return true;
  if (/\bof\s+lovelace\s+are\s+missing\b/.test(lower)) return true;
  if (/\blovelace\s+are\s+missing\b/.test(lower)) return true;
  if (lower.includes("valuenotconserved") || lower.includes("value not conserved")) {
    return true;
  }
  // ADA coin-selection lag only — native-asset shortfalls map to named balance copy.
  if (
    lower.includes("coin selection") &&
    lower.includes("missing") &&
    lower.includes("lovelace")
  ) {
    return true;
  }
  return false;
}

export function formatInsufficientAssetBalance(text: string): string | null {
  const cleaned = text.replace(/\s+/g, " ").trim();
  // Lovelace shortfall is handled as settle/ADA balance elsewhere — never here.
  if (/\bof\s+lovelace\s+are\s+missing\b/i.test(cleaned)) return null;
  // "5000 of b91c4c…914b4f4c are missing" (ellipsis or full hex)
  const missing = cleaned.match(
    /(\d+)\s+of\s+([0-9a-fA-F.…\.]{8,})\s+are\s+missing/i,
  );
  if (!missing) return null;
  const qty = missing[1]!;
  const unitRaw = missing[2]!.replace(/[.…]/g, "");
  const name = knownAssetName(unitRaw);
  // Prefer explicit held amount when present; else assume shortfall == need → 0 held.
  const heldMatch = cleaned.match(
    /(?:has|have|balance|available|held)\s+(\d+)/i,
  );
  const held = heldMatch?.[1] ?? "0";
  if (!name) {
    // Never surface raw policy+asset hex to the user.
    return `Not enough collateral asset: this needs ${qty} units and your wallet has ${held}.`;
  }
  return `Not enough ${name}: this needs ${qty} ${name} and your wallet has ${held}.`;
}

/** True when the message indicates Settings pause_protocol blocked Borrow. */
export function isBorrowPausedError(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes("borrow is paused")) return true;
  if (lower.includes("pause_protocol")) return true;
  if (lower.includes("protocol is paused") || lower.includes("protocol paused")) {
    return true;
  }
  if (lower.includes("paused") && lower.includes("borrow")) return true;
  return false;
}

/**
 * Map Mesh / CIP-30 / browser wallet failures to short, actionable copy.
 */
export function formatWalletError(err: unknown): string {
  const text = rawMessage(err).replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();

  // Wallet reject / cancel (connect enable or tx sign)
  if (
    lower.includes("user denied") ||
    lower.includes("user declined") ||
    lower.includes("user rejected") ||
    lower.includes("user canceled") ||
    lower.includes("user cancelled") ||
    (lower.includes("rejected") &&
      (lower.includes("sign") || lower.includes("enable") || lower.includes("connect"))) ||
    (lower.includes("refused") &&
      (lower.includes("sign") || lower.includes("tx") || lower.includes("enable")))
  ) {
    return ERR_WALLET_REJECTED;
  }
  if (
    lower.includes("could not connect") ||
    (lower.includes("approve the request") && lower.includes("wallet"))
  ) {
    return text.length <= 220 ? text : `${text.slice(0, 217)}…`;
  }
  if (
    (lower.includes("canceled") || lower.includes("cancelled")) &&
    (lower.includes("user") || lower.includes("wallet") || lower.includes("sign"))
  ) {
    return ERR_WALLET_REJECTED;
  }

  // Provider / proxy rate limit
  if (
    lower.includes("429") ||
    lower.includes("too many requests") ||
    lower.includes("rate limit") ||
    lower.includes("rate-limit") ||
    lower.includes("ratelimited")
  ) {
    return ERR_PROVIDER_RATE_LIMITED;
  }

  // Exact mainnet→preprod guard (before generic "mainnet"/"network" matching)
  if (
    text === ERR_WALLET_ON_MAINNET_FOR_PREPROD ||
    (lower.includes("on mainnet") && lower.includes("preprod"))
  ) {
    return ERR_WALLET_ON_MAINNET_FOR_PREPROD;
  }

  // Wrong network
  if (
    (lower.includes("network") &&
      (lower.includes("mismatch") ||
        lower.includes("wrong") ||
        lower.includes("expected") ||
        lower.includes("incorrect"))) ||
    lower.includes("wrong network") ||
    lower.includes("network-id")
  ) {
    return ERR_WRONG_NETWORK;
  }

  // Borrow paused (before generic script failure)
  if (isBorrowPausedError(text)) {
    return ERR_BORROW_PAUSED;
  }

  // Post-submit settle race (borrowed ADA / inputs not visible yet)
  if (isTxSettlingError(text)) {
    return ERR_TX_SETTLING;
  }

  // Insufficient collateral (min) — before generic balance
  if (
    (lower.includes("collateral") &&
      (lower.includes("min") ||
        lower.includes("below") ||
        lower.includes("at least") ||
        lower.includes("minimum"))) ||
    lower.includes("min_collateral") ||
    lower.includes("mincollateral")
  ) {
    if (
      lower.includes("must be at least") ||
      lower.includes("below") ||
      lower.includes("minimum") ||
      lower.includes("min collateral") ||
      lower.includes("min_collateral")
    ) {
      // Keep precise ADA amounts when the UI already formatted them.
      if (/[₳0-9]/.test(text) && text.length <= 160) return text;
      return ERR_INSUFFICIENT_COLLATERAL;
    }
  }

  // Named native-asset shortfall (KOL / demo NFTs) before generic ADA balance
  const namedAsset = formatInsufficientAssetBalance(text);
  if (namedAsset) return namedAsset;

  // Insufficient wallet balance / fees
  if (
    lower.includes("insufficientfunds") ||
    lower.includes("insufficient funds") ||
    lower.includes("insufficient ada") ||
    lower.includes("not enough ada") ||
    lower.includes("not enough lovelace") ||
    (lower.includes("insufficient") &&
      (lower.includes("lovelace") ||
        lower.includes("ada") ||
        lower.includes("balance") ||
        lower.includes("fund"))) ||
    (lower.includes("not enough") &&
      (lower.includes("lovelace") || lower.includes("ada") || lower.includes("fund")))
  ) {
    return ERR_INSUFFICIENT_BALANCE;
  }

  if (
    lower.includes("account changed") ||
    lower.includes("wallet disconnected") ||
    lower.includes("no account")
  ) {
    return "Wallet disconnected or account changed. Reconnect and try again.";
  }

  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("deadline exceeded")
  ) {
    return "Wallet or network timed out. Check the connection and try again.";
  }

  // Spent only on a positive spent signal — never on bare 404 / "not found"
  // from a malformed outref lookup (e.g. txs/<hash>:<index>).
  if (
    lower.includes("loan_utxo_spent") ||
    lower.includes("already spent") ||
    lower.includes("no longer available") ||
    (lower.includes("utxo") &&
      (lower.includes("consumed") ||
        (lower.includes("spent") && !lower.includes("not found"))))
  ) {
    return "That loan UTxO is no longer available (already spent). Refresh the list.";
  }

  if (
    lower.includes("loan_utxo_lookup") ||
    (lower.includes("utxo") &&
      (lower.includes("not found") || lower.includes("missing")))
  ) {
    return "Could not verify that loan UTxO on-chain. Check the network connection and try again.";
  }

  if (
    lower.includes("script") &&
    (lower.includes("failed") ||
      lower.includes("phase2") ||
      lower.includes("validation"))
  ) {
    return "On-chain validation failed. Check interest, deadline, collateral, and whether Borrow is paused.";
  }

  const first = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  if (first.length > 220) return `${first.slice(0, 217)}…`;
  return first || "Something went wrong. Try again.";
}
