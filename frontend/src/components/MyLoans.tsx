import { useCallback, useEffect, useMemo, useState } from "react";
import { LegacyLoanContract, type ActiveDatum, type OfferDatum } from "kolatra-off-chain";

import { useApp } from "../hooks/useAppContext";
import { LoanStateBadge } from "./LoanStateBadge";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  borrowerLoans,
  estimateOwed,
  fetchLoanUtxos,
  filterActives,
  filterOffers,
  interestAtDeadline,
  lenderLoans,
  ownedOffers,
  type LoanUtxo,
} from "../lib/loans";
import { classifyLoanState, type LoanState } from "../lib/loan-state";
import { PREPROD_LEGACY_LOAN_DEFAULTS } from "../lib/preprod-deployment";
import {
  formatAda,
  formatAdaPrecise,
  formatApr,
  formatDeadline,
  formatDuration,
} from "../lib/format";
import {
  isLoanPending,
  offerKeyOf,
} from "../lib/optimistic-ui";
import { formatWalletError } from "../lib/wallet-errors";

type Props = {
  refreshKey?: number;
};

type PendingAction =
  | {
      kind: "repay";
      id: string;
      item: LoanUtxo<ActiveDatum>;
      quote: ReturnType<typeof estimateOwed>;
    }
  | {
      kind: "claim";
      id: string;
      item: LoanUtxo<ActiveDatum>;
    }
  | {
      kind: "cancel";
      id: string;
      item: LoanUtxo<OfferDatum>;
    };

type LastResult = {
  state: Extract<LoanState, "repaid" | "cancelled" | "claimable">;
  txHash: string;
  label: string;
};

