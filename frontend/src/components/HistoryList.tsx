import { useCallback, useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import {
  fetchHistoryAggregate,
  historyEventsFromAggregate,
} from "../lib/aggregate-api";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  formatAda,
  formatApr,
  formatDuration,
} from "../lib/format";
import {
  loadHistoryCache,
  saveHistoryCache,
} from "../lib/history-cache";
import type { HistoryEvent } from "../lib/history";
import { isRateLimitError } from "../lib/limited-get";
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

type Props = {
  /** When bumped (post-submit), reload with `?fresh=1`. */
  refreshKey?: number;
};

/**
 * Public read-only History via GET /api/history (one request; server-aggregated).
 * No wallet required. Stale aggregate notice when the server serves cache.
 */
export function HistoryList({ refreshKey = 0 }: Props) {
  const { config, contract } = useApp();
  const network = config?.network ?? "preprod";
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [hardError, setHardError] = useState<string | null>(null);

  const scriptHash = contract?.getScripts().scriptHash ?? "aggregate";

  const applyCache = useCallback(() => {
    const cached = loadHistoryCache(scriptHash);
    if (!cached || cached.events.length === 0) return false;
    setEvents(cached.events);
    return true;
  }, [scriptHash]);

  const reload = useCallback(async (bust = false) => {
    setLoading(true);
    setHardError(null);
    setNotice(null);
    try {
      const body = await fetchHistoryAggregate(12, { bust, fresh: bust });
      const next = historyEventsFromAggregate(body);
      setEvents(next);
      saveHistoryCache(scriptHash, {
        events: next,
        fetchedAt: body.fetchedAt,
        exhausted: body.exhausted,
      });
      if (body.stale) {
        setNotice(
          "Showing cached history while the network settles. Try again shortly.",
        );
      }
    } catch (err) {
      const hadCache = applyCache();
      const retry =
        isRateLimitError(err) ||
        (err &&
          typeof err === "object" &&
          "retry" in err &&
          Boolean((err as { retry?: boolean }).retry));
      if (retry || hadCache) {
        setNotice(
          hadCache
            ? "Showing cached history while the network settles. Try again shortly."
            : err instanceof Error
              ? err.message
              : "History is briefly busy. Try again in a moment.",
        );
        setHardError(null);
      } else {
        // Prefer friendly aggregate copy over raw provider/CF text.
        const msg =
          err instanceof Error ? err.message : formatWalletError(err);
        setHardError(
          /error code:\s*\d+/i.test(msg)
            ? "History is briefly unavailable. Please retry in a moment."
            : msg,
        );
        if (!hadCache) setEvents([]);
      }
    } finally {
      setLoading(false);
    }
  }, [applyCache, scriptHash]);

  useEffect(() => {
    applyCache();
    void reload(refreshKey > 0);
  }, [applyCache, reload, refreshKey]);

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
          onClick={() => void reload(true)}
          disabled={loading}
        >
          Refresh
        </button>
      </header>

      {notice ? (
        <p className="banner notice" role="status" data-testid="history-notice">
          {notice}
        </p>
      ) : null}

      {hardError ? (
        <p className="banner error" role="alert" data-testid="history-error">
          {hardError}
        </p>
      ) : null}

      {loading && events.length === 0 ? (
        <p className="muted" data-testid="history-loading">
          Loading history…
        </p>
      ) : null}

      {!loading && !hardError && events.length === 0 && !notice ? (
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
                    <span
                      className="pill"
                      data-testid={`history-type-${e.type}`}
                    >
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
                    {e.durationMs != null
                      ? formatDuration(e.durationMs)
                      : "—"}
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
