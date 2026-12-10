import { useCallback, useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import {
  filterOffers,
  fetchLoanUtxos,
  type LoanUtxo,
} from "../lib/loans";
import type { OfferDatum } from "kolatra-off-chain";
import { formatAda, formatApr, formatDuration, parseAda } from "../lib/format";

type Props = {
  onBorrowed?: () => void;
};

export function MarketList({ onBorrowed }: Props) {
  const { contract, provider, wallet, address, canTransact } = useApp();
  const [offers, setOffers] = useState<LoanUtxo<OfferDatum>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [collateralAda, setCollateralAda] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    if (!contract || !provider) return;
    setLoading(true);
    setError(null);
    try {
      const loans = await fetchLoanUtxos(contract, provider);
      setOffers(filterOffers(loans));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [contract, provider]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const borrow = async (item: LoanUtxo<OfferDatum>) => {
    if (!contract || !wallet || !canTransact) {
      setError("Connect a wallet on the configured network to borrow.");
      return;
    }
    const id = `${item.utxo.input.txHash}#${item.utxo.input.outputIndex}`;
    const raw = collateralAda[id] ?? "";
    setBusyId(id);
    setError(null);
    try {
      const collateral = raw.trim()
        ? parseAda(raw)
        : item.datum.minCollateral;
      if (collateral < item.datum.minCollateral) {
        throw new Error(
          `Collateral must be at least ${formatAda(item.datum.minCollateral)}`,
        );
      }
      const built = await contract.borrow(wallet, item.utxo, collateral);
      await built.sign();
      await built.submit();
      onBorrowed?.();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="panel" data-testid="market-list">
      <header className="panel-head">
        <div>
          <h2>Open offers</h2>
          <p>Fixed-rate principal locked by lenders. Borrow against collateral.</p>
        </div>
        <button type="button" className="btn ghost" onClick={() => void reload()} disabled={loading}>
          Refresh
        </button>
      </header>

      {error ? <p className="banner error" role="alert">{error}</p> : null}

      {loading && offers.length === 0 ? (
        <p className="muted">Loading market…</p>
      ) : offers.length === 0 ? (
        <p className="empty">No open offers on this Settings instance.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>APR</th>
                <th>Principal</th>
                <th>Duration</th>
                <th>Min collateral</th>
                <th>Borrow</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((item) => {
                const id = `${item.utxo.input.txHash}#${item.utxo.input.outputIndex}`;
                return (
                  <tr key={id} data-testid="offer-row">
                    <td>{formatApr(item.datum.rateBps)}</td>
                    <td>{formatAda(item.datum.principal)}</td>
                    <td>{formatDuration(item.datum.durationMs)}</td>
                    <td>{formatAda(item.datum.minCollateral)}</td>
                    <td className="actions">
                      <label className="sr-only" htmlFor={`col-${id}`}>
                        Collateral ADA
                      </label>
                      <input
                        id={`col-${id}`}
                        className="input compact"
                        placeholder="Collateral ₳"
                        value={collateralAda[id] ?? ""}
                        onChange={(e) =>
                          setCollateralAda((prev) => ({
                            ...prev,
                            [id]: e.target.value,
                          }))
                        }
                        disabled={!canTransact}
                      />
                      <button
                        type="button"
                        className="btn primary"
                        disabled={!canTransact || busyId === id}
                        onClick={() => void borrow(item)}
                      >
                        {busyId === id ? "Submitting…" : "Borrow"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!address ? (
        <p className="muted tip">Connect a wallet to borrow against an offer.</p>
      ) : null}
    </section>
  );
}
