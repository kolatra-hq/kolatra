/**
 * Optional GA4 (gtag) with Consent Mode v2 defaults denied.
 * Same pattern as the dApp: load Google tag only after Accept when a
 * measurement id is configured. No wallet addresses, tx hashes, or amounts.
 */
(function () {
  const STORAGE_KEY = "kolatra.analytics.consent";

  function measurementId() {
    return String(window.KOLATRA_GA_MEASUREMENT_ID || "").trim();
  }

  function configured() {
    return measurementId().length > 0;
  }

  function readConsent() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === "granted" || raw === "denied") return raw;
    } catch {
      /* ignore */
    }
    return "unknown";
  }

  function writeConsent(choice) {
    try {
      localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      /* ignore */
    }
  }

  function ensureConsentDefaultsDenied() {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== "function") {
      // gtag.js reads IArguments from dataLayer; rest params push a real Array and are ignored.
      window.gtag = function () {
        // eslint-disable-next-line prefer-rest-params -- must push `arguments`
        window.dataLayer.push(arguments);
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

  function updateConsent(choice) {
    ensureConsentDefaultsDenied();
    window.gtag("consent", "update", {
      analytics_storage: choice === "granted" ? "granted" : "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
  }

  let gtagLoaded = false;

  function loadGtag() {
    const id = measurementId();
    if (!id || gtagLoaded) return;
    ensureConsentDefaultsDenied();
    updateConsent("granted");
    if (!document.querySelector(`script[data-kolatra-gtag="${id}"]`)) {
      const script = document.createElement("script");
      script.async = true;
      script.src =
        "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
      script.dataset.kolatraGtag = id;
      document.head.appendChild(script);
    }
    window.gtag("js", new Date());
    window.gtag("config", id, { send_page_view: true });
    gtagLoaded = true;
  }

  function hideBanner(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function showBanner() {
    const existing = document.querySelector("[data-testid='analytics-consent']");
    if (existing) return;

    const banner = document.createElement("div");
    banner.className = "banner consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Analytics consent");
    banner.dataset.testid = "analytics-consent";
    banner.innerHTML =
      '<div class="consent-copy">' +
      "<strong>Optional analytics</strong>" +
      '<p class="muted">Help improve Kolatra with anonymous page views. No wallet addresses, transaction hashes, or amounts. You can decline.</p>' +
      "</div>" +
      '<div class="consent-actions">' +
      '<button type="button" class="btn btn--ghost btn--sm" data-testid="analytics-decline">Decline</button>' +
      '<button type="button" class="btn btn--primary btn--sm" data-testid="analytics-accept">Accept</button>' +
      "</div>";

    banner
      .querySelector('[data-testid="analytics-decline"]')
      .addEventListener("click", function () {
        writeConsent("denied");
        updateConsent("denied");
        hideBanner(banner);
      });
    banner
      .querySelector('[data-testid="analytics-accept"]')
      .addEventListener("click", function () {
        writeConsent("granted");
        loadGtag();
        hideBanner(banner);
      });

    const header = document.querySelector(".site-header");
    if (header && header.parentNode) {
      header.parentNode.insertBefore(banner, header.nextSibling);
    } else {
      document.body.insertBefore(banner, document.body.firstChild);
    }
  }

  function init() {
    if (!configured()) return;
    ensureConsentDefaultsDenied();
    const consent = readConsent();
    if (consent === "granted") {
      loadGtag();
      return;
    }
    if (consent === "unknown") showBanner();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
