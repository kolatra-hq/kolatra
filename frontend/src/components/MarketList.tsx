import { useCallback, useEffect, useState } from "react";
import {
  maxBorrowableFromCollateral,
  requiredCollateral,
  type OfferDatum,
} from "kolatra-off-chain";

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
import {
  formatAda,
  formatApr,
  formatDuration,
  formatPricePerThousand,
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
  amount: bigint;
  collateralQty: bigint;
};

function shortAsset(row: MarketOfferRow): string {
  const name = row.collateralName;
  try {
    const bytes = name.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) ?? [];
    const decoded = String.fromCharCode(...bytes.filter((n) => n >= 32 && n < 127));
    if (decoded.length > 0) return decoded;
  } catch {
    // fall through
  }
  return `${row.collateralPolicy.slice(0, 8)}…`;
}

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
  const [amountAda, setAmountAda] = useState<Record<string, string>>({});
  const [pledgeKol, setPledgeKol] = useState<Record<string, string>>({});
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
    const assetLabel = shortAsset(row);
    const isKol = assetLabel === "KOL";
    const kolRaw = pledgeKol[id] ?? "";
    const adaRaw = amountAda[id] ?? "";
    try {
      let amount: bigint;
      if (isKol && kolRaw.trim()) {
        if (!/^\d+$/.test(kolRaw.trim())) {
          throw new Error("Enter a whole-number KOL pledge");
        }
        const kolQty = BigInt(kolRaw.trim());
        amount = maxBorrowableFromCollateral(
          kolQty,
          row.priceNum,
          row.priceDen,
          row.principal,
          row.minFill,
        );
        if (amount <= 0n) {
          throw new Error(
            `Pledge too small for min fill (${formatAda(row.minFill)}) or remaining principal`,
          );
        }
      } else {
        amount = adaRaw.trim() ? parseAda(adaRaw) : row.principal;
      }
      if (amount <= 0n || amount > row.principal) {
        throw new Error(
          `Borrow amount must be between min fill and remaining principal (${formatAda(row.principal)})`,
        );
      }
      if (amount < row.minFill && amount !== row.principal) {
        throw new Error(`Borrow amount must be at least ${formatAda(row.minFill)}`);
      }
      const collateralQty = requiredCollateral(
        amount,
        row.priceNum,
        row.priceDen,
      );
      setError(null);
      setPending({ id, row, amount, collateralQty });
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
        item = offerRowToLoanUtxo(
          pending.row,
          loanAddress || contract.getScripts().address,
        );
      }
      const offerItem = item;
      const builtTx = await contract.borrow(
        wallet,
        offerItem.utxo,
        pending.amount,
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
      void afterSubmit({
        txHash: builtTx.txHash,
        kind: "borrow",
        offerKey,
      });
    } catch (err) {
      const message = formatWalletError(err);
      setError(message);
      // eUTxO contention: offer just consumed — refresh market and clear pending.
      if (
        /no longer available|already spent|utxo.*spent|consumed/i.test(message)
      ) {
        setPending(null);
        setError(
          `${message} Market refreshed — pick the continuing offer if principal remains.`,
        );
        void reload(true);
      }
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
            Loans in ADA against native-asset collateral. Price is ADA per 1000
            units; “Lock for full” is the qty needed for the remaining
            principal. ~1.46 ₳ min-UTxO travels with the token and is not
            collateral.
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
            Borrow <strong>{formatAda(pending.amount)}</strong> @{" "}
            <span className="k-rate">{formatApr(pending.row.rateBps)}</span>{" "}
            for{" "}
            <span className="k-term">
              {formatDuration(pending.row.durationMs)}
            </span>
            .
          </p>
          <p className="muted">
            Lock{" "}
            <span className="k-collateral">
              {pending.collateralQty.toString()} {shortAsset(pending.row)}
            </span>{" "}
            (+ ~1.46 ₳ min-UTxO). Deadline starts when the borrow is confirmed.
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
                <th>Remaining</th>
                <th>Duration</th>
                <th>Price</th>
                <th>Lock for full</th>
                <th>Borrow</th>
              </tr>
            </thead>
            <tbody>
              {visibleOffers.map((item) => {
                const id = `${item.txHash}#${item.outputIndex}`;
                const asset = shortAsset(item);
                const fullQty = requiredCollateral(
                  item.principal,
                  item.priceNum,
                  item.priceDen,
                );
                return (
                  <tr key={id} data-testid="offer-row">
                    <td>
                      <LoanStateBadge state="open" />
                    </td>
                    <td className="k-rate">{formatApr(item.rateBps)}</td>
                    <td>{formatAda(item.principal)}</td>
                    <td className="k-term">{formatDuration(item.durationMs)}</td>
                    <td
                      className="k-price"
                      data-testid="market-price"
                      title={`${item.priceNum}/${item.priceDen}`}
                    >
                      {formatPricePerThousand(
                        item.priceNum,
                        item.priceDen,
                        asset,
                      )}
                    </td>
                    <td
                      className="k-collateral"
                      data-testid="market-lock-full"
                      title="Collateral units required to borrow the full remaining principal"
                    >
                      {fullQty.toString()} {asset}
                    </td>
                    <td className="actions">
                      {shortAsset(item) === "KOL" ? (
                        <>
                          <label className="sr-only" htmlFor={`kol-${id}`}>
                            Pledge KOL
                          </label>
                          <input
                            id={`kol-${id}`}
                            className="input compact"
                            placeholder="Pledge KOL"
                            value={pledgeKol[id] ?? ""}
                            onChange={(e) =>
                              setPledgeKol((prev) => ({
                                ...prev,
                                [id]: e.target.value,
                              }))
                            }
                            disabled={!canTransact || pending !== null}
                          />
                        </>
                      ) : (
                        <>
                          <label className="sr-only" htmlFor={`amt-${id}`}>
                            Borrow amount ADA
                          </label>
                          <input
                            id={`amt-${id}`}
                            className="input compact"
                            placeholder="Amount ₳"
                            value={amountAda[id] ?? ""}
                            onChange={(e) =>
                              setAmountAda((prev) => ({
                                ...prev,
                                [id]: e.target.value,
                              }))
                            }
                            disabled={!canTransact || pending !== null}
                          />
                        </>
                      )}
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
