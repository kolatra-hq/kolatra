import type { UTxO } from "@meshsdk/core";
import {
  decodeLoanDatum,
  interest,
  LOAN_VALIDITY_FROM_SKEW_MS,
  LoanContract,
  lovelaceOf,
  MAX_VALIDITY_WIDTH_MS,
  paymentKeyHash,
  type ActiveDatum,
  type LoanDatum,
  type OfferDatum,
} from "kolatra-off-chain";

export type LoanUtxo<T extends LoanDatum = LoanDatum> = {
  utxo: UTxO;
  datum: T;
  lovelace: bigint;
};

export async function fetchLoanUtxos(
  contract: LoanContract,
  provider: { fetchAddressUTxOs: (address: string) => Promise<UTxO[]> },
): Promise<LoanUtxo[]> {
  const { address } = contract.getScripts();
  const utxos = await provider.fetchAddressUTxOs(address);
  const out: LoanUtxo[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const datum = decodeLoanDatum(utxo);
      out.push({ utxo, datum, lovelace: lovelaceOf(utxo) });
    } catch {
      // Ignore non-loan datums at the script address.
    }
  }
  return out;
}

export function filterOffers(loans: LoanUtxo[]): LoanUtxo<OfferDatum>[] {
  return loans.filter((l): l is LoanUtxo<OfferDatum> => l.datum.kind === "Offer");
}

export function filterActives(loans: LoanUtxo[]): LoanUtxo<ActiveDatum>[] {
  return loans.filter(
    (l): l is LoanUtxo<ActiveDatum> => l.datum.kind === "Active",
  );
}

export function ownedOffers(
  offers: LoanUtxo<OfferDatum>[],
  keyHash: string,
): LoanUtxo<OfferDatum>[] {
  return offers.filter((o) => o.datum.lender === keyHash);
}

export function borrowerLoans(
  actives: LoanUtxo<ActiveDatum>[],
  keyHash: string,
): LoanUtxo<ActiveDatum>[] {
  return actives.filter((a) => a.datum.borrower === keyHash);
}

export function lenderLoans(
  actives: LoanUtxo<ActiveDatum>[],
  keyHash: string,
): LoanUtxo<ActiveDatum>[] {
  return actives.filter((a) => a.datum.lender === keyHash);
}

/**
 * Live repayment quote accruing interest to a prospective Finite upper bound
 * (mirrors `LoanContract.repay` / on-chain Repay).
 */
export function estimateOwed(
  active: ActiveDatum,
  tipMs: number,
  widthMs = Math.min(60_000, MAX_VALIDITY_WIDTH_MS),
): { from: number; until: number; interest: bigint; total: bigint } {
  const from = tipMs - LOAN_VALIDITY_FROM_SKEW_MS;
  const until = from + widthMs;
  const accrued = interest(
    active.principal,
    active.rateBps,
    BigInt(Math.max(0, until - active.startTime)),
  );
  return {
    from,
    until,
    interest: accrued,
    total: active.principal + accrued,
  };
}

/** Full-term interest if the loan runs from startTime to deadline. */
export function interestAtDeadline(active: ActiveDatum): bigint {
  return interest(
    active.principal,
    active.rateBps,
    BigInt(Math.max(0, active.deadline - active.startTime)),
  );
}

export async function keyHashOfAddress(address: string): Promise<string> {
  return paymentKeyHash(address);
}
