import { useCallback, useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  formatAda,
  formatApr,
  formatDuration,
} from "../lib/format";
import {
  fetchLoanHistory,
  type HistoryEvent,
} from "../lib/history";
import { formatWalletError } from "../lib/wallet-errors";

function shortTx(hash: string): string {
  if (hash.length <= 14) return hash;
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

function formatBlockTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Public read-only History of loan-script txs via `/api/blockfrost`.
 * No wallet required.
 */
export function HistoryList() {
  const { config, contract, provider } = useApp();
  const network = config?.network ?? "preprod";
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!contract || !provider) return;
    setLoading(true);
    setError(null);
    try {
      const { address, scriptHash } = contract.getScripts();
      const rows = await fetchLoanHistory(provider, {
        loanAddress: address,
        loanScriptHash: scriptHash,
        limit: 40,
      });
      setEvents(rows);
    } catch (err) {
      setError(formatWalletError(err));
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [contract, provider]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <section className="panel" data-testid="history-list">
      <header className="panel-head">
        <div>
          <h2>History</h2>
          <p>
            Public loan-script activity (Offer, Borrowed, Repaid, Claimed,
            Cancelled). Newest first. No wallet required.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void reload()}
          disabled={loading}
        >
          Refresh
        </button>
      </header>

      {error ? (
        <p className="banner error" role="alert" data-testid="history-error">
          {error}
        </p>
      ) : null}

      {loading && events.length === 0 ? (
        <p className="muted" data-testid="history-loading">
          Loading history…
        </p>
      ) : null}

      {!loading && !error && events.length === 0 ? (
        <p className="empty" data-testid="history-empty">
          No loan history yet on this script address.
        </p>
      ) : null}

      {events.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table" data-testid="history-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Principal</th>
                <th>APR</th>
                <th>Duration</th>
                <th>Collateral</th>
                <th>Time</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={`${e.type}-${e.txHash}`} data-testid="history-row">
                  <td>
                    <span className="pill" data-testid={`history-type-${e.type}`}>
                      {e.type}
                    </span>
                  </td>
                  <td>
                    {e.principal != null ? formatAda(e.principal) : "—"}
                  </td>
                  <td className="k-rate">
                    {e.rateBps != null ? formatApr(e.rateBps) : "—"}
                  </td>
                  <td className="k-term">
                    {e.durationMs != null ? formatDuration(e.durationMs) : "—"}
                  </td>
                  <td className="k-collateral">
                    {e.collateral != null ? formatAda(e.collateral) : "—"}
                  </td>
                  <td className="muted">{formatBlockTime(e.blockTime)}</td>
                  <td>
                    <a
                      href={cardanoscanTxUrl(e.txHash, network)}
                      target="_blank"
                      rel="noreferrer"
                      title={e.txHash}
                    >
                      {shortTx(e.txHash)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
