/// <reference path="../../types.d.ts" />
import type { ProxyEnv } from "../blockfrost/proxy-logic";
import {
  addressKeys,
  fetchHeldDemoNfts,
  fetchKolBalance,
  InvalidFaucetAddressError,
} from "../_lib/faucet-chain";
import {
  evaluateFaucetEligibility,
  latestMintMs,
} from "../_lib/faucet-eligibility";
import {
  getCfDefaultCache,
  readLastMintMs,
  writeLastMintMs,
  type FaucetStoreEnv,
} from "../_lib/faucet-store";
import { TEST_ASSETS_PUBLIC } from "../_lib/test-assets-public";

type Env = ProxyEnv &
  FaucetStoreEnv & {
    FAUCET_MNEMONIC?: string;
  };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

type CosignBody = {
  address?: string;
  unsignedTx?: string;
};

/**
 * POST /api/test-assets/cosign
 * Body: { address, unsignedTx }
 * Co-signs a faucet-gated mint when eligibility passes.
 * Never returns the faucet mnemonic.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const mnemonic = (context.env.FAUCET_MNEMONIC ?? "").trim();
  if (!mnemonic) {
    return json({ error: "Faucet cosign is not configured" }, 503);
  }

  let body: CosignBody;
  try {
    body = (await context.request.json()) as CosignBody;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const address = (body.address ?? "").trim();
  const unsignedTx = (body.unsignedTx ?? "").trim();
  if (!address.startsWith("addr") || !unsignedTx) {
    return json({ error: "address and unsignedTx are required" }, 400);
  }

  try {
    const keys = await addressKeys(address);
    const cache = getCfDefaultCache();

    const [kolBalance, last, heldNfts] = await Promise.all([
      fetchKolBalance(context.env, address),
      readLastMintMs(
        context.env,
        keys.paymentKeyHash,
        keys.stakeKeyHash,
        cache,
      ),
      fetchHeldDemoNfts(context.env, address),
    ]);

    const eligibility = evaluateFaucetEligibility({
      nowMs: Date.now(),
      lastMintMs: latestMintMs(last.payment, last.stake),
      kolBalance,
    });

    if (!eligibility.eligible) {
      return json(
        {
          error: eligibility.message,
          reason: eligibility.reason,
          retryAfterMs: eligibility.retryAfterMs,
          eligible: false,
        },
        403,
      );
    }

    const { MeshWallet } = await import("@meshsdk/core");
    const words = mnemonic.split(/\s+/).filter(Boolean);
    if (words.length < 12) {
      return json({ error: "Faucet cosign is misconfigured" }, 503);
    }

    const wallet = new MeshWallet({
      networkId: 0,
      key: { type: "mnemonic", words },
    });
    await wallet.init();

    const faucetAddr = await wallet.getChangeAddress();
    const { resolvePaymentKeyHash } = await import("@meshsdk/core");
    const faucetVkh = resolvePaymentKeyHash(faucetAddr).toLowerCase();
    if (faucetVkh !== TEST_ASSETS_PUBLIC.faucetKeyHash) {
      return json(
        {
          error:
            "Faucet key does not match the published test-assets policy — check FAUCET_MNEMONIC",
        },
        503,
      );
    }

    const partialSigned = await wallet.signTx(unsignedTx, true);

    const mintedAt = Date.now();
    await writeLastMintMs(
      context.env,
      keys.paymentKeyHash,
      keys.stakeKeyHash,
      mintedAt,
      cache,
    );

    const missingNfts = TEST_ASSETS_PUBLIC.demoNftNames.filter(
      (n) => !heldNfts.includes(n),
    );

    return json({
      ok: true,
      signedTx: partialSigned,
      policyId: TEST_ASSETS_PUBLIC.policyId,
      mintKol: TEST_ASSETS_PUBLIC.kolQty.toString(),
      mintNfts: missingNfts,
      mintedAt,
    });
  } catch (err) {
    if (err instanceof InvalidFaucetAddressError) {
      return json({ error: err.message }, 400);
    }
    const message = err instanceof Error ? err.message : "Cosign failed";
    // Never echo mnemonic material.
    if (/mnemonic|private|seed/i.test(message)) {
      return json({ error: "Cosign failed" }, 500);
    }
    if (/address|bech32|deserialize|payment key/i.test(message)) {
      return json({ error: message }, 400);
    }
    return json({ error: message }, 500);
  }
};
