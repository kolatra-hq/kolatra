/**
 * Resolve a loan UTxO for spend (repay / claim / cancel / borrow).
 *
 * Blockfrost has no `GET /txs/{hash}:{index}` route. Callers must use
 * `GET /txs/{hash}/utxos` (pick output_index) or the script-address unspent set.
 * Absence from the live address UTxO set is a positive spent signal; HTTP 404 /
 * malformed outref lookups are lookup failures — never "already spent".
 */

import type { UTxO } from "@meshsdk/core";

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;
/** Malformed outref as a Blockfrost-style path: txs/<hash>:<index> */
const MALFORMED_TXS_OUTREF_RE =
  /^\/?txs\/([0-9a-fA-F]{64}):(\d+)(?:\/.*)?$/i;
/** Hash that already embeds `:index` (bad fetchUTxOs argument). */
const HASH_WITH_INDEX_RE = /^([0-9a-fA-F]{64}):(\d+)$/i;

export const ERR_LOAN_UTXO_SPENT =
  "That loan UTxO is no longer available (already spent). Refresh the list.";

export const ERR_LOAN_UTXO_LOOKUP =
  "Could not verify that loan UTxO on-chain. Check the network connection and try again.";

export class LoanUtxoSpentError extends Error {
  readonly code = "LOAN_UTXO_SPENT" as const;
  constructor(message = ERR_LOAN_UTXO_SPENT) {
    super(message);
    this.name = "LoanUtxoSpentError";
  }
}

export class LoanUtxoLookupError extends Error {
  readonly code = "LOAN_UTXO_LOOKUP_FAILED" as const;
  constructor(message = ERR_LOAN_UTXO_LOOKUP, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "LoanUtxoLookupError";
  }
}

export type TxOutRef = { txHash: string; outputIndex: number };

/** Parse `txs/<hash>:<index>` (invalid Blockfrost path) into a proper out ref. */
export function parseMalformedTxsOutRefPath(path: string): TxOutRef | null {
  const cleaned = path.replace(/^\/+/, "").trim();
  const m = MALFORMED_TXS_OUTREF_RE.exec(cleaned);
  if (!m) return null;
  return { txHash: m[1]!.toLowerCase(), outputIndex: Number(m[2]) };
}

/**
 * Rewrite a malformed `txs/<hash>:<index>` GET into `txs/<hash>/utxos`.
 * Returns null when the path does not need rewriting.
 */
export function rewriteMalformedTxsOutRefGet(path: string): string | null {
  const parsed = parseMalformedTxsOutRefPath(path);
  if (!parsed) return null;
  return `txs/${parsed.txHash}/utxos`;
}

/**
 * If `hash` is `txid:index`, split it. Otherwise return hash + optional index.
 * Used so fetchUTxOs never requests `txs/<hash>:<index>/utxos`.
 */
export function normalizeFetchUtxosArgs(
  hash: string,
  index?: number,
): { hash: string; index?: number } {
  const trimmed = hash.trim();
  const embedded = HASH_WITH_INDEX_RE.exec(trimmed);
  if (embedded) {
    return {
      hash: embedded[1]!.toLowerCase(),
      index: index ?? Number(embedded[2]),
    };
  }
  return { hash: trimmed, index };
}

export function isTxHash(value: string): boolean {
  return TX_HASH_RE.test(value.trim());
}

export type ResolveLoanUtxoProvider = {
  fetchAddressUTxOs: (address: string) => Promise<UTxO[]>;
  get?: (path: string) => Promise<unknown>;
};

export type ResolveLoanUtxoInput = TxOutRef & {
  /** Loan script address — live unspent set (authoritative). */
  loanAddress: string;
};

type BlockfrostTxOutput = {
  output_index: number;
  consumed_by_tx?: string | null;
};

type BlockfrostTxUtxos = {
  outputs?: BlockfrostTxOutput[];
};

/**
 * Resolve a live (unspent) loan UTxO at the script address.
 * Throws {@link LoanUtxoSpentError} only when the outref is absent from the
 * address UTxO set and/or Blockfrost reports `consumed_by_tx`.
 * Throws {@link LoanUtxoLookupError} on network / malformed / inconclusive reads.
 */
export async function resolveLiveLoanUtxo(
  provider: ResolveLoanUtxoProvider,
  ref: ResolveLoanUtxoInput,
): Promise<UTxO> {
  const txHash = ref.txHash.trim().toLowerCase();
  const outputIndex = ref.outputIndex;
  if (!isTxHash(txHash) || !Number.isInteger(outputIndex) || outputIndex < 0) {
    throw new LoanUtxoLookupError(
      `Invalid loan out ref ${ref.txHash}:${ref.outputIndex}`,
    );
  }

  let addressUtxos: UTxO[];
  try {
    addressUtxos = await provider.fetchAddressUTxOs(ref.loanAddress);
  } catch (err) {
    throw new LoanUtxoLookupError(ERR_LOAN_UTXO_LOOKUP, { cause: err });
  }

  const live = addressUtxos.find(
    (u) =>
      u.input.txHash.toLowerCase() === txHash &&
      u.input.outputIndex === outputIndex,
  );
  if (live) return live;

  // Not in the unspent set — confirm with txs/{hash}/utxos when possible.
  if (provider.get) {
    try {
      const body = (await provider.get(
        `txs/${txHash}/utxos`,
      )) as BlockfrostTxUtxos;
      const out = body.outputs?.find((o) => o.output_index === outputIndex);
      if (out && out.consumed_by_tx) {
        throw new LoanUtxoSpentError();
      }
      if (out && !out.consumed_by_tx) {
        // Address miss but BF says unconsumed — indexer lag, not a spent claim.
        throw new LoanUtxoLookupError(
          "Loan UTxO not yet visible in the address set. Wait a moment and refresh.",
        );
      }
      // Tx known but this output index missing → bad ref / already consolidated.
      throw new LoanUtxoSpentError();
    } catch (err) {
      if (err instanceof LoanUtxoSpentError) throw err;
      if (err instanceof LoanUtxoLookupError) throw err;
      // 404 / network on txs/.../utxos must not be reported as spent.
      throw new LoanUtxoLookupError(ERR_LOAN_UTXO_LOOKUP, { cause: err });
    }
  }

  // No get() — absence from address UTxOs is still a positive spent signal.
  throw new LoanUtxoSpentError();
}
