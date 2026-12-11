import { useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  isTestCollateralAvailable,
  mintTestCollateral,
} from "../lib/mint-test-collateral";
import { formatWalletError } from "../lib/wallet-errors";

/**
 * Preprod-only helper: mint a one-signature test NFT into the connected wallet
 * (Lace recommended). Hidden on mainnet / preview.
 */
export function GetTestCollateral() {
  const { config, wallet, provider, canTransact, address } = useApp();
  const network = config?.network ?? "preprod";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okTx, setOkTx] = useState<string | null>(null);
  const [assetHint, setAssetHint] = useState<string | null>(null);

  if (!isTestCollateralAvailable(network)) {
    return null;
  }

  const onMint = async () => {
    if (!wallet || !provider || !canTransact) {
      setError("Connect Lace on Preprod to mint test collateral.");
      return;
    }
    setBusy(true);
    setError(null);
    setOkTx(null);
    setAssetHint(null);
    try {
      const result = await mintTestCollateral({
        wallet,
        provider,
        network,
      });
      setOkTx(result.txHash);
      setAssetHint(`${result.assetName} (policy ${result.policyId.slice(0, 12)}…)`);
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" data-testid="get-test-collateral">
      <header className="panel-head">
        <div>
          <h2>Get test collateral</h2>
          <p>
            Mint a preprod-only test NFT into your wallet (Lace recommended).
            Loan collateral is still tADA; this asset is for QA checks.
          </p>
        </div>
      </header>
      {!address ? (
        <p className="muted tip" data-testid="mint-connect-hint">
          Connect Lace on Preprod to enable <strong>Get test collateral</strong>.
        </p>
      ) : null}
      <div className="form-actions">
        <button
          type="button"
          className="btn primary"
          data-testid="mint-test-collateral"
          disabled={!canTransact || busy}
          onClick={() => void onMint()}
        >
          {busy ? "Waiting for Lace…" : "Get test collateral"}
        </button>
      </div>
      {error ? (
        <p className="banner error" role="alert">
          {error}
        </p>
      ) : null}
      {okTx ? (
        <p className="banner ok" role="status" data-testid="mint-result">
          Minted {assetHint ?? "test collateral"}:{" "}
          <a
            href={cardanoscanTxUrl(okTx, network)}
            target="_blank"
            rel="noreferrer"
          >
            View on Cardanoscan
          </a>
        </p>
      ) : null}
    </section>
  );
}
