import { useCallback, useEffect, useRef, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import {
  fetchHistoryAggregate,
  historyEventsFromAggregate,
} from "../lib/aggregate-api";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  formatAda,
  formatApr,
  formatAssetName,
  formatDuration,
} from "../lib/format";
import {
  HISTORY_CACHE_SCRIPT_HASH,
  loadHistoryCache,
  saveHistoryCache,
} from "../lib/history-cache";
import type { HistoryEvent } from "../lib/history";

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
 * Offer / Cancelled store min_fill (lovelace). Active-derived events
 * (Borrowed / Repaid / Claimed) store native collateral qty.
 */
export function formatHistoryCollateral(e: HistoryEvent): string {
  if (e.collateral == null) return "—";
  if (e.type === "Offer" || e.type === "Cancelled") {
    return `Min fill ${formatAda(e.collateral)}`;
  }
  const asset = formatAssetName(e.collateralName);
  return `${e.collateral.toString()} ${asset}`;
}

type Props = {
  /** When bumped (post-submit), reload with `?fresh=1`. */
  refreshKey?: number;
  /** True while the History tab is visible — entry always refetches. */
  active?: boolean;
};

/**
 * Public read-only History via GET /api/history (one request; server-aggregated).
 * No wallet required. Silent client retries while loading — never an error banner.
 */
export function HistoryList({ refreshKey = 0, active = true }: Props) {
  const { config } = useApp();
  const network = config?.network ?? "preprod";
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  // Start loading when the tab is visible so an empty cache is never the first paint.
  const [loading, setLoading] = useState(active);
  const [notice, setNotice] = useState<string | null>(null);
  const lastRefreshKey = useRef(refreshKey);
  const loadGen = useRef(0);
  const eventsRef = useRef<HistoryEvent[]>([]);
  eventsRef.current = events;

  // Always the current loan script hash — never "aggregate" or a stale contract key.
  const scriptHash = HISTORY_CACHE_SCRIPT_HASH;

  const applyCache = useCallback(() => {
    const cached = loadHistoryCache(scriptHash);
    if (!cached || cached.events.length === 0) return false;
    setEvents(cached.events);
    return true;
  }, [scriptHash]);

  const reload = useCallback(
    async (bust = false) => {
      const gen = ++loadGen.current;
      setLoading(true);
      setNotice(null);
      applyCache();
      const maxRounds = 4;
      let sawEmptyOk = false;
      for (let round = 0; round < maxRounds; round += 1) {
        try {
          const body = await fetchHistoryAggregate(12, { bust, fresh: bust });
          if (gen !== loadGen.current) return;
          const next = historyEventsFromAggregate(body);

          // Empty 200 must never finalize History: degraded EMPTY / transient
          // MISS would wipe rows while GET /api/history still has events.
          if (next.length === 0) {
            sawEmptyOk = true;
            if (round < maxRounds - 1) {
              await new Promise<void>((r) =>
                setTimeout(r, 250 * (round + 1)),
              );
              continue;
            }
            const cached = loadHistoryCache(scriptHash);
            if (cached && cached.events.length > 0) {
              setEvents(cached.events);
              setNotice(
                "Showing cached history while the network settles. Try again shortly.",
              );
            } else if (eventsRef.current.length > 0) {
              setNotice(
                "Showing cached history while the network settles. Try again shortly.",
              );
            } else {
              setEvents([]);
              setNotice(null);
            }
            setLoading(false);
            return;
          }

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
          } else {
            setNotice(null);
          }
          setLoading(false);
          return;
        } catch {
          if (gen !== loadGen.current) return;
          if (round < maxRounds - 1) {
            await new Promise<void>((r) =>
              setTimeout(r, 250 * (round + 1)),
            );
            continue;
          }
          applyCache();
          // Silent: keep whatever we have (cache or empty) — no error banner.
          setNotice(null);
          void sawEmptyOk;
        }
      }
      if (gen === loadGen.current) setLoading(false);
    },
    [applyCache, scriptHash],
  );

  // Visible History / tab entry / post-submit: always bypass caches (never stick on empty).
  useEffect(() => {
    const bumped = refreshKey > lastRefreshKey.current;
    lastRefreshKey.current = refreshKey;
    if (!active) {
      // Keep warm after claim even while another tab is open.
      if (bumped) void reload(true);
      return;
    }
    applyCache();
    // `active` rising (tab entry) re-runs this effect; always `?fresh=1`.
    void reload(true);
  }, [active, applyCache, reload, refreshKey]);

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

      {loading && events.length === 0 ? (
        <p className="muted" data-testid="history-loading">
          Loading history…
        </p>
      ) : null}

      {!loading && events.length === 0 && !notice ? (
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
                  <td
                    className="k-collateral"
                    data-testid="history-collateral"
                  >
                    {formatHistoryCollateral(e)}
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
