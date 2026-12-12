import { existsSync, readFileSync, writeFileSync } from "node:fs";

import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { loadEnvFiles, OFF_CHAIN_ENV_FILES } from "./env-files.js";
import { chainTime, ProtocolSettings, type SettingsDeployment } from "./settings.js";

// Node-only helpers: reading configuration from the environment, persisting the
// Settings deployment, and wiring up a provider + wallet. Importing this in a
// browser bundle would pull in `node:fs` (via dotenv); frontends import the
// package root ("." → ./contract + ./settings), which already carries the
// bundled blueprint, and build their own BrowserWallet.

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

// Demeter's Blockfrost-compatible API, authenticated by the key in the hostname.
const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

// How this project reaches the chain. The choice is driven entirely by the
// shared ../.env, which is the cardano-init interface contract's connection
// seam — this code never names the tool that wrote it:
//
//   • INDEXER_URL set → a local devnet is up (e.g. Yaci DevKit). Use a
//     YaciProvider against its Blockfrost-compatible API; no API key is
//     needed, and the devnet's faucet (YACI_ADMIN_URL) can fund wallets.
//   • INDEXER_URL absent → Demeter's Blockfrost-compatible API, which needs
//     DEMETER_API_KEY.
export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string };

export type GiftCardEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

/** Read-only provider config (no wallet / mnemonic). */
export type ProviderEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  /** Which key source was selected (never the secret value). */
  keySource: "indexer" | "demeter" | "blockfrost";
};

export type EnvResult =
  | { ok: true; env: GiftCardEnv }
  | { ok: false; missing: string[] };

export type ProviderEnvResult =
  | { ok: true; env: ProviderEnv }
  | { ok: false; missing: string[] };

/**
 * Load a read-only chain provider from env files (no MNEMONIC).
 * Prefers INDEXER_URL, then DEMETER_API_KEY, then BLOCKFROST_PROJECT_ID.
 * Never logs or returns secret values.
 */
export function loadProviderEnv(
  envFiles: readonly string[] = OFF_CHAIN_ENV_FILES,
): ProviderEnvResult {
  loadEnvFiles(envFiles);

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) {
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  }

  let provider: ProviderConfig;
  let keySource: ProviderEnv["keySource"];
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = {
      kind: "yaci",
      url: indexerUrl,
      adminUrl: adminUrl || undefined,
    };
    keySource = "indexer";
  } else {
    const demeterKey = (process.env.DEMETER_API_KEY ?? "").trim();
    const blockfrostId = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
    if (demeterKey) {
      provider = {
        kind: "blockfrost",
        url: demeterUrl(network in NETWORK_IDS ? network : "preprod", demeterKey),
      };
      keySource = "demeter";
    } else if (blockfrostId) {
      // Mesh BlockfrostProvider accepts a project id (not a URL).
      provider = { kind: "blockfrost", url: blockfrostId };
      keySource = "blockfrost";
    } else {
      missing.push(
        "DEMETER_API_KEY or BLOCKFROST_PROJECT_ID (or INDEXER_URL for a local devnet)",
      );
      provider = { kind: "blockfrost", url: "" };
      keySource = "demeter";
    }
  }

  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    env: {
      network,
      networkId: NETWORK_IDS[network],
      provider,
      keySource,
    },
  };
}

/**
 * Load configuration from the environment. Reads dotenv files via
 * {@link loadEnvFiles} (root `.env` → root `.env.local` → `off-chain/.env.local`
 * → `off-chain/.env`). Empty example placeholders are ignored; later non-empty
 * file values win; pre-set `process.env` wins over files.
 *
 * Connecting to a local devnet (INDEXER_URL set): requires MNEMONIC.
 * Connecting to Demeter/Blockfrost (INDEXER_URL absent): requires a provider
 * key and MNEMONIC. CARDANO_NETWORK is optional (preview | preprod | mainnet;
 * default preprod).
 */
export function loadEnv(
  envFiles: readonly string[] = OFF_CHAIN_ENV_FILES,
): EnvResult {
  const providerEnv = loadProviderEnv(envFiles);
  const mnemonicRaw = (process.env.MNEMONIC ?? "").trim();
  const missing = providerEnv.ok ? [] : [...providerEnv.missing];
  if (!mnemonicRaw) missing.push("MNEMONIC");
  if (missing.length > 0 || !providerEnv.ok) {
    return { ok: false, missing };
  }

  return {
    ok: true,
    env: {
      network: providerEnv.env.network,
      networkId: providerEnv.env.networkId,
      provider: providerEnv.env.provider,
      mnemonic: mnemonicRaw.split(/\s+/),
    },
  };
}

