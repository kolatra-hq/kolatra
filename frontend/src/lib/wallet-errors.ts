/**
 * Map Mesh / CIP-30 / browser wallet failures to short, actionable copy.
 * Falls back to the original message when nothing matches.
 */
export function formatWalletError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : String(err ?? "Unknown error");
  const text = raw.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();

  if (
    lower.includes("user denied") ||
    lower.includes("user declined") ||
    lower.includes("user rejected") ||
    lower.includes("refused") ||
    lower.includes("canceled") ||
    lower.includes("cancelled")
  ) {
    return "Transaction cancelled in the wallet.";
  }

  if (
    lower.includes("insufficient") ||
    lower.includes("not enough") ||
    lower.includes("insufficientfunds") ||
    lower.includes("insufficient ada") ||
    lower.includes("lovelace")
  ) {
    return "Insufficient ADA (or collateral) in the wallet for this transaction.";
  }

  if (
    lower.includes("network") &&
    (lower.includes("mismatch") ||
      lower.includes("wrong") ||
      lower.includes("expected"))
  ) {
    return "Wallet is on the wrong network. Switch to the network shown in the app header.";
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

  if (
    lower.includes("utxo") &&
    (lower.includes("not found") ||
      lower.includes("missing") ||
      lower.includes("spent") ||
      lower.includes("consumed"))
  ) {
    return "That loan UTxO is no longer available (already spent). Refresh the list.";
  }

  if (
    lower.includes("script") &&
    (lower.includes("failed") ||
      lower.includes("phase2") ||
      lower.includes("validation"))
  ) {
    return "On-chain validation failed. Check interest, deadline, collateral, and pause state.";
  }

  if (lower.includes("collateral") && lower.includes("min")) {
    return text;
  }

  // Prefer a short first sentence over a Mesh stack dump.
  const first = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  if (first.length > 220) return `${first.slice(0, 217)}…`;
  return first || "Something went wrong. Try again.";
}
