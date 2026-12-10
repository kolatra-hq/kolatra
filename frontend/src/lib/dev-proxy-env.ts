/**
 * Shared helpers for local Vite `/api/blockfrost` proxy resolution.
 * Used by vite.config.ts and unit tests (no secrets printed).
 */

export type ProxyTarget = {
  target: string;
  headers: Record<string, string>;
  kind: "demeter" | "blockfrost";
};

/**
 * Prefer Demeter (cardano-init) when DEMETER_API_KEY is set; otherwise Blockfrost
 * project id. Keys stay server-side (never VITE_).
 */
export function resolveProxy(env: Record<string, string>): ProxyTarget | null {
  const networkRaw = (
    env.BLOCKFROST_NETWORK ??
    env.VITE_CARDANO_NETWORK ??
    env.CARDANO_NETWORK ??
    "preprod"
  )
    .trim()
    .toLowerCase();
  const network =
    networkRaw === "preview" || networkRaw === "preprod" || networkRaw === "mainnet"
      ? networkRaw
      : "preprod";

  const demeterKey = (env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    return {
      target: `https://${demeterKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`,
      headers: {},
      kind: "demeter",
    };
  }

  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (projectId) {
    return {
      target: `https://cardano-${network}.blockfrost.io/api/v0`,
      headers: { project_id: projectId },
      kind: "blockfrost",
    };
  }

  return null;
}

/** Merge env records; later argument wins on conflicts. */
export function mergeEnvRecords(
  earlier: Record<string, string>,
  later: Record<string, string>,
): Record<string, string> {
  return { ...earlier, ...later };
}
