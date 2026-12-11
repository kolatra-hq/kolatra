/**
 * Chain-sourced UTxOs via the Blockfrost-compatible proxy.
 * CIP-30/Lace can retain spent outputs; header balance and coin selection
 * must use on-chain unspent state (never trust wallet alone).
 */

import type { UTxO } from "@meshsdk/core";

export type ChainAmount = { unit: string; quantity: string };

export type ChainUtxo = {
  input: { txHash: string; outputIndex: number };
  output: { address: string; amount: ChainAmount[] };
};

export type BlockfrostAddressUtxo = {
  tx_hash: string;
  output_index: number;
  address: string;
  amount: ChainAmount[];
};

export function utxoKey(txHash: string, outputIndex: number): string {
  return `${txHash}#${outputIndex}`;
}

export function chainUtxoKeys(utxos: Array<{ input: { txHash: string; outputIndex: number } }>): Set<string> {
  return new Set(utxos.map((u) => utxoKey(u.input.txHash, u.input.outputIndex)));
}

/** Drop wallet UTxOs that are not present in the on-chain unspent set. */
export function filterUtxosAgainstChain<
  T extends { input: { txHash: string; outputIndex: number } },
>(walletUtxos: T[], chainKeys: Set<string>): T[] {
  return walletUtxos.filter((u) =>
    chainKeys.has(utxoKey(u.input.txHash, u.input.outputIndex)),
  );
}

export function lovelaceFromChainUtxos(
  utxos: Array<{ output: { amount: ChainAmount[] } }>,
): bigint {
  let total = 0n;
  for (const u of utxos) {
    for (const a of u.output.amount) {
      if (a.unit === "lovelace" || a.unit === "") {
        try {
          total += BigInt(a.quantity);
        } catch {
          // ignore
        }
      }
    }
  }
  return total;
}

export function blockfrostToChainUtxo(row: BlockfrostAddressUtxo): ChainUtxo {
  return {
    input: { txHash: row.tx_hash, outputIndex: row.output_index },
    output: {
      address: row.address,
      amount: row.amount.map((a) => ({
        unit: a.unit,
        quantity: String(a.quantity),
      })),
    },
  };
}

export function chainToMeshUtxo(u: ChainUtxo): UTxO {
  return {
    input: { txHash: u.input.txHash, outputIndex: u.input.outputIndex },
    output: {
      address: u.output.address,
      amount: u.output.amount.map((a) => ({
        unit: a.unit,
        quantity: a.quantity,
      })),
    },
  };
}

type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

const DEFAULT_PAGE_SIZE = 100;

/**
 * GET `/api/blockfrost/.../utxos` with `?fresh=1` (cache bypass), paginated.
 * `pathPrefix` e.g. `addresses/{addr}` or `accounts/{stake}`.
 */
export async function fetchProxyUtxos(
  pathPrefix: string,
  opts?: { fresh?: boolean; fetchImpl?: FetchLike; signal?: AbortSignal },
): Promise<ChainUtxo[]> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const fresh = opts?.fresh !== false;
  const out: ChainUtxo[] = [];
  let page = 1;
  for (;;) {
    const qs = new URLSearchParams({
      count: String(DEFAULT_PAGE_SIZE),
      page: String(page),
      order: "asc",
    });
    if (fresh) qs.set("fresh", "1");
    const url = `/api/blockfrost/${pathPrefix.replace(/^\/+/, "")}/utxos?${qs}`;
    const headers: Record<string, string> = { accept: "application/json" };
    if (fresh) {
      headers["Cache-Control"] = "no-cache";
      headers.Pragma = "no-cache";
    }
    const res = await fetchImpl(url, {
      method: "GET",
      headers,
      cache: fresh ? "no-store" : "default",
      signal: opts?.signal,
    });
    if (res.status === 404) break;
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw Object.assign(
        new Error(`Chain UTxO fetch failed (${res.status}): ${text.slice(0, 120)}`),
        { status: res.status },
      );
    }
    const rows = (await res.json()) as BlockfrostAddressUtxo[];
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const row of rows) out.push(blockfrostToChainUtxo(row));
    if (rows.length < DEFAULT_PAGE_SIZE) break;
    page += 1;
  }
  return out;
}

type WalletAddresses = {
  getChangeAddress: () => Promise<string>;
  getRewardAddresses?: () => Promise<string[]>;
  getUsedAddresses?: () => Promise<string[]>;
};

/**
 * Prefer stake-account UTxOs (matches Lace total); fall back to payment /
 * used addresses. Always uses proxy `?fresh=1` by default.
 */
export async function fetchChainUtxosForWallet(
  wallet: WalletAddresses,
  opts?: { fresh?: boolean; fetchImpl?: FetchLike; signal?: AbortSignal },
): Promise<ChainUtxo[]> {
  const fresh = opts?.fresh !== false;
  const fetchImpl = opts?.fetchImpl;
  const signal = opts?.signal;

  try {
    const rewards = await wallet.getRewardAddresses?.();
    const stake = rewards?.[0];
    if (stake) {
      const account = await fetchProxyUtxos(`accounts/${stake}`, {
        fresh,
        fetchImpl,
        signal,
      });
      if (account.length > 0) return account;
    }
  } catch {
    // fall through to payment addresses
  }

  const addresses = new Set<string>();
  try {
    addresses.add(await wallet.getChangeAddress());
  } catch {
    // ignore
  }
  try {
    const used = await wallet.getUsedAddresses?.();
    for (const a of used ?? []) addresses.add(a);
  } catch {
    // ignore
  }

  const merged = new Map<string, ChainUtxo>();
  for (const addr of addresses) {
    try {
      const rows = await fetchProxyUtxos(`addresses/${addr}`, {
        fresh,
        fetchImpl,
        signal,
      });
      for (const u of rows) {
        merged.set(utxoKey(u.input.txHash, u.input.outputIndex), u);
      }
    } catch {
      // continue other addresses
    }
  }
  return [...merged.values()];
}

/**
 * Header lovelace: sum on-chain UTxOs. Never use CIP-30 alone.
 * Returns null when chain is unreachable (caller keeps last known).
 */
export async function readChainLovelace(
  wallet: WalletAddresses,
  opts?: { fresh?: boolean; fetchImpl?: FetchLike },
): Promise<bigint | null> {
  try {
    const utxos = await fetchChainUtxosForWallet(wallet, opts);
    return lovelaceFromChainUtxos(utxos);
  } catch {
    return null;
  }
}

type WalletWithUtxos = WalletAddresses & {
  getUtxos: () => Promise<UTxO[]>;
};

/**
 * Proxy wallet so Mesh coin selection (`getUtxos`) only sees on-chain unspent.
 */
export function wrapWalletChainUtxos<T extends WalletWithUtxos>(
  wallet: T,
  opts?: { fresh?: boolean; fetchImpl?: FetchLike },
): T {
  const getUtxos = async (): Promise<UTxO[]> => {
    const [walletUtxos, chain] = await Promise.all([
      wallet.getUtxos(),
      fetchChainUtxosForWallet(wallet, opts),
    ]);
    const keys = chainUtxoKeys(chain);
    return filterUtxosAgainstChain(walletUtxos, keys);
  };
  return new Proxy(wallet, {
    get(target, prop, receiver) {
      if (prop === "getUtxos") return getUtxos;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as T;
}
