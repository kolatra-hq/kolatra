/// <reference path="../../types.d.ts" />
import type { ProxyEnv } from "../blockfrost/proxy-logic";
import {
  addressKeys,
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
  type FaucetStoreEnv,
} from "../_lib/faucet-store";
import { TEST_ASSETS_PUBLIC } from "../_lib/test-assets-public";

type Env = ProxyEnv & FaucetStoreEnv;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * GET /api/test-assets/eligibility?address=addr_test1…
 * Returns whether Get test assets may proceed (no wallet signing).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const address = (url.searchParams.get("address") ?? "").trim();
  if (!address.startsWith("addr")) {
    return json({ error: "Missing or invalid address" }, 400);
  }

  try {
    const keys = await addressKeys(address);
    const cache = getCfDefaultCache();

    const [kolBalance, last] = await Promise.all([
      fetchKolBalance(context.env, address),
      readLastMintMs(
        context.env,
        keys.paymentKeyHash,
        keys.stakeKeyHash,
        cache,
      ),
    ]);

    const result = evaluateFaucetEligibility({
      nowMs: Date.now(),
      lastMintMs: latestMintMs(last.payment, last.stake),
      kolBalance,
    });

    return json({
      ...result,
      policyId: TEST_ASSETS_PUBLIC.policyId,
      faucetKeyHash: TEST_ASSETS_PUBLIC.faucetKeyHash,
      paymentKeyHash: keys.paymentKeyHash,
      stakeKeyHash: keys.stakeKeyHash,
    });
  } catch (err) {
    if (err instanceof InvalidFaucetAddressError) {
      return json({ error: err.message }, 400);
    }
    const message =
      err instanceof Error ? err.message : "Eligibility check failed";
    // Treat address-shape failures as client errors (not provider 500s).
    if (/address|bech32|deserialize|payment key/i.test(message)) {
      return json({ error: message }, 400);
    }
    return json({ error: message }, 500);
  }
};
