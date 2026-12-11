import { useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { cardanoscanTxUrl } from "../lib/explorer";
import {
  isTestCollateralAvailable,
  mintTestCollateral,
} from "../lib/mint-test-collateral";
import { formatWalletError } from "../lib/wallet-errors";

/**
 * Preprod-only secondary control: mint a one-signature test NFT (Lace).
 * Compact footer-style strip — not a full panel.
 */
export function GetTestCollateral() {
  const { config, wallet, provider, canTransact, address, afterSubmit } =
    useApp();
  const network = config?.network ?? "preprod";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okTx, setOkTx] = useState<string | null>(null);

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
    try {
      const result = await mintTestCollateral({
        wallet,
        provider,
        network,
      });
      setOkTx(result.txHash);
      void afterSubmit({ txHash: result.txHash, kind: "mint" });
    } catch (err) {
      setError(formatWalletError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="secondary-strip" data-testid="get-test-collateral">
      <div className="secondary-strip-row">
        <p className="muted tip" data-testid="mint-connect-hint">
          {address
            ? "Optional QA mint (KolatraTestCollateral NFT — not loan ADA)."
            : "Connect Lace on Preprod to enable Get test collateral."}
        </p>
        <button
          type="button"
          className="btn ghost"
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
