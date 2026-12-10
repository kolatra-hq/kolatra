import { useCallback, useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import {
  borrowerLoans,
  estimateOwed,
  fetchLoanUtxos,
  filterActives,
  filterOffers,
  lenderLoans,
  ownedOffers,
  type LoanUtxo,
} from "../lib/loans";
import type { ActiveDatum, OfferDatum } from "kolatra-off-chain";
import {
  formatAda,
  formatApr,
  formatDeadline,
  formatDuration,
} from "../lib/format";

type Props = {
  refreshKey?: number;
};

async function chainTipMs(
  provider: { get: (path: string) => Promise<{ time: number | string }> },
): Promise<number> {
  const block = await provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

export function MyLoans({ refreshKey = 0 }: Props) {
  const { contract, provider, wallet, keyHash, canTransact } = useApp();
  const [myOffers, setMyOffers] = useState<LoanUtxo<OfferDatum>[]>([]);
  const [asBorrower, setAsBorrower] = useState<LoanUtxo<ActiveDatum>[]>([]);
  const [asLender, setAsLender] = useState<LoanUtxo<ActiveDatum>[]>([]);
  const [tipMs, setTipMs] = useState<number>(Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!contract || !provider || !keyHash) {
      setMyOffers([]);
      setAsBorrower([]);
      setAsLender([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [loans, tip] = await Promise.all([
        fetchLoanUtxos(contract, provider),
        chainTipMs(provider),
      ]);
      setTipMs(tip);
      const offers = filterOffers(loans);
      const actives = filterActives(loans);
      setMyOffers(ownedOffers(offers, keyHash));
      setAsBorrower(borrowerLoans(actives, keyHash));
      setAsLender(lenderLoans(actives, keyHash));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [contract, provider, keyHash]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  useEffect(() => {
    if (!provider) return;
    const id = window.setInterval(() => {
      void chainTipMs(provider).then(setTipMs).catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [provider]);

  const run = async (id: string, action: () => Promise<void>) => {
    setBusy(id);
    setError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  if (!keyHash) {
    return (
      <section className="panel" data-testid="my-loans">
        <header className="panel-head">
          <div>
            <h2>My loans</h2>
            <p>Connect a wallet to see offers you created and loans you participate in.</p>
          </div>
        </header>
      </section>
    );
  }

  return (
    <section className="panel" data-testid="my-loans">
      <header className="panel-head">
        <div>
          <h2>My loans</h2>
          <p>Repay as borrower; claim or cancel as lender.</p>
        </div>
        <button type="button" className="btn ghost" onClick={() => void reload()} disabled={loading}>
          Refresh
        </button>
      </header>

      {error ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="stack">
        <div>
          <h3>As borrower</h3>
          {asBorrower.length === 0 ? (
            <p className="muted">No active loans as borrower.</p>
          ) : (
            <ul className="loan-list">
              {asBorrower.map((item) => {
                const id = `repay-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                const quote = estimateOwed(item.datum, tipMs);
                return (
                  <li key={id} className="loan-row" data-testid="borrower-loan">
                    <div>
                      <strong>{formatAda(item.datum.principal)}</strong> @{" "}
                      {formatApr(item.datum.rateBps)}
                      <div className="muted">
                        Owed now ≈ {formatAda(quote.total)} (incl.{" "}
                        {formatAda(quote.interest)} interest to validity upper bound)
                      </div>
                      <div className="muted">
                        Deadline {formatDeadline(item.datum.deadline)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={!canTransact || busy === id}
                      onClick={() =>
                        void run(id, async () => {
                          if (!contract || !wallet || !canTransact) return;
                          const built = await contract.repay(wallet, item.utxo);
                          await built.sign();
                          await built.submit();
                        })
                      }
                    >
                      {busy === id ? "Submitting…" : "Repay"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <h3>As lender — active</h3>
          {asLender.length === 0 ? (
            <p className="muted">No active loans as lender.</p>
          ) : (
            <ul className="loan-list">
              {asLender.map((item) => {
                const id = `claim-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                const claimable = tipMs > item.datum.deadline;
                return (
                  <li key={id} className="loan-row" data-testid="lender-active">
                    <div>
                      <strong>{formatAda(item.datum.collateral)}</strong> collateral
                      <div className="muted">
                        Principal {formatAda(item.datum.principal)} · deadline{" "}
                        {formatDeadline(item.datum.deadline)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={!canTransact || !claimable || busy === id}
                      title={
                        claimable
                          ? "Claim collateral after deadline"
                          : "Available after deadline"
                      }
                      onClick={() =>
                        void run(id, async () => {
                          if (!contract || !wallet || !canTransact) return;
                          const built = await contract.claim(wallet, item.utxo);
                          await built.sign();
                          await built.submit();
                        })
                      }
                    >
                      {busy === id ? "Submitting…" : "Claim"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <h3>As lender — open offers</h3>
          {myOffers.length === 0 ? (
            <p className="muted">No open offers.</p>
          ) : (
            <ul className="loan-list">
              {myOffers.map((item) => {
                const id = `cancel-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                return (
                  <li key={id} className="loan-row" data-testid="lender-offer">
                    <div>
                      <strong>{formatAda(item.datum.principal)}</strong> @{" "}
                      {formatApr(item.datum.rateBps)}
                      <div className="muted">
                        {formatDuration(item.datum.durationMs)} · min collateral{" "}
                        {formatAda(item.datum.minCollateral)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn danger"
                      disabled={!canTransact || busy === id}
                      onClick={() =>
                        void run(id, async () => {
                          if (!contract || !wallet || !canTransact) return;
                          const built = await contract.cancel(wallet, item.utxo);
                          await built.sign();
                          await built.submit();
                        })
                      }
                    >
                      {busy === id ? "Submitting…" : "Cancel"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
