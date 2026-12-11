import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ANALYTICS_EVENTS,
  GA_CONSENT_STORAGE_KEY,
  acceptAnalytics,
  declineAnalytics,
  ensureConsentDefaultsDenied,
  getMeasurementId,
  initAnalytics,
  isAnalyticsConfigured,
  isGtagLoaded,
  loadGtag,
  resetAnalyticsForTests,
  sanitizeEventParams,
  trackEvent,
} from "./analytics";

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    key: (i: number) => [...map.keys()][i] ?? null,
  };
}

describe("analytics consent + gtag gating", () => {
  beforeEach(() => {
    resetAnalyticsForTests();
    window.dataLayer = [];
    // stub gtag queue like ensureConsentDefaultsDenied will install
    delete window.gtag;
    document.head.querySelectorAll("script[data-kolatra-gtag]").forEach((n) => n.remove());
  });

  afterEach(() => {
    resetAnalyticsForTests();
    document.head.querySelectorAll("script[data-kolatra-gtag]").forEach((n) => n.remove());
  });

  it("does not load gtag when measurement id is empty", () => {
    expect(isAnalyticsConfigured({ VITE_GA_MEASUREMENT_ID: "" })).toBe(false);
    expect(getMeasurementId({ VITE_GA_MEASUREMENT_ID: "  " })).toBe("");
    const storage = memoryStorage();
    const consent = initAnalytics({ VITE_GA_MEASUREMENT_ID: "" }, storage, document);
    expect(consent).toBe("unknown");
    expect(isGtagLoaded()).toBe(false);
    expect(document.querySelector("script[data-kolatra-gtag]")).toBeNull();
  });

  it("does not load gtag before consent even when id is set", () => {
    const storage = memoryStorage();
    const env = { VITE_GA_MEASUREMENT_ID: "G-TESTONLY1" };
    const consent = initAnalytics(env, storage, document);
    expect(consent).toBe("unknown");
    expect(isGtagLoaded()).toBe(false);
    expect(document.querySelector("script[data-kolatra-gtag]")).toBeNull();
  });

  it("loads gtag only after Accept", () => {
    const storage = memoryStorage();
    const env = { VITE_GA_MEASUREMENT_ID: "G-TESTONLY1" };
    initAnalytics(env, storage, document);
    expect(isGtagLoaded()).toBe(false);

    acceptAnalytics(env, storage, document);
    expect(storage.getItem(GA_CONSENT_STORAGE_KEY)).toBe("granted");
    expect(isGtagLoaded()).toBe(true);
    const script = document.querySelector(
      'script[data-kolatra-gtag="G-TESTONLY1"]',
    ) as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script?.src).toContain("googletagmanager.com/gtag/js");
    expect(script?.src).toContain("G-TESTONLY1");
  });

  it("decline persists denied and never loads gtag", () => {
    const storage = memoryStorage();
    const env = { VITE_GA_MEASUREMENT_ID: "G-TESTONLY1" };
    initAnalytics(env, storage, document);
    declineAnalytics(storage);
    expect(storage.getItem(GA_CONSENT_STORAGE_KEY)).toBe("denied");
    expect(isGtagLoaded()).toBe(false);
    expect(loadGtag("", document)).toBe(false);
  });

  it("restores granted consent on init and loads gtag", () => {
    const storage = memoryStorage({ [GA_CONSENT_STORAGE_KEY]: "granted" });
    initAnalytics({ VITE_GA_MEASUREMENT_ID: "G-TESTONLY1" }, storage, document);
    expect(isGtagLoaded()).toBe(true);
  });

  it("queues dataLayer entries as Arguments objects, not Arrays", () => {
    window.dataLayer = [];
    delete window.gtag;
    ensureConsentDefaultsDenied();
    expect(typeof window.gtag).toBe("function");
    window.gtag!("event", "smoke_check", { network: "preprod" });

    const entries = window.dataLayer ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(Array.isArray(entry)).toBe(false);
      expect(Object.prototype.toString.call(entry)).toBe("[object Arguments]");
    }
  });
});

describe("analytics event sanitization", () => {
  beforeEach(() => {
    resetAnalyticsForTests();
    window.dataLayer = [];
    window.gtag = vi.fn();
  });

  it("strips addresses, tx hashes, and amounts from event params", () => {
    const clean = sanitizeEventParams({
      label: "ok",
      address: "addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es",
      tx_hash: "330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b",
      amount: 5_000_000,
      principal: "5000000",
      network: "preprod",
    });
    expect(clean).toEqual({ label: "ok", network: "preprod" });
  });

  it("trackEvent drops forbidden identifiers and skips when not loaded", () => {
    trackEvent(ANALYTICS_EVENTS.wallet_connected, {
      address: "addr_test1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
    });
    expect(window.gtag).not.toHaveBeenCalled();

    // Simulate post-accept load flag without network
    expect(loadGtag("G-TESTONLY1", document)).toBe(true);
    const gtag = vi.fn();
    window.gtag = gtag;
    trackEvent(ANALYTICS_EVENTS.offer_created, {
      txHash: "b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b",
      lovelace: 8_000_000,
    });
    expect(gtag).toHaveBeenCalledWith("event", ANALYTICS_EVENTS.offer_created);
  });
});
