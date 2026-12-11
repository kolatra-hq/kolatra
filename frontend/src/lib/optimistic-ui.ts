/**
 * Optimistic UI after a wallet submit: hide spent offers / mark My loans
 * pending until the tx is seen on-chain (or the poll times out).
 */

export type PendingTxKind =
  | "borrow"
  | "offer"
  | "repay"
  | "claim"
  | "cancel"
  | "mint";

export type PendingTx = {
  txHash: string;
  kind: PendingTxKind;
  startedAt: number;
  /** Market offer key `${txHash}#${outputIndex}` removed after borrow/cancel. */
  offerKey?: string;
  /** My loans row id marked pending after repay/claim/cancel. */
  loanKey?: string;
};

export type OptimisticState = {
  removedOfferKeys: string[];
  pendingLoanKeys: string[];
  pending: PendingTx[];
};

export const INITIAL_OPTIMISTIC_STATE: OptimisticState = {
  removedOfferKeys: [],
  pendingLoanKeys: [],
  pending: [],
};

export type OptimisticAction =
  | {
      type: "submitted";
      txHash: string;
      kind: PendingTxKind;
      offerKey?: string;
      loanKey?: string;
      now?: number;
    }
  | { type: "confirmed"; txHash: string }
  | { type: "timeout"; txHash: string }
  | { type: "clear_all" };

function uniqPush(list: string[], value: string | undefined): string[] {
  if (!value) return list;
  if (list.includes(value)) return list;
  return [...list, value];
}

function without(list: string[], value: string | undefined): string[] {
  if (!value) return list;
  return list.filter((x) => x !== value);
}

/** Pure reducer — unit-tested; used by App after every successful submit. */
export function optimisticReducer(
  state: OptimisticState,
  action: OptimisticAction,
): OptimisticState {
  switch (action.type) {
    case "submitted": {
      const startedAt = action.now ?? Date.now();
      const nextPending = state.pending.filter(
        (p) => p.txHash !== action.txHash,
      );
      nextPending.push({
        txHash: action.txHash,
        kind: action.kind,
        startedAt,
        offerKey: action.offerKey,
        loanKey: action.loanKey,
      });
      return {
        removedOfferKeys: uniqPush(state.removedOfferKeys, action.offerKey),
        pendingLoanKeys: uniqPush(state.pendingLoanKeys, action.loanKey),
        pending: nextPending,
      };
    }
    case "confirmed": {
      const hit = state.pending.find((p) => p.txHash === action.txHash);
      if (!hit) return state;
      // Keep removedOfferKeys — chain should omit the offer after confirm.
      return {
        removedOfferKeys: state.removedOfferKeys,
        pendingLoanKeys: without(state.pendingLoanKeys, hit.loanKey),
        pending: state.pending.filter((p) => p.txHash !== action.txHash),
      };
    }
    case "timeout": {
      const hit = state.pending.find((p) => p.txHash === action.txHash);
      if (!hit) return state;
      // Restore optimistic removals so a fresh reload can show chain truth.
      return {
        removedOfferKeys: without(state.removedOfferKeys, hit.offerKey),
        pendingLoanKeys: without(state.pendingLoanKeys, hit.loanKey),
        pending: state.pending.filter((p) => p.txHash !== action.txHash),
      };
    }
    case "clear_all":
      return INITIAL_OPTIMISTIC_STATE;
    default:
      return state;
  }
}

/** Filter market rows through optimistic removals. */
export function applyOptimisticOffers<T extends { txHash: string; outputIndex: number }>(
  offers: T[],
  state: OptimisticState,
): T[] {
  if (state.removedOfferKeys.length === 0) return offers;
  const removed = new Set(state.removedOfferKeys);
  return offers.filter(
    (o) => !removed.has(`${o.txHash}#${o.outputIndex}`),
  );
}

export function offerKeyOf(txHash: string, outputIndex: number): string {
  return `${txHash}#${outputIndex}`;
}

export function isLoanPending(
  state: OptimisticState,
  loanKey: string,
): boolean {
  return state.pendingLoanKeys.includes(loanKey);
}
