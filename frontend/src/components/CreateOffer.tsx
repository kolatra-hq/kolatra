import { stringToHex } from "@meshsdk/core";
import { useState, type FormEvent } from "react";
import type { OfferTerms } from "kolatra-off-chain";

import { useApp } from "../hooks/useAppContext";
import { LoanStateBadge } from "./LoanStateBadge";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import { cardanoscanTxUrl } from "../lib/explorer";
import { formatAda, formatApr, formatDuration, parseAda } from "../lib/format";
import { formatWalletError } from "../lib/wallet-errors";

type PendingOffer = OfferTerms;

export function CreateOffer() {
  const { config, contract, wallet, canTransact, afterSubmit } = useApp();
  const network = config?.network ?? "preprod";
  const [principalAda, setPrincipalAda] = useState("5");
  const [aprPercent, setAprPercent] = useState("10");
  const [durationHours, setDurationHours] = useState("24");
  const [minFillAda, setMinFillAda] = useState("5");
  const [policyId, setPolicyId] = useState("");
  const [assetName, setAssetName] = useState("KOL");
  const [unitsPerAda, setUnitsPerAda] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okTx, setOkTx] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingOffer | null>(null);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!contract || !wallet || !canTransact) {
      setError("Connect a wallet on the configured network to create an offer.");
      return;
    }
    setError(null);
    setOkTx(null);
    try {
      const principalTotal = parseAda(principalAda);
      const minFill = parseAda(minFillAda);
      const apr = Number(aprPercent);
      if (!Number.isFinite(apr) || apr < 0) {
        throw new Error("APR must be a non-negative number");
      }
      const rateBps = BigInt(Math.round(apr * 100));
      const hours = Number(durationHours);
      if (!Number.isFinite(hours) || hours <= 0) {
        throw new Error("Duration must be a positive number of hours");
      }
      const durationMs = BigInt(Math.round(hours * 3_600_000));
      const pid = policyId.trim().toLowerCase();
      if (!/^[0-9a-f]{56}$/.test(pid)) {
        throw new Error("Collateral policy ID must be 56 hex characters");
      }
      const name = assetName.trim();
      if (!name) throw new Error("Asset name is required");
      const units = Number(unitsPerAda);
      if (!Number.isFinite(units) || units <= 0) {
        throw new Error("Units per ADA must be a positive number");
      }
      const priceNum = BigInt(Math.round(units));
      const priceDen = 1_000_000n;
      setPending({
        principalTotal,
        rateBps,
        durationMs,
        collateral: { policyId: pid, assetName: stringToHex(name) },
        priceNum,
        priceDen,
        minFill,
      });
    } catch (err) {
      setError(formatWalletError(err));
    }
  };

  const submitOffer = async () => {
    if (!pending || !contract || !wallet || !canTransact) return;
    setBusy(true);
    setError(null);
    try {
      const built = await contract.offer(wallet, pending);
      await built.sign();
      await built.submit();
      setOkTx(built.txHash);
      setPending(null);
      trackEvent(ANALYTICS_EVENTS.offer_created);
      void afterSubmit({ txHash: built.txHash, kind: "offer" });
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" data-testid="create-offer">
      <header className="panel-head">
        <div>
          <h2>Create offer</h2>
          <p>
            Lock principal at the loan script. Collateral is a native asset
            (never ADA). ~1.46 ₳ min-UTxO travels with the token and is not
            collateral.
          </p>
        </div>
      </header>

      <form className="form-grid" onSubmit={onSubmit}>
        <label>
          Principal (ADA)
          <input
            className="input"
            value={principalAda}
            onChange={(e) => setPrincipalAda(e.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <label>
          APR (%)
          <input
            className="input"
            value={aprPercent}
            onChange={(e) => setAprPercent(e.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <label>
          Duration (hours)
          <input
            className="input"
            value={durationHours}
            onChange={(e) => setDurationHours(e.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <label>
          Min fill (ADA)
          <input
            className="input"
            value={minFillAda}
            onChange={(e) => setMinFillAda(e.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <label>
          Collateral policy ID
          <input
            className="input"
            value={policyId}
            onChange={(e) => setPolicyId(e.target.value)}
            placeholder="56 hex chars"
            required
          />
        </label>
        <label>
          Asset name
          <input
            className="input"
            value={assetName}
            onChange={(e) => setAssetName(e.target.value)}
            required
          />
        </label>
        <label>
          Collateral units per ADA
          <input
            className="input"
            value={unitsPerAda}
            onChange={(e) => setUnitsPerAda(e.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <div className="form-actions">
          <button
            type="submit"
            className="btn primary"
            disabled={!canTransact || busy || pending !== null}
          >
            Review offer
          </button>
        </div>
      </form>

      {pending ? (
        <div
          className="confirm-panel"
          data-testid="offer-confirm"
          role="region"
          aria-label="Confirm offer"
        >
          <h3>Review before signing</h3>
          <p>
            Lock <strong>{formatAda(pending.principalTotal)}</strong> at{" "}
            <span className="k-rate">{formatApr(pending.rateBps)}</span> for{" "}
            <span className="k-term">{formatDuration(pending.durationMs)}</span>
            . Min fill{" "}
            <span className="k-collateral">{formatAda(pending.minFill)}</span>.
            Collateral asset {pending.collateral.policyId.slice(0, 8)}… /{" "}
            {assetName} at {pending.priceNum.toString()} units per ADA.
          </p>
          <div className="form-actions actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void submitOffer()}
            >
              {busy ? "Submitting…" : "Sign in wallet"}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              Back
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}
      {okTx ? (
        <p className="banner ok" role="status" data-testid="offer-result">
          <LoanStateBadge state="open" /> Offer submitted:{" "}
          <a
            href={cardanoscanTxUrl(okTx, network)}
            target="_blank"
            rel="noreferrer"
          >
            View on Cardanoscan
          </a>
        </p>
      ) : null}
    </section>
  );
}
