/**
 * GA4 measurement id for the landing site.
 * Empty = no consent banner and no gtag.
 * Deploy/build injects the real id from GA_MEASUREMENT_ID / LANDING_GA_MEASUREMENT_ID
 * (Cloudflare Pages env). Never commit a production measurement id.
 */
window.KOLATRA_GA_MEASUREMENT_ID = "";
