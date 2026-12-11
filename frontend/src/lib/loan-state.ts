import type { ActiveDatum, LoanDatum, OfferDatum } from "kolatra-off-chain";

/** UI loan lifecycle labels (brand tokens `--k-state-*`). */
export type LoanState =
  | "open"
  | "active"
  | "repaid"
  | "overdue"
  | "claimable"
  | "cancelled";

export const LOAN_STATE_LABEL: Record<LoanState, string> = {
  open: "Open",
  active: "Active",
  repaid: "Repaid",
  overdue: "Overdue",
  claimable: "Claimable",
  cancelled: "Cancelled",
};

/** Brand class for a loan state badge (`kolatra-theme.css`). */
export function loanStateClass(state: LoanState): string {
  return `k-state k-state--${state}`;
}

/**
 * Classify an on-chain loan UTxO.
 * - Offer → `open`
 * - Active before deadline → `active`
 * - Active after deadline → `claimable` (lender) or `overdue` (borrower / default)
 *
 * `repaid` / `cancelled` are terminal UI states after a successful spend
 * (UTxO leaves the script address).
 */
export function classifyLoanState(
  datum: LoanDatum,
  tipMs: number,
  role: "lender" | "borrower" | "viewer" = "viewer",
): Exclude<LoanState, "repaid" | "cancelled"> {
  if (datum.kind === "Offer") return "open";
  if (tipMs > datum.deadline) {
    return role === "borrower" ? "overdue" : "claimable";
  }
  return "active";
}

export function isOffer(datum: LoanDatum): datum is OfferDatum {
  return datum.kind === "Offer";
}

export function isActive(datum: LoanDatum): datum is ActiveDatum {
  return datum.kind === "Active";
}

export function isPastDeadline(active: ActiveDatum, tipMs: number): boolean {
  return tipMs > active.deadline;
}