async function chainTipMs(
  provider: { get: (path: string) => Promise<{ time: number | string }> },
): Promise<number> {
  const block = await provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

export function MyLoans({ refreshKey = 0 }: Props) {
  const {
    config,
    contract,
    provider,
    wallet,
    keyHash,
    canTransact,
    refreshBalance,
    optimistic,
    afterSubmit,
  } = useApp();
  const network = config?.network ?? "preprod";
  const legacyAddress =
    network === "preprod" ? PREPROD_LEGACY_LOAN_DEFAULTS.address : undefined;

  const legacyContract = useMemo(() => {
    if (!config || !provider || network !== "preprod") return null;
    return new LegacyLoanContract({
      provider,
      network: config.network,
      settings: config.settings,
    });
  }, [config, provider, network]);

  const [myOffers, setMyOffers] = useState<LoanUtxo<OfferDatum>[]>([]);
  const [asBorrower, setAsBorrower] = useState<LoanUtxo<ActiveDatum>[]>([]);
  const [asLender, setAsLender] = useState<LoanUtxo<ActiveDatum>[]>([]);
  const [tipMs, setTipMs] = useState<number>(Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [lastResult, setLastResult] = useState<LastResult | null>(null);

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
        fetchLoanUtxos(contract, provider, { legacyAddress }),
        chainTipMs(provider),
      ]);
      setTipMs(tip);
      const offers = filterOffers(loans);
      const actives = filterActives(loans);
      setMyOffers(ownedOffers(offers, keyHash));
      setAsBorrower(borrowerLoans(actives, keyHash));
      setAsLender(lenderLoans(actives, keyHash));
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setLoading(false);
    }
  }, [contract, provider, keyHash, legacyAddress]);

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

  const submitPending = async () => {
    if (!pending || !contract || !wallet || !canTransact) return;
    const { id } = pending;
    setBusy(id);
    setError(null);
    try {
      let txHash = "";
      let kind: "repay" | "claim" | "cancel" = pending.kind;
      let offerKey: string | undefined;
      if (pending.kind === "repay") {
        if (pending.item.protocol === "v1" && !legacyContract) {
          throw new Error("Legacy v1 loan contract is not available");
        }
        const built =
          pending.item.protocol === "v1"
            ? await legacyContract!.repay(wallet, pending.item.utxo)
            : await contract.repay(wallet, pending.item.utxo);
        await built.sign();
        await built.submit();
        txHash = built.txHash;
        setLastResult({
          state: "repaid",
          txHash: built.txHash,
          label: "Repay submitted",
        });
        trackEvent(ANALYTICS_EVENTS.repay_submitted);
      } else if (pending.kind === "claim") {
        if (pending.item.protocol === "v1" && !legacyContract) {
          throw new Error("Legacy v1 loan contract is not available");
        }
        const built =
          pending.item.protocol === "v1"
            ? await legacyContract!.claim(wallet, pending.item.utxo)
            : await contract.claim(wallet, pending.item.utxo);
        await built.sign();
        await built.submit();
        txHash = built.txHash;
        setLastResult({
          state: "claimable",
          txHash: built.txHash,
          label: "Claim submitted",
        });
      } else {
        const built = await contract.cancel(wallet, pending.item.utxo);
        await built.sign();
        await built.submit();
        txHash = built.txHash;
        offerKey = offerKeyOf(
          pending.item.utxo.input.txHash,
          pending.item.utxo.input.outputIndex,
        );
        setLastResult({
          state: "cancelled",
          txHash: built.txHash,
          label: "Cancel submitted",
        });
      }
      setPending(null);
      void afterSubmit({ txHash, kind, offerKey, loanKey: id });
    } catch (err) {
      setError(formatWalletError(err));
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
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            void reload();
            void refreshBalance();
          }}
          disabled={loading}
        >
          Refresh
        </button>
      </header>

      {error ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}

      {lastResult ? (
        <p className="banner ok" role="status" data-testid="my-loans-result">
          <LoanStateBadge state={lastResult.state} /> {lastResult.label}:{" "}
          <a
            href={cardanoscanTxUrl(lastResult.txHash, network)}
            target="_blank"
            rel="noreferrer"
          >
            View on Cardanoscan
          </a>
        </p>
      ) : null}

      {pending ? (
        <div className="confirm-panel" data-testid="loan-confirm" role="region" aria-label="Confirm transaction">
          <h3>Review before signing</h3>
          {pending.kind === "repay" ? (
            <>
              <p>
                Repay principal {formatAda(pending.item.datum.principal)} plus ≈{" "}
                <span className="k-rate">
                  {formatAdaPrecise(pending.quote.interest)}
                </span>{" "}
                interest (accrues to the validity upper bound).
              </p>
              <p className="muted">
                Total ≈{" "}
                <strong>{formatAdaPrecise(pending.quote.total)}</strong> ·
                Deadline{" "}
                <span className="k-term">
                  {formatDeadline(pending.item.datum.deadline)}
                </span>
              </p>
            </>
          ) : null}
          {pending.kind === "claim" ? (
            <p>
              Claim collateral{" "}
              <span className="k-collateral">
                {pending.item.datum.collateralQty.toString()} units
              </span>{" "}
              after deadline{" "}
              <span className="k-term">{formatDeadline(pending.item.datum.deadline)}</span>.
            </p>
          ) : null}
          {pending.kind === "cancel" ? (
            <p>
              Cancel open offer and withdraw{" "}
              {formatAda(pending.item.datum.principalTotal)} principal.
            </p>
          ) : null}
          <div className="form-actions actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy === pending.id}
              onClick={() => void submitPending()}
            >
              {busy === pending.id ? "Submitting…" : "Sign in wallet"}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busy === pending.id}
              onClick={() => setPending(null)}
            >
              Back
            </button>
          </div>
        </div>
      ) : null}

      <div className="stack">
        <div>
          <h3>As borrower</h3>
          {asBorrower.filter(
            (item) =>
              !isLoanPending(
                optimistic,
                `repay-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`,
              ),
          ).length === 0 ? (
            <p className="muted">No active loans as borrower.</p>
          ) : (
            <ul className="loan-list">
              {asBorrower.map((item) => {
                const id = `repay-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                if (isLoanPending(optimistic, id)) return null;
                const quote = estimateOwed(item.datum, tipMs);
                const deadlineInterest = interestAtDeadline(item.datum);
                const state = classifyLoanState(item.datum, tipMs, "borrower");
                return (
                  <li key={id} className="loan-row" data-testid="borrower-loan">
                    <div>
                      <div className="loan-row-meta">
                        <LoanStateBadge state={state} />
                        <strong>{formatAda(item.datum.principal)}</strong> @{" "}
                        <span className="k-rate">{formatApr(item.datum.rateBps)}</span>
                      </div>
                      <div className="muted" data-testid="borrower-owed-now">
                        Owed now ≈ {formatAdaPrecise(quote.total)} (incl.{" "}
                        {formatAdaPrecise(quote.interest)} interest to validity
                        upper bound)
                      </div>
                      <div className="muted" data-testid="borrower-interest-deadline">
                        Interest at deadline ≈{" "}
                        {formatAdaPrecise(deadlineInterest)} (full term)
                      </div>
                      <div className="muted">
                        Deadline{" "}
                        <span className="k-term">{formatDeadline(item.datum.deadline)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={!canTransact || busy !== null || pending !== null}
                      onClick={() =>
                        setPending({ kind: "repay", id, item, quote })
                      }
                    >
                      Repay
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <h3>As lender — active</h3>
          <p className="muted tip" data-testid="lender-claim-tip">
            After the loan deadline, Claim unlocks here so you can take the
            locked collateral. Before then the button stays disabled.
          </p>
          {asLender.filter(
            (item) =>
              !isLoanPending(
                optimistic,
                `claim-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`,
              ),
          ).length === 0 ? (
            <p className="muted">No active loans as lender.</p>
          ) : (
            <ul className="loan-list">
              {asLender.map((item) => {
                const id = `claim-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                if (isLoanPending(optimistic, id)) return null;
                const claimable = tipMs > item.datum.deadline;
                const state = classifyLoanState(item.datum, tipMs, "lender");
                return (
                  <li key={id} className="loan-row" data-testid="lender-active">
                    <div>
                      <div className="loan-row-meta">
                        <LoanStateBadge state={state} />
                        <strong className="k-collateral">
                          {item.protocol === "v1"
                            ? formatAda(item.datum.collateralQty)
                            : item.datum.collateralQty.toString()}
                        </strong>{" "}
                        {item.protocol === "v1"
                          ? "ADA collateral (legacy)"
                          : "collateral units"}
                      </div>
                      <div className="muted">
                        Principal {formatAda(item.datum.principal)} · deadline{" "}
                        <span className="k-term">{formatDeadline(item.datum.deadline)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={
                        !canTransact ||
                        !claimable ||
                        busy !== null ||
                        pending !== null
                      }
                      title={
                        claimable
                          ? "Claim collateral after deadline"
                          : "Available after deadline"
                      }
                      onClick={() => setPending({ kind: "claim", id, item })}
                    >
                      Claim
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <h3>As lender — open offers</h3>
          {myOffers.filter((item) => {
            const key = offerKeyOf(
              item.utxo.input.txHash,
              item.utxo.input.outputIndex,
            );
            const id = `cancel-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
            return (
              !optimistic.removedOfferKeys.includes(key) &&
              !isLoanPending(optimistic, id)
            );
          }).length === 0 ? (
            <p className="muted">
              No open offers yet. Create one from the Create offer tab.
            </p>
          ) : (
            <ul className="loan-list">
              {myOffers.map((item) => {
                const id = `cancel-${item.utxo.input.txHash}-${item.utxo.input.outputIndex}`;
                const key = offerKeyOf(
                  item.utxo.input.txHash,
                  item.utxo.input.outputIndex,
                );
                if (
                  optimistic.removedOfferKeys.includes(key) ||
                  isLoanPending(optimistic, id)
                ) {
                  return null;
                }
                return (
                  <li key={id} className="loan-row" data-testid="lender-offer">
                    <div>
                      <div className="loan-row-meta">
                        <LoanStateBadge state="open" />
                        <strong>{formatAda(item.datum.principalTotal)}</strong> @{" "}
                        <span className="k-rate">{formatApr(item.datum.rateBps)}</span>
                      </div>
                      <div className="muted">
                        <span className="k-term">{formatDuration(item.datum.durationMs)}</span>
                        {" · remaining "}
                        <span className="k-collateral">
                          {formatAda(item.datum.principalTotal)}
                        </span>
                        {" · min fill "}
                        <span className="k-collateral">
                          {formatAda(item.datum.minFill)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn danger"
                      disabled={!canTransact || busy !== null || pending !== null}
                      onClick={() => setPending({ kind: "cancel", id, item })}
                    >
                      Cancel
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
