import { describe, expect, it } from "vitest";

import {
  INITIAL_OPTIMISTIC_STATE,
  applyOptimisticOffers,
  isLoanPending,
  offerKeyOf,
  optimisticReducer,
} from "./optimistic-ui";

describe("optimisticReducer", () => {
  it("on borrow submitted: removes offer key and tracks pending tx", () => {
    const offerKey = offerKeyOf("aa".repeat(32), 0);
    const next = optimisticReducer(INITIAL_OPTIMISTIC_STATE, {
      type: "submitted",
      txHash: "bb".repeat(32),
      kind: "borrow",
      offerKey,
      now: 1_000,
    });
    expect(next.removedOfferKeys).toEqual([offerKey]);
    expect(next.pending).toEqual([
      {
        txHash: "bb".repeat(32),
        kind: "borrow",
        startedAt: 1_000,
        offerKey,
        loanKey: undefined,
      },
    ]);
    expect(
      applyOptimisticOffers(
        [
          { txHash: "aa".repeat(32), outputIndex: 0, principal: 1n },
          { txHash: "cc".repeat(32), outputIndex: 1, principal: 2n },
        ],
        next,
      ),
    ).toEqual([{ txHash: "cc".repeat(32), outputIndex: 1, principal: 2n }]);
  });

  it("on cancel submitted: removes offer + marks My loans pending", () => {
    const offerKey = offerKeyOf("dd".repeat(32), 2);
    const loanKey = "cancel-dd-2";
    const next = optimisticReducer(INITIAL_OPTIMISTIC_STATE, {
      type: "submitted",
      txHash: "ee".repeat(32),
      kind: "cancel",
      offerKey,
      loanKey,
      now: 2_000,
    });
    expect(next.removedOfferKeys).toContain(offerKey);
    expect(isLoanPending(next, loanKey)).toBe(true);
  });

  it("confirmed clears pending loan mark but keeps removed offer until reload", () => {
    const offerKey = offerKeyOf("aa".repeat(32), 0);
    const loanKey = "repay-1";
    const submitted = optimisticReducer(INITIAL_OPTIMISTIC_STATE, {
      type: "submitted",
      txHash: "ff".repeat(32),
      kind: "repay",
      offerKey,
      loanKey,
      now: 3_000,
    });
    const confirmed = optimisticReducer(submitted, {
      type: "confirmed",
      txHash: "ff".repeat(32),
    });
    expect(confirmed.pending).toEqual([]);
    expect(isLoanPending(confirmed, loanKey)).toBe(false);
    expect(confirmed.removedOfferKeys).toEqual([offerKey]);
  });

  it("timeout clears pending and restores removed offer keys", () => {
    const offerKey = offerKeyOf("aa".repeat(32), 0);
    const loanKey = "claim-1";
    const submitted = optimisticReducer(INITIAL_OPTIMISTIC_STATE, {
      type: "submitted",
      txHash: "11".repeat(32),
      kind: "borrow",
      offerKey,
      loanKey,
      now: 4_000,
    });
    const timedOut = optimisticReducer(submitted, {
      type: "timeout",
      txHash: "11".repeat(32),
    });
    expect(timedOut.pending).toEqual([]);
    expect(isLoanPending(timedOut, loanKey)).toBe(false);
    expect(timedOut.removedOfferKeys).toEqual([]);
  });

  it("clear_all resets state", () => {
    const dirty = optimisticReducer(INITIAL_OPTIMISTIC_STATE, {
      type: "submitted",
      txHash: "22".repeat(32),
      kind: "offer",
      now: 5_000,
    });
    expect(optimisticReducer(dirty, { type: "clear_all" })).toEqual(
      INITIAL_OPTIMISTIC_STATE,
    );
  });
});
