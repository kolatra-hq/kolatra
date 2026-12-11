/**
 * Optional GA4 (gtag) with Consent Mode v2 defaults denied.
 * Loads the Google tag only after explicit Accept when VITE_GA_MEASUREMENT_ID is set.
 * Never send wallet addresses, tx hashes, or amounts.
 */

export const GA_CONSENT_STORAGE_KEY = "kolatra.analytics.consent";

export type ConsentChoice = "granted" | "denied";
export type ConsentState = "unknown" | ConsentChoice;

export const ANALYTICS_EVENTS = {
  wallet_connected: "wallet_connected",
  offer_created: "offer_created",
  borrow_submitted: "borrow_submitted",
  repay_submitted: "repay_submitted",
} as const;

export type AnalyticsEventName =
  (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS];

const FORBIDDEN_PARAM_KEYS = new Set([
  "address",
  "wallet",
  "wallet_address",
  "change_address",
  "tx",
  "tx_hash",
  "txhash",
  "hash",
  "amount",
  "lovelace",
  "ada",
  "principal",
  "collateral",
  "value",
]);

type GtagFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFn;
  }
}

let gtagLoaded = false;

export function getMeasurementId(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
): string {
  return String(env.VITE_GA_MEASUREMENT_ID ?? "").trim();
}

export function isAnalyticsConfigured(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
): boolean {
  return getMeasurementId(env).length > 0;
}

export function readStoredConsent(
  storage: Pick<Storage, "getItem"> = localStorage,
): ConsentState {
  try {
    const raw = storage.getItem(GA_CONSENT_STORAGE_KEY);
    if (raw === "granted" || raw === "denied") return raw;
  } catch {
    // ignore storage failures
  }
  return "unknown";
}

export function writeStoredConsent(
  choice: ConsentChoice,
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(GA_CONSENT_STORAGE_KEY, choice);
  } catch {
    // ignore storage failures
  }
}

/** Consent Mode v2 defaults: everything denied until Accept. */
export function ensureConsentDefaultsDenied(): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer ?? [];
  if (typeof window.gtag !== "function") {
    // gtag.js reads IArguments from dataLayer; rest params push a real Array and are ignored.
    // eslint-disable-next-line prefer-rest-params -- must push `arguments`, not [...args]
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params -- see above
      window.dataLayer!.push(arguments);
    };
  }
  window.gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
    wait_for_update: 500,
  });
}

export function updateConsent(choice: ConsentChoice): void {
  if (typeof window === "undefined") return;
  ensureConsentDefaultsDenied();
  window.gtag?.("consent", "update", {
    analytics_storage: choice === "granted" ? "granted" : "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
}

export function isGtagLoaded(): boolean {
  return gtagLoaded;
}

/** Test helper — reset module load flag. */
export function resetAnalyticsForTests(): void {
  gtagLoaded = false;
}

/**
 * Inject gtag.js only after Accept. No-op when ID empty or already loaded.
 */
export function loadGtag(
  measurementId: string,
  doc: Document = document,
): boolean {
  const id = measurementId.trim();
  if (!id || gtagLoaded) return false;
  if (typeof window === "undefined") return false;

  ensureConsentDefaultsDenied();
  updateConsent("granted");

  const existing = doc.querySelector(`script[data-kolatra-gtag="${id}"]`);
  if (!existing) {
    const script = doc.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    script.dataset.kolatraGtag = id;
    doc.head.appendChild(script);
  }

  window.gtag?.("js", new Date());
  window.gtag?.("config", id, { send_page_view: true });
  gtagLoaded = true;
  return true;
}

export function looksLikeIdentifier(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (/^addr(_test)?1[0-9a-z]+$/i.test(v)) return true;
  if (/^[0-9a-f]{64}$/i.test(v)) return true;
  if (/^\d+$/.test(v) && v.length >= 6) return true; // lovelace-like integers
  return false;
}

export function sanitizeEventParams(
  params?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!params) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_PARAM_KEYS.has(lower)) continue;
    if (looksLikeIdentifier(value)) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function trackEvent(
  name: AnalyticsEventName | string,
  params?: Record<string, unknown>,
): void {
  if (!gtagLoaded || typeof window === "undefined") return;
  if (typeof window.gtag !== "function") return;
  const clean = sanitizeEventParams(params);
  if (clean) window.gtag("event", name, clean);
  else window.gtag("event", name);
}

export function acceptAnalytics(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
  storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
  doc: Document = document,
): void {
  const id = getMeasurementId(env);
  writeStoredConsent("granted", storage);
  if (!id) return;
  loadGtag(id, doc);
}

export function declineAnalytics(
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  writeStoredConsent("denied", storage);
  updateConsent("denied");
}

/**
 * Boot path: if configured + previously granted, load gtag; if configured and
 * unknown/denied, keep defaults denied and do not load.
 */
export function initAnalytics(
  env: ImportMetaEnv | Record<string, string | undefined> = import.meta.env,
  storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
  doc: Document = document,
): ConsentState {
  if (!isAnalyticsConfigured(env)) return "unknown";
  ensureConsentDefaultsDenied();
  const consent = readStoredConsent(storage);
  if (consent === "granted") {
    loadGtag(getMeasurementId(env), doc);
  }
  return consent;
}
