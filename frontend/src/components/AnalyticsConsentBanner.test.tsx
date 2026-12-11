import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnalyticsConsentBanner } from "./AnalyticsConsentBanner";
import { GA_CONSENT_STORAGE_KEY, resetAnalyticsForTests } from "../lib/analytics";

describe("AnalyticsConsentBanner", () => {
  beforeEach(() => {
    resetAnalyticsForTests();
    localStorage.clear();
    document.head.querySelectorAll("script[data-kolatra-gtag]").forEach((n) => n.remove());
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "G-TESTONLY1");
  });

  afterEach(() => {
    cleanup();
    resetAnalyticsForTests();
    localStorage.clear();
    vi.unstubAllEnvs();
    document.head.querySelectorAll("script[data-kolatra-gtag]").forEach((n) => n.remove());
  });

  it("hides entirely when measurement id is empty", () => {
    vi.stubEnv("VITE_GA_MEASUREMENT_ID", "");
    render(<AnalyticsConsentBanner />);
    expect(screen.queryByTestId("analytics-consent")).toBeNull();
  });

  it("shows Accept/Decline then loads gtag only after Accept", () => {
    render(<AnalyticsConsentBanner />);
    expect(screen.getByTestId("analytics-consent")).toBeTruthy();
    expect(screen.getByTestId("analytics-accept").className).toContain("primary");
    expect(document.querySelector("script[data-kolatra-gtag]")).toBeNull();

    fireEvent.click(screen.getByTestId("analytics-accept"));
    expect(localStorage.getItem(GA_CONSENT_STORAGE_KEY)).toBe("granted");
    expect(document.querySelector('script[data-kolatra-gtag="G-TESTONLY1"]')).toBeTruthy();
    expect(screen.queryByTestId("analytics-consent")).toBeNull();
  });

  it("Decline persists and never injects gtag", () => {
    render(<AnalyticsConsentBanner />);
    fireEvent.click(screen.getByTestId("analytics-decline"));
    expect(localStorage.getItem(GA_CONSENT_STORAGE_KEY)).toBe("denied");
    expect(document.querySelector("script[data-kolatra-gtag]")).toBeNull();
    expect(screen.queryByTestId("analytics-consent")).toBeNull();
  });
});
