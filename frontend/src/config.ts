import type { SettingsRef } from "kolatra-off-chain";

export type CardanoNetwork = "preview" | "preprod" | "mainnet";

export type AppConfig = {
  network: CardanoNetwork;
  networkId: 0 | 1;
  blockfrostProjectId: string;
  /** Full Blockfrost-compatible base URL, when not using project-id mode. */
  blockfrostApiUrl: string | null;
  settings: SettingsRef;
};

const NETWORKS: Record<CardanoNetwork, 0 | 1> = {
  preview: 0,
  preprod: 0,
  mainnet: 1,
};

function required(name: keyof ImportMetaEnv, value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    throw new Error(
      `Missing ${name}. Set it in frontend/.env.local (see .env.example) or Cloudflare build env.`,
    );
  }
  return trimmed;
}

/**
 * Public runtime config from `VITE_*` env. Defaults network to preprod.
 * Blockfrost project id is never committed — supply via local env or CF secrets.
 */
export function loadConfig(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
): AppConfig {
  const networkRaw = (env.VITE_CARDANO_NETWORK ?? "preprod").trim().toLowerCase();
  if (!(networkRaw in NETWORKS)) {
    throw new Error(
      `VITE_CARDANO_NETWORK must be preview|preprod|mainnet (got "${networkRaw}")`,
    );
  }
  const network = networkRaw as CardanoNetwork;
  const projectId = (env.VITE_BLOCKFROST_PROJECT_ID ?? "").trim();
  const apiUrl = (env.VITE_BLOCKFROST_API_URL ?? "").trim();
  if (!projectId && !apiUrl) {
    throw new Error(
      "Set VITE_BLOCKFROST_PROJECT_ID or VITE_BLOCKFROST_API_URL for chain reads.",
    );
  }

  return {
    network,
    networkId: NETWORKS[network],
    blockfrostProjectId: projectId,
    blockfrostApiUrl: apiUrl || null,
    settings: {
      policyId: required("VITE_SETTINGS_POLICY_ID", env.VITE_SETTINGS_POLICY_ID),
      tokenName: required(
        "VITE_SETTINGS_TOKEN_NAME",
        env.VITE_SETTINGS_TOKEN_NAME,
      ),
      address: required("VITE_SETTINGS_ADDRESS", env.VITE_SETTINGS_ADDRESS),
    },
  };
}

/** Soft read for UI banners — does not throw. */
export function configIssues(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
): string[] {
  try {
    loadConfig(env);
    return [];
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }
}
