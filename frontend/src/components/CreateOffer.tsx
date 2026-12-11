import { useState, type FormEvent } from "react";

import { useApp } from "../hooks/useAppContext";
import { LoanStateBadge } from "./LoanStateBadge";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import { cardanoscanTxUrl } from "../lib/explorer";
import { formatAda, formatApr, formatDuration, parseAda } from "../lib/format";
import { formatWalletError } from "../lib/wallet-errors";

type Props = {
  onCreated?: () => void;
};

type PendingOffer = {
  principal: bigint;
  rateBps: bigint;
  durationMs: bigint;
  minCollateral: bigint;
};

export function CreateOffer({ onCreated }: Props) {
  const { config, contract, wallet, canTransact } = useApp();
  const network = config?.network ?? "preprod";
  const [principalAda, setPrincipalAda] = useState("5");
  const [aprPercent, setAprPercent] = useState("10");
  const [durationHours, setDurationHours] = useState("24");
  const [minCollateralAda, setMinCollateralAda] = useState("8");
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
      const principal = parseAda(principalAda);
      const minCollateral = parseAda(minCollateralAda);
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
      setPending({ principal, rateBps, durationMs, minCollateral });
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
      onCreated?.();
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
          <p>Lock principal at the loan script. Borrowers can accept into an Active loan.</p>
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
          Min collateral (ADA)
          <input
            className="input"
            value={minCollateralAda}
            onChange={(e) => setMinCollateralAda(e.target.value)}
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
            Lock <strong>{formatAda(pending.principal)}</strong> at{" "}
            <span className="k-rate">{formatApr(pending.rateBps)}</span> for{" "}
            <span className="k-term">{formatDuration(pending.durationMs)}</span>
            . Min collateral{" "}
            <span className="k-collateral">{formatAda(pending.minCollateral)}</span>
            . Deadline starts when a borrower accepts.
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
