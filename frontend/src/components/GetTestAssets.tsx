import { stringToHex } from "@meshsdk/core";
import { useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  isTestAssetsAvailable,
  mintTestAssets,
} from "../lib/mint-test-assets";
import { formatWalletError } from "../lib/wallet-errors";

const LAST_POLICY_KEY = "kolatra.preprodTestAssetsPolicy";

/**
 * Preprod-only: mint 1000 $KOL + three fixed demo NFTs under the shared
 * always-true policy (Lace). Same policy id as market seed offers.
 */
export function GetTestAssets() {
  const { config, wallet, provider, canTransact, address, afterSubmit } =
    useApp();
  const network = config?.network ?? "preprod";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okTx, setOkTx] = useState<string | null>(null);
  const [lastPolicy, setLastPolicy] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_POLICY_KEY);
    } catch {
      return null;
    }
  });

  if (!isTestAssetsAvailable(network)) {
    return null;
  }

  const onMint = async () => {
    if (!wallet || !provider || !canTransact) {
      setError("Connect Lace on Preprod to mint test assets.");
      return;
    }
    setBusy(true);
    setError(null);
    setOkTx(null);
    try {
      const result = await mintTestAssets({
        wallet,
        provider,
        network,
      });
      setOkTx(result.txHash);
      setLastPolicy(result.policyId);
      try {
        localStorage.setItem(LAST_POLICY_KEY, result.policyId);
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
            ? "Preprod-only: mint 1000 $KOL + KolatraDemoNft1–3 (shared policy) for market collateral."
            : "Connect Lace on Preprod to enable Get test assets."}
        </p>
        <button
          type="button"
          className="btn ghost"
          data-testid="mint-test-assets"
          disabled={!canTransact || busy}
          onClick={() => void onMint()}
        >
          {busy ? "Waiting for Lace…" : "Get test assets"}
        </button>
      </div>
      {lastPolicy ? (
        <p className="muted tip" data-testid="mint-policy-hint">
          Last test policy: {lastPolicy.slice(0, 12)}…
        </p>
      ) : null}
      {error ? (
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