/**
 * Avoid malformed Blockfrost paths `txs/<hash>:<index>` (400/404) used by some
 * outref lookups. Prefer `txs/<hash>/utxos` + index; keep Yaci untouched.
 */
function hardenBlockfrostProvider(provider: BlockfrostProvider): BlockfrostProvider {
  const originalGet = provider.get.bind(provider);
  const originalFetchUTxOs = provider.fetchUTxOs.bind(provider);
  const malformed = /^\/?txs\/([0-9a-fA-F]{64}):(\d+)(?:\/.*)?$/i;
  const hashIndex = /^([0-9a-fA-F]{64}):(\d+)$/i;

  provider.get = (async (url: string) => {
    const m = malformed.exec(url.replace(/^\/+/, "").trim());
    if (m) return originalGet(`txs/${m[1]!.toLowerCase()}/utxos`);
    return originalGet(url);
  }) as BlockfrostProvider["get"];

  provider.fetchUTxOs = (async (hash: string, index?: number) => {
    const embedded = hashIndex.exec(hash.trim());
    if (embedded) {
      return originalFetchUTxOs(
        embedded[1]!.toLowerCase(),
        index ?? Number(embedded[2]),
      );
    }
    return originalFetchUTxOs(hash, index);
  }) as BlockfrostProvider["fetchUTxOs"];

  return provider;
}

/** Construct the chain provider described by the resolved environment. */
export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    // Two-arg form wires up the faucet/topup admin API when available.
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  // A URL (not a project id) selects Mesh's custom-endpoint mode.
  return hardenBlockfrostProvider(new BlockfrostProvider(config.url));
}

/**
 * Slot length (ms) for a Yaci `customNetwork`. Prefer an explicit env pin
 * (`YACI_SLOT_LENGTH_MS`) from the harness that started the node: Yaci Store's
 * `/genesis` often lies with `slot_length: 1`, and tip times are whole seconds,
 * so a raw tip/genesis quotient jitters on sub-second nodes and drifts Mesh
 * validity ranges until propose/apply is REJECTED.
 */
export function resolveYaciSlotLengthMs(input: {
  envMs?: number;
  genesisSlotLengthSec?: number;
  systemStartSec?: number;
  tipTimeSec?: number;
  tipSlot?: number;
}): number {
  const envMs = input.envMs;
  if (envMs !== undefined && Number.isFinite(envMs) && envMs > 0) {
    return Math.max(1, Math.round(envMs));
  }

  let slotLengthMs = 1000;
  if (
    input.genesisSlotLengthSec !== undefined &&
    Number.isFinite(input.genesisSlotLengthSec) &&
    input.genesisSlotLengthSec > 0
  ) {
    slotLengthMs = input.genesisSlotLengthSec * 1000;
  }

  const { systemStartSec, tipTimeSec, tipSlot } = input;
  if (
    systemStartSec !== undefined &&
    tipTimeSec !== undefined &&
    tipSlot !== undefined &&
    tipSlot > 0 &&
    tipTimeSec > systemStartSec
  ) {
    const measuredSec = (tipTimeSec - systemStartSec) / tipSlot;
    if (measuredSec > 0) {
      // Snap to 100 ms so whole-second tip timestamps cannot leave Mesh a few
      // ms/slot short of the forging clock (which puts invalidBefore in the future).
      slotLengthMs = Math.round(measuredSec * 10) / 10 * 1000;
    }
  }

  return Math.max(1, Math.round(slotLengthMs));
}

/**
 * The network to build for. A public network is known by name. A local
 * devnet is described as a `customNetwork` with its own slot clock (it
 * restarts with a new genesis): its slot length and epoch length from the
 * indexer's `/genesis` when it serves one (else 1 s slots), and its start from
 * the latest block's time and slot.
 */
