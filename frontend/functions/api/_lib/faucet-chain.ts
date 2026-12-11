/**
 * Blockfrost helpers for faucet eligibility (address assets + key hashes).
 */

import {
  resolveUpstream,
  type ProxyEnv,
  type UpstreamConfig,
} from "../blockfrost/proxy-logic";
import { kolUnit, nftUnit, TEST_ASSETS_PUBLIC } from "./test-assets-public";

export type AddressKeys = {
  paymentKeyHash: string;
  stakeKeyHash: string | null;
};

/** Bech32 addr → payment (+ optional stake) key hashes via Mesh. */
export async function addressKeys(address: string): Promise<AddressKeys> {
  const { deserializeAddress } = await import("@meshsdk/core");
  const d = deserializeAddress(address);
  const paymentKeyHash = (d.pubKeyHash ?? "").trim();
  if (!/^[0-9a-f]{56}$/i.test(paymentKeyHash)) {
    throw new Error("Address has no payment key hash");
  }
  const stakeRaw = (d.stakeCredentialHash ?? "").trim();
  const stakeKeyHash = /^[0-9a-f]{56}$/i.test(stakeRaw) ? stakeRaw : null;
  return { paymentKeyHash: paymentKeyHash.toLowerCase(), stakeKeyHash };
}

async function upstreamFetch(
  upstream: UpstreamConfig,
  path: string,
): Promise<Response> {
  const url = `${upstream.baseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
  return fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...upstream.headers,
    },
  });
}

/** Sum `$KOL` units held at `address` under the faucet policy. */
export async function fetchKolBalance(
  env: ProxyEnv,
  address: string,
): Promise<bigint> {
  const upstream = resolveUpstream(env);
  if (!upstream) {
    throw new Error("Chain provider not configured");
  }
  const res = await upstreamFetch(
    upstream,
    `addresses/${encodeURIComponent(address)}/extended`,
  );
  if (res.status === 404) return 0n;
  if (!res.ok) {
    throw new Error(`Address lookup failed (${res.status})`);
  }
  const body = (await res.json()) as {
    amount?: Array<{ unit: string; quantity: string }>;
  };
  const unit = kolUnit();
  let total = 0n;
  for (const a of body.amount ?? []) {
    if (a.unit === unit) {
      total += BigInt(a.quantity);
    }
  }
  return total;
}

/** Which fixed demo NFTs the address already holds (by asset name). */
export async function fetchHeldDemoNfts(
  env: ProxyEnv,
  address: string,
): Promise<string[]> {
  const upstream = resolveUpstream(env);
  if (!upstream) {
    throw new Error("Chain provider not configured");
  }
  const res = await upstreamFetch(
    upstream,
    `addresses/${encodeURIComponent(address)}/extended`,
  );
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`Address lookup failed (${res.status})`);
  }
  const body = (await res.json()) as {
    amount?: Array<{ unit: string; quantity: string }>;
  };
  const held: string[] = [];
  const amounts = new Map(
    (body.amount ?? []).map((a) => [a.unit, BigInt(a.quantity)]),
  );
  for (const name of TEST_ASSETS_PUBLIC.demoNftNames) {
    const qty = amounts.get(nftUnit(name)) ?? 0n;
    if (qty > 0n) held.push(name);
  }
  return held;
}
