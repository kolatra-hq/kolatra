import type { HistoryEvent } from "./history";
import { PREPROD_LOAN_DEFAULTS } from "./preprod-deployment";

/**
 * sessionStorage + in-memory cache for public History pages.
 * v2: keyed only by the current loan script hash; empty snapshots never persist.
 */
const MEMORY = new Map<string, HistoryCacheEntry>();
const STORAGE_PREFIX = "kolatra.history.v2:";
/** Drop any prior History cache prefixes (v1 and unversioned experiments). */
const LEGACY_PREFIXES = ["kolatra.history.v1:", "kolatra.history:"] as const;

/** Current preprod loan script — only this key may persist. */
export const HISTORY_CACHE_SCRIPT_HASH =
  PREPROD_LOAN_DEFAULTS.scriptHash.toLowerCase();

export type HistoryCacheEntry = {
  events: HistoryEvent[];
  fetchedAt: number;
  exhausted: boolean;
};

function storageKey(scriptHash: string): string {
  return `${STORAGE_PREFIX}${scriptHash.toLowerCase()}`;
}

let legacyPurged = false;

/** Remove legacy / mismatched History keys once per page session. */
export function purgeStaleHistoryCacheKeys(
  expectedHash: string = HISTORY_CACHE_SCRIPT_HASH,
): void {
  if (legacyPurged) return;
  legacyPurged = true;
  const expected = expectedHash.toLowerCase();
  const keep = storageKey(expected);
  try {
    if (typeof sessionStorage === "undefined") return;
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (!k) continue;
      const isLegacy = LEGACY_PREFIXES.some((p) => k.startsWith(p));
      const isCurrentPrefix = k.startsWith(STORAGE_PREFIX);
      if (isLegacy || (isCurrentPrefix && k !== keep)) {
        keys.push(k);
      }
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
  for (const k of [...MEMORY.keys()]) {
    if (k !== keep) MEMORY.delete(k);
  }
}

function revive(raw: unknown): HistoryCacheEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.events) || typeof o.fetchedAt !== "number") return null;
  if (o.events.length === 0) return null;
  const events = o.events.map((e) => {
    const row = e as HistoryEvent;
    return {
      ...row,
      principal:
        row.principal != null ? BigInt(String(row.principal)) : null,
      rateBps: row.rateBps != null ? BigInt(String(row.rateBps)) : null,
      durationMs:
        row.durationMs != null ? BigInt(String(row.durationMs)) : null,
      collateral:
        row.collateral != null ? BigInt(String(row.collateral)) : null,
      collateralName:
        typeof (row as { collateralName?: unknown }).collateralName === "string"
          ? (row as { collateralName: string }).collateralName
          : null,
      collateralPolicy:
        typeof (row as { collateralPolicy?: unknown }).collateralPolicy ===
        "string"
          ? (row as { collateralPolicy: string }).collateralPolicy
          : null,
    } satisfies HistoryEvent;
  });
  return {
    events,
    fetchedAt: o.fetchedAt,
    exhausted: Boolean(o.exhausted),
  };
}

function serialize(entry: HistoryCacheEntry): string {
  return JSON.stringify({
    fetchedAt: entry.fetchedAt,
    exhausted: entry.exhausted,
    events: entry.events.map((e) => ({
      ...e,
      principal: e.principal != null ? e.principal.toString() : null,
      rateBps: e.rateBps != null ? e.rateBps.toString() : null,
      durationMs: e.durationMs != null ? e.durationMs.toString() : null,
      collateral: e.collateral != null ? e.collateral.toString() : null,
      collateralName: e.collateralName,
      collateralPolicy: e.collateralPolicy,
    })),
  });
}

export function loadHistoryCache(scriptHash: string): HistoryCacheEntry | null {
  purgeStaleHistoryCacheKeys();
  const normalized = scriptHash.toLowerCase();
  // Refuse foreign script hashes (v2 empty / wrong deployment keys).
  if (normalized !== HISTORY_CACHE_SCRIPT_HASH) {
    return null;
  }
  const key = storageKey(normalized);
  const mem = MEMORY.get(key);
  if (mem) {
    if (mem.events.length === 0) {
      MEMORY.delete(key);
      return null;
    }
    return mem;
  }
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const entry = revive(JSON.parse(raw) as unknown);
    if (!entry) {
      sessionStorage.removeItem(key);
      return null;
    }
    MEMORY.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function saveHistoryCache(
  scriptHash: string,
  entry: HistoryCacheEntry,
): void {
  purgeStaleHistoryCacheKeys();
  const normalized = scriptHash.toLowerCase();
  if (normalized !== HISTORY_CACHE_SCRIPT_HASH) {
    return;
  }
  const key = storageKey(normalized);
  // Never persist an empty snapshot — it poisons Refresh after the first claim.
  if (!entry.events.length) {
    MEMORY.delete(key);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
    return;
  }
  MEMORY.set(key, entry);
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(key, serialize(entry));
    }
  } catch {
    // Quota / private mode — memory still holds the page.
  }
}

/** Test helper. */
export function clearHistoryCacheForTests(): void {
  MEMORY.clear();
  legacyPurged = false;
  try {
    if (typeof sessionStorage === "undefined") return;
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (
        k &&
        (k.startsWith(STORAGE_PREFIX) ||
          LEGACY_PREFIXES.some((p) => k.startsWith(p)))
      ) {
        keys.push(k);
      }
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
}
