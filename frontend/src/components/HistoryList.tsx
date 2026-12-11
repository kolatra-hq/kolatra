import { useCallback, useEffect, useMemo, useState } from "react";

import { useApp } from "../hooks/useAppContext";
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
import {
  fetchLoanHistoryPage,
  type HistoryEvent,
} from "../lib/history";
import {
  createLimitedGetter,
  isRateLimitError,
} from "../lib/limited-get";
import { formatWalletError } from "../lib/wallet-errors";

const PAGE_SIZE = 20;
const CONCURRENCY = 3;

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
 * No wallet required. Paginated (~20) with Load more; 429 → stale cache notice.
 */
export function HistoryList() {
  const { config, contract, provider } = useApp();
  const network = config?.network ?? "preprod";
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [page, setPage] = useState(1);
  const [exhausted, setExhausted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [hardError, setHardError] = useState<string | null>(null);

  const scriptHash = contract?.getScripts().scriptHash ?? "";

  const limitedGet = useMemo(() => {
    if (!provider) return null;
    return createLimitedGetter((path) => provider.get(path), {
      concurrency: CONCURRENCY,
      maxAttempts: 5,
    });
  }, [provider]);

  const applyCache = useCallback(() => {
    if (!scriptHash) return false;
    const cached = loadHistoryCache(scriptHash);
    if (!cached || cached.events.length === 0) return false;
    setEvents(cached.events);
    setExhausted(cached.exhausted);
    setPage(Math.max(1, Math.ceil(cached.events.length / PAGE_SIZE)));
    return true;
  }, [scriptHash]);

  const loadPage = useCallback(
    async (nextPage: number, replace: boolean) => {
      if (!contract || !limitedGet) return;
      setLoading(true);
      setHardError(null);
      if (replace) setNotice(null);
      try {
        const { address, scriptHash: hash } = contract.getScripts();
        const result = await fetchLoanHistoryPage(
          { get: limitedGet },
          {
            loanAddress: address,
            loanScriptHash: hash,
            limit: PAGE_SIZE,
            page: nextPage,
            concurrency: CONCURRENCY,
          },
        );
        setEvents((prev) => {
          const merged = replace
            ? result.events
            : [...prev, ...result.events.filter(
                (e) => !prev.some((p) => p.txHash === e.txHash && p.type === e.type),
              )];
          saveHistoryCache(hash, {
            events: merged,
            fetchedAt: Date.now(),
            exhausted: result.exhausted,
          });
          return merged;
        });
        setExhausted(result.exhausted);
        setPage(nextPage);
        setNotice(null);
      } catch (err) {
        const hadCache = applyCache();
        if (isRateLimitError(err) || hadCache) {
          setNotice(
            hadCache
              ? "Showing cached history while the network settles. Try again shortly."
              : "History is briefly busy. Try again in a moment.",
          );
          setHardError(null);
        } else {
          setHardError(formatWalletError(err));
          if (replace) setEvents([]);
        }
      } finally {
        setLoading(false);
      }
    },
    [applyCache, contract, limitedGet],
  );

  useEffect(() => {
    if (!contract || !limitedGet) return;
    applyCache();
    void loadPage(1, true);
  }, [applyCache, contract, limitedGet, loadPage]);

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
          onClick={() => void loadPage(1, true)}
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
        <>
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
          {!exhausted ? (
            <div className="form-actions" style={{ marginTop: "1rem" }}>
              <button
                type="button"
                className="btn ghost"
                data-testid="history-load-more"
                disabled={loading}
                onClick={() => void loadPage(page + 1, false)}
              >
                {loading ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
