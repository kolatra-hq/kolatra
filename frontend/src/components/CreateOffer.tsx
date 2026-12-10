import { useState, type FormEvent } from "react";

import { useApp } from "../hooks/useAppContext";
import { parseAda } from "../lib/format";

type Props = {
  onCreated?: () => void;
};

export function CreateOffer({ onCreated }: Props) {
  const { contract, wallet, canTransact } = useApp();
  const [principalAda, setPrincipalAda] = useState("5");
  const [aprPercent, setAprPercent] = useState("10");
  const [durationHours, setDurationHours] = useState("24");
  const [minCollateralAda, setMinCollateralAda] = useState("8");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!contract || !wallet || !canTransact) {
      setError("Connect a wallet on the configured network to create an offer.");
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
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

      const built = await contract.offer(wallet, {
        principal,
        rateBps,
        durationMs,
        minCollateral,
      });
      await built.sign();
      await built.submit();
      setOk(`Offer submitted: ${built.txHash}`);
      onCreated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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

      <form className="form-grid" onSubmit={(e) => void onSubmit(e)}>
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
            disabled={!canTransact || busy}
          >
            {busy ? "Building…" : "Lock offer"}
          </button>
        </div>
      </form>

      {error ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}
      {ok ? (
        <p className="banner ok" role="status">
          {ok}
        </p>
      ) : null}
    </section>
  );
}