export async function resolveNetwork(
  env: GiftCardEnv,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let genesisSlotLengthSec: number | undefined;
  let epochLength = 432000;
  let magic: number | undefined;
  let systemStartSec: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) genesisSlotLengthSec = Number(genesis.slot_length);
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
    if (Number.isFinite(Number(genesis?.system_start))) {
      systemStartSec = Number(genesis.system_start);
    }
  } catch {
    // No genesis endpoint (Yaci Store): keep the devnet default of 1 s slots.
  }
  const block = await provider.get("blocks/latest");
  const tipSlot = Number(block?.slot);
  const tipTimeSec = Number(block?.time);
  if (!Number.isFinite(tipSlot) || !Number.isFinite(tipTimeSec)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  const envMs = Number(process.env.YACI_SLOT_LENGTH_MS);
  const slotLengthMs = resolveYaciSlotLengthMs({
    envMs: Number.isFinite(envMs) && envMs > 0 ? envMs : undefined,
    genesisSlotLengthSec,
    systemStartSec,
    tipTimeSec,
    tipSlot,
  });
  // Prefer genesis system_start when the slot length is known/pinned. Fitting
  // systemStart from a whole-second tip time makes Mesh map "now" onto a slot
  // ahead of the forging tip, so validity-bounded txs (Settings apply) are
  // REJECTED. Tip-fitting remains the fallback when genesis has no start.
  const systemStart =
    systemStartSec !== undefined
      ? systemStartSec * 1000
      : tipTimeSec * 1000 - tipSlot * slotLengthMs;
  return customNetwork({
    name: "devnet",
    magic,
    systemStart,
    slotLengthMs,
    epochLength,
  });
}

/**
 * Where the Settings deployment is persisted. It names public chain data (a
 * seed UTxO and a key hash), so committing it is safe; it is per network, and
 * a reset devnet needs a fresh `just settings-init`.
 */
export const DEPLOYMENT_FILE = "settings.json";

export function loadDeployment(path = DEPLOYMENT_FILE): SettingsDeployment | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as SettingsDeployment;
}

export function saveDeployment(
  deployment: SettingsDeployment,
  path = DEPLOYMENT_FILE,
): void {
  writeFileSync(path, `${JSON.stringify(deployment, null, 2)}\n`);
}

/**
 * Wire up a provider (Yaci devnet or Demeter, per the environment) and a
 * mnemonic-backed MeshWallet. The wallet is initialized and ready to use.
 */
export async function createWalletFromEnv(env: GiftCardEnv): Promise<{
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  // The wallet and the contracts share this one provider object on purpose:
  // MeshWallet reads its UTxOs through the provider's shared cache (kept for
  // 10 s), and a submit clears that cache, so the next build sees the UTxOs
  // the last one spent as gone.
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();
  return { wallet, provider };
}

/**
 * Wire up the provider, the wallet, and the Settings instance in `deployment`.
 */
export async function createSettingsFromEnv(options: {
  env: GiftCardEnv;
  deployment: SettingsDeployment;
}): Promise<{
  settings: ProtocolSettings;
  wallet: MeshWallet;
  provider: ChainProvider;
  network: NetworkInput;
}> {
  const { env, deployment } = options;
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const settings = new ProtocolSettings({ provider, wallet, network, deployment });
  return { settings, wallet, provider, network };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until a submitted tx is on chain (its outputs are queryable). Indexers
 * return 404 for a not-yet-included tx, so errors are retried. With `address`,
 * also wait until that address lists the tx's outputs: a public indexer can
 * serve a tx before its address index catches up, and the next command would
 * see a stale wallet.
 */
export async function waitForTx(
  provider: ChainProvider,
  txHash: string,
  address?: string,
  timeoutMs = 180_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (
        (await provider.fetchUTxOs(txHash)).length > 0 &&
        (address === undefined ||
          (await provider.fetchAddressUTxOs(address)).some((u) => u.input.txHash === txHash))
      )
        return;
    } catch {
      // not indexed yet
    }
    await wait(2000);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

/**
 * Wait until the chain (its latest block) reaches `time` (POSIX ms), so a
 * validity range starting there is accepted.
 */
export async function waitUntil(
  provider: ChainProvider,
  time: number,
  timeoutMs = 600_000,
): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await wait(ms);
  const deadline = Date.now() + timeoutMs;
  while ((await chainTime(provider)) < time) {
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await wait(2000);
  }
}

/**
 * On a local Yaci devnet, fund an address from the built-in faucet so a fresh
 * wallet has something to spend. No-op on Demeter (use a pre-funded wallet
 * there). Requires YACI_ADMIN_URL to have been published to ../.env by the
 * devnet's `just dev`.
 *
 * `ada` is the amount in **ADA** (Yaci's topup unit), not lovelace.
 */
export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
