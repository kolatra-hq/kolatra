import { useEffect, useState } from "react";

import {
  acceptAnalytics,
  declineAnalytics,
  initAnalytics,
  isAnalyticsConfigured,
  type ConsentState,
} from "../lib/analytics";

/**
 * Minimal Accept/Decline banner. Rendered only when VITE_GA_MEASUREMENT_ID is set
 * and the visitor has not chosen yet. Empty measurement id → no banner, no gtag.
 */
export function AnalyticsConsentBanner() {
  const [consent, setConsent] = useState<ConsentState>("unknown");
  const [configured, setConfigured] = useState(false);

  useEffect(() => {
    const ready = isAnalyticsConfigured();
    setConfigured(ready);
    if (!ready) return;
    setConsent(initAnalytics());
  }, []);

  if (!configured || consent !== "unknown") return null;

  return (
    <div
      className="banner consent"
      role="dialog"
      aria-label="Analytics consent"
      data-testid="analytics-consent"
    >
      <div className="consent-copy">
        <strong>Optional analytics</strong>
        <p className="muted">
          Help improve Kolatra with anonymous page views and generic usage
          events. No wallet addresses, transaction hashes, or amounts. You can
          decline.
        </p>
      </div>
      <div className="consent-actions">
        <button
          type="button"
          className="btn ghost"
          data-testid="analytics-decline"
          onClick={() => {
            declineAnalytics();
            setConsent("denied");
          }}
        >
          Decline
        </button>
        <button
          type="button"
          className="btn primary"
          data-testid="analytics-accept"
          onClick={() => {
            acceptAnalytics();
            setConsent("granted");
          }}
        >
          Accept
        </button>
      </div>
    </div>
  );
}
