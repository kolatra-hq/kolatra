import { existsSync, readFileSync } from "node:fs";

import { parse as parseDotenv } from "dotenv";

/**
 * Ordered dotenv paths for off-chain (cwd = off-chain/).
 * Committed root `.env` first, then secrets. Later non-empty values win so
 * `off-chain/.env` (Jowy-LP) still overrides a partial root `.env.local`.
 */
export const OFF_CHAIN_ENV_FILES = [
  "../.env",
  "../.env.local",
  ".env.local",
  ".env",
] as const;

/**
 * Load dotenv files into `env` without printing values.
 *
 * Rules:
 * - Empty values are ignored (so a copied `.env.example` does not blank secrets).
 * - Non-empty keys already present in `env` before this call are preserved
 *   (operator / CI process.env wins).
 * - Among file-sourced keys, later files win.
 */
export function loadEnvFiles(
  envFiles: readonly string[] = OFF_CHAIN_ENV_FILES,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const preset = new Set(
    Object.keys(env).filter((k) => (env[k] ?? "").trim().length > 0),
  );
  const touched = new Set<string>();
  const loaded: string[] = [];

  for (const path of envFiles) {
    if (!existsSync(path)) continue;
    const parsed = parseDotenv(readFileSync(path));
    for (const [key, raw] of Object.entries(parsed)) {
      const value = String(raw ?? "").trim();
      if (!value) continue;
      if (preset.has(key) && !touched.has(key)) continue;
      env[key] = value;
      touched.add(key);
    }
    loaded.push(path);
  }

  return loaded;
}
