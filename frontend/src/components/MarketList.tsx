import { useCallback, useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import { LoanStateBadge } from "./LoanStateBadge";
import {
  fetchMarketAggregate,
  marketOffersFromAggregate,
  offerRowToLoanUtxo,
  type MarketOfferRow,
} from "../lib/aggregate-api";
import { cardanoscanTxUrl } from "../lib/explorer";
import { fetchLoanUtxos, type LoanUtxo } from "../lib/loans";
import type { OfferDatum } from "kolatra-off-chain";
import {
  formatAda,
  formatApr,
  formatDuration,
  parseAda,
} from "../lib/format";
import {
  applyOptimisticOffers,
  offerKeyOf,
} from "../lib/optimistic-ui";
import { assertBorrowNotPaused } from "../lib/settings-pause";
import { formatWalletError } from "../lib/wallet-errors";

type PendingBorrow = {
  id: string;
  row: MarketOfferRow;
  collateral: bigint;
};

export function MarketList() {
  const {
    config,
    contract,
    provider,
    wallet,
    address,
    canTransact,
    refreshBalance,
    listRefreshKey,
    optimistic,
    afterSubmit,
  } = useApp();
  const network = config?.network ?? "preprod";
  const [offers, setOffers] = useState<MarketOfferRow[]>([]);
  const [loanAddress, setLoanAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [collateralAda, setCollateralAda] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingBorrow | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);

  const visibleOffers = applyOptimisticOffers(offers, optimistic);

  const reload = useCallback(async (bust = false) => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchMarketAggregate({ bust, fresh: bust });
      setOffers(marketOffersFromAggregate(body));
      setLoanAddress(body.loanAddress);
      if (body.stale) {
        setError(null);
      }
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload(listRefreshKey > 0);
  }, [reload, listRefreshKey]);

  const prepareBorrow = (row: MarketOfferRow) => {
    if (!canTransact) {
      setError("Connect a wallet on the configured network to borrow.");
      return;
    }
    const id = `${row.txHash}#${row.outputIndex}`;
    const raw = collateralAda[id] ?? "";
    try {
      const collateral = raw.trim()
        ? parseAda(raw)
        : row.minCollateral;
      if (collateral < row.minCollateral) {
        throw new Error(
          `Collateral must be at least ${formatAda(row.minCollateral)}`,
        );
      }
      setError(null);
      setPending({ id, row, collateral });
    } catch (err) {
      setError(formatWalletError(err));
    }
  };

  const submitBorrow = async () => {
    if (!pending || !contract || !wallet || !canTransact || !config || !provider) {
      return;
    }
    setBusyId(pending.id);
    setError(null);
    try {
      await assertBorrowNotPaused(provider, config.settings);
      // Prefer live Mesh UTxO (full datum) when available; fall back to aggregate row.
      let item: LoanUtxo<OfferDatum> | null = null;
      try {
        const loans = await fetchLoanUtxos(contract, provider);
        const hit = loans.find(
          (l) =>
            l.datum.kind === "Offer" &&
            l.utxo.input.txHash === pending.row.txHash &&
            l.utxo.input.outputIndex === pending.row.outputIndex,
        );
        if (hit && hit.datum.kind === "Offer") {
          item = hit as LoanUtxo<OfferDatum>;
        }
      } catch {
        // fall through to aggregate-built UTxO
      }
      if (!item) {
        const built = offerRowToLoanUtxo(
          pending.row,
          loanAddress || contract.getScripts().address,
        );
        item = built;
      }
      const builtTx = await contract.borrow(
        wallet,
        item.utxo,
        pending.collateral,
      );
      await builtTx.sign();
      await builtTx.submit();
      const offerKey = offerKeyOf(
        pending.row.txHash,
        pending.row.outputIndex,
      );
      setLastTx(builtTx.txHash);
      setPending(null);
      trackEvent(ANALYTICS_EVENTS.borrow_submitted);
      // Optimistic remove + ?fresh=1 lists + balance + poll until on-chain.
      void afterSubmit({
        txHash: builtTx.txHash,
        kind: "borrow",
        offerKey,
      });
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="panel" data-testid="market-list">
      <header className="panel-head">
        <div>
          <h2>Open offers</h2>
          <p>
            Public read-only market via the chain proxy. Connect a wallet to
            borrow against collateral.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            void reload(true);
            void refreshBalance();
          }}
          disabled={loading}
        >
          Refresh
        </button>
      </header>

      {error ? <p className="banner error" role="alert">{error}</p> : null}

      {lastTx ? (
        <p className="banner ok" role="status" data-testid="borrow-result">
          <LoanStateBadge state="active" /> Borrow submitted:{" "}
          <a
            href={cardanoscanTxUrl(lastTx, network)}
            target="_blank"
            rel="noreferrer"
          >
            View on Cardanoscan
          </a>
        </p>
      ) : null}

      {pending ? (
        <div
          className="confirm-panel"
          data-testid="borrow-confirm"
          role="region"
          aria-label="Confirm borrow"
        >
          <h3>Review before signing</h3>
          <p>
            Borrow <strong>{formatAda(pending.row.principal)}</strong> @{" "}
            <span className="k-rate">{formatApr(pending.row.rateBps)}</span>{" "}
            for{" "}
            <span className="k-term">
              {formatDuration(pending.row.durationMs)}
            </span>
            .
          </p>
          <p className="muted">
            Lock collateral{" "}
            <span className="k-collateral">{formatAda(pending.collateral)}</span>
            . Deadline starts when the borrow transaction is confirmed.
          </p>
          <div className="form-actions actions">
            <button
              type="button"
              className="btn primary"
              disabled={busyId === pending.id}
              onClick={() => void submitBorrow()}
            >
              {busyId === pending.id ? "Submitting…" : "Sign in wallet"}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busyId === pending.id}
              onClick={() => setPending(null)}
            >
              Back
            </button>
          </div>
        </div>
      ) : null}

      {loading && visibleOffers.length === 0 ? (
        <p className="muted">Loading market…</p>
      ) : visibleOffers.length === 0 ? (
        <p className="empty">
          No open offers yet. Create one from the Create offer tab.
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>State</th>
                <th>APR</th>
                <th>Principal</th>
                <th>Duration</th>
                <th>Min collateral</th>
                <th>Borrow</th>
              </tr>
            </thead>
            <tbody>
              {visibleOffers.map((item) => {
                const id = `${item.txHash}#${item.outputIndex}`;
                return (
                  <tr key={id} data-testid="offer-row">
                    <td>
                      <LoanStateBadge state="open" />
                    </td>
                    <td className="k-rate">{formatApr(item.rateBps)}</td>
                    <td>{formatAda(item.principal)}</td>
                    <td className="k-term">{formatDuration(item.durationMs)}</td>
                    <td className="k-collateral">
                      {formatAda(item.minCollateral)}
                    </td>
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
                        disabled={!canTransact || pending !== null}
                      />
                      <button
                        type="button"
                        className="btn primary"
                        disabled={
                          !canTransact || busyId !== null || pending !== null
                        }
                        onClick={() => prepareBorrow(item)}
                      >
                        Borrow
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
        <p className="muted tip" data-testid="market-connect-tip">
          Browsing without a wallet. Connect Lace to borrow against an offer.
        </p>
      ) : null}
    </section>
  );
}
