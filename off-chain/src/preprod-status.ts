import type { UTxO } from "@meshsdk/core";

import {
  assetUnit,
  decodeLoanDatum,
  lovelaceOf,
  type ActiveDatum,
  type LoanDatum,
  type OfferDatum,
} from "./contract.js";
import { decodeSettings, type SettingsState } from "./settings.js";

/** On-chain loan UI states for status output (no repaid/cancelled — UTxO gone). */
export type LoanUiState = "open" | "active" | "claimable";

export type LoanStatusRow = {
  ref: string;
  lovelace: string;
  state: LoanUiState;
  kind: "Offer" | "Active";
  principal: string;
  rateBps: string;
  lender: string;
  borrower?: string;
  durationMs?: string;
  minFill?: string;
  priceNum?: string;
  priceDen?: string;
  collateralAsset?: string;
  startTime?: string;
  deadline?: string;
  collateralQty?: string;
};

/** Classify a decoded loan datum relative to chain tip (POSIX ms). */
export function loanUiState(datum: LoanDatum, tipMs: number): LoanUiState {
  if (datum.kind === "Offer") return "open";
  if (tipMs > datum.deadline) return "claimable";
  return "active";
}

function shorten(hex: string, left = 8, right = 6): string {
  if (hex.length <= left + right + 1) return hex;
  return `${hex.slice(0, left)}…${hex.slice(-right)}`;
}

function summarizeOffer(
  ref: string,
  lovelace: string,
  datum: OfferDatum,
): LoanStatusRow {
  return {
    ref,
    lovelace,
    state: "open",
    kind: "Offer",
    principal: datum.principalTotal.toString(),
    rateBps: datum.rateBps.toString(),
    lender: shorten(datum.lender),
    durationMs: datum.durationMs.toString(),
    minFill: datum.minFill.toString(),
    priceNum: datum.priceNum.toString(),
    priceDen: datum.priceDen.toString(),
    collateralAsset: assetUnit(datum.collateral),
  };
}

function summarizeActive(
  ref: string,
  lovelace: string,
  datum: ActiveDatum,
  tipMs: number,
): LoanStatusRow {
  return {
    ref,
    lovelace,
    state: loanUiState(datum, tipMs),
    kind: "Active",
    principal: datum.principal.toString(),
    rateBps: datum.rateBps.toString(),
    lender: shorten(datum.lender),
    borrower: shorten(datum.borrower),
    startTime: new Date(datum.startTime).toISOString(),
    deadline: new Date(datum.deadline).toISOString(),
    collateralAsset: assetUnit(datum.collateral),
    collateralQty: datum.collateralQty.toString(),
  };
}

/** Decode + summarize one loan script UTxO for `just preprod-status`. */
export function decodeLoanStatusRow(utxo: UTxO, tipMs: number): LoanStatusRow {
  const datum = decodeLoanDatum(utxo);
  const ref = `${utxo.input.txHash}#${utxo.input.outputIndex}`;
  const lovelace = lovelaceOf(utxo).toString();
  if (datum.kind === "Offer") return summarizeOffer(ref, lovelace, datum);
  return summarizeActive(ref, lovelace, datum, tipMs);
}

/** Decode Settings pause flag from an inline-datum CBOR hex. */
export function decodePauseFlag(datumCbor: string): SettingsState {
  return decodeSettings(datumCbor).state;
}

/** Prefer a Settings UTxO that carries an inline datum (NFT + pause state). */
export function pickSettingsUtxo(utxos: UTxO[]): UTxO | undefined {
  return utxos.find((u) => Boolean(u.output.plutusData));
}
