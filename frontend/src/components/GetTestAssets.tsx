import { stringToHex } from "@meshsdk/core";
import { useEffect, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  fetchFaucetEligibility,
  isTestAssetsAvailable,
  mintTestAssets,
  sharedTestAssetsPolicyId,
  type FaucetEligibilityResponse,
} from "../lib/mint-test-assets";
import { formatWalletError } from "../lib/wallet-errors";

const LAST_POLICY_KEY = "kolatra.preprodTestAssetsPolicy";

function formatRetry(ms: number | null | undefined): string {
  if (ms == null || ms <= 0) return "";
  const hours = Math.ceil(ms / (60 * 60 * 1000));
  if (hours <= 1) {
    const mins = Math.max(1, Math.ceil(ms / (60 * 1000)));
    return ` (~${mins} min left)`;
  }
  return ` (~${hours}h left)`;
}

/**
 * Preprod-only: faucet-gated mint of 1000 $KOL + missing demo NFTs.
 * Eligibility is checked via API before any wallet signing prompt.
 */
export function GetTestAssets() {
  const { config, wallet, provider, canTransact, address, afterSubmit } =
    useApp();
  const network = config?.network ?? "preprod";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okTx, setOkTx] = useState<string | null>(null);
  const [eligibility, setEligibility] =
    useState<FaucetEligibilityResponse | null>(null);
  // Always the live faucet policy — never a stale localStorage id (e.g. def683…).
  const faucetPolicy = sharedTestAssetsPolicyId();

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LAST_POLICY_KEY);
      if (stored && stored.toLowerCase() !== faucetPolicy.toLowerCase()) {
        localStorage.setItem(LAST_POLICY_KEY, faucetPolicy);
      }
    } catch {
      // ignore
    }
  }, [faucetPolicy]);

  useEffect(() => {
    if (!address || !isTestAssetsAvailable(network)) {
      setEligibility(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const result = await fetchFaucetEligibility(address);
        if (!cancelled) setEligibility(result);
      } catch (err) {
        if (!cancelled) {
          setEligibility({
            eligible: false,
            message: formatWalletError(err),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, network]);

  if (!isTestAssetsAvailable(network)) {
    return null;
  }

  const ineligible =
    Boolean(address) && eligibility != null && !eligibility.eligible;
  const ineligibleMessage =
    eligibility && !eligibility.eligible
      ? `${eligibility.message ?? "Not eligible for Get test assets."}${formatRetry(eligibility.retryAfterMs)}`
      : null;

  const onMint = async () => {
    if (!wallet || !provider || !canTransact) {
      setError("Connect Lace on Preprod to mint test assets.");
      return;
    }
    if (ineligible) {
      setError(ineligibleMessage);
      return;
    }
    setBusy(true);
    setError(null);
    setOkTx(null);
    try {
      // Re-check before building so we never prompt Lace when refused.
      const live = await fetchFaucetEligibility(
        await wallet.getChangeAddress(),
      );
      setEligibility(live);
      if (!live.eligible) {
        setError(
          `${live.message ?? "Not eligible."}${formatRetry(live.retryAfterMs)}`,
        );
        return;
      }

      const result = await mintTestAssets({
        wallet,
        provider,
        network,
      });
      setOkTx(result.txHash);
      setEligibility({
        eligible: false,
        reason: "cooldown",
        message: "Faucet cooldown: try again in ~24h.",
        retryAfterMs: 24 * 60 * 60 * 1000,
        kolBalance: result.kolQty.toString(),
      });
      try {
        // Always persist the canonical faucet policy (never a one-off mint id).
        localStorage.setItem(LAST_POLICY_KEY, faucetPolicy);
        localStorage.setItem(
          "kolatra.preprodTestKolHex",
          stringToHex(result.kolAssetName),
        );
        localStorage.setItem(
          "kolatra.preprodTestNftName",
          result.nftAssetNames[0] ?? "KolatraDemoNft1",
        );
        localStorage.setItem(
          "kolatra.preprodTestNftNames",
          JSON.stringify(result.nftAssetNames),
        );
      } catch {
        // ignore storage errors
      }
      void afterSubmit({ txHash: result.txHash, kind: "mint" });
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="secondary-strip" data-testid="get-test-assets">
      <div className="secondary-strip-row">
        <p className="muted tip" data-testid="mint-connect-hint">
          {address
            ? "Preprod-only: faucet mints 1000 $KOL + missing KolatraDemoNft1–3 (API co-sign, 24h cooldown)."
            : "Connect Lace on Preprod to enable Get test assets."}
        </p>
        <button
          type="button"
          className="btn ghost"
          data-testid="mint-test-assets"
          disabled={!canTransact || busy || ineligible}
          onClick={() => void onMint()}
        >
          {busy ? "Waiting for Lace…" : "Get test assets"}
        </button>
      </div>
      <p className="muted tip" data-testid="mint-policy-hint">
        Test assets policy: {faucetPolicy.slice(0, 12)}…
      </p>
      {ineligibleMessage ? (
        <p className="banner error" role="status" data-testid="mint-ineligible">
          {ineligibleMessage}
        </p>
      ) : null}
      {error && error !== ineligibleMessage ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}
      {okTx ? (
        <p className="banner ok" role="status" data-testid="mint-result">
          Minted:{" "}
          <a
            href={cardanoscanTxUrl(okTx, network)}
            target="_blank"
            rel="noreferrer"
          >
            View on Cardanoscan
          </a>
        </p>
      ) : null}
    </div>
  );
}
