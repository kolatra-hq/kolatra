# Kolatra landing (kolatra.com)

Static marketing site for **https://kolatra.com** — separate Cloudflare Pages
project (**kolatra-landing**) from the dApp at **https://app.kolatra.com**.

- English copy; BUSL-1.1 in the footer
- No Google Fonts / third-party CDNs (brand kit Maturity)
- Optional GA4 (`G-…`) **only after Accept**, same consent pattern as the dApp
- Measurement id comes from Cloudflare Pages / deploy env — **never hardcoded**
- Preprod references link to Cardanoscan
- Wallet copy matches the dApp: Lace is recommended and tested

## Local

From the repo root:

```bash
just landing          # serves landing/ (python http.server on :4173)
just check-landing    # HTML / critical-link smoke (also used in CI)
node scripts/build-landing.mjs   # → landing/.deploy (optional GA inject)
```

From this directory:

```bash
just serve
just check
```

## Analytics (GA4)

| Variable | Where | Notes |
|----------|-------|-------|
| `GA_MEASUREMENT_ID` or `LANDING_GA_MEASUREMENT_ID` | Cloudflare Pages project env **or** shell for Direct Upload | Public measurement id. Empty = no banner, no gtag. |

`analytics-config.js` ships empty in git. `scripts/build-landing.mjs` writes the
id into `landing/.deploy/analytics-config.js` at deploy/build time.
`analytics.js` uses Consent Mode v2 (defaults denied) and injects gtag only
after Accept. Storage key: `kolatra.analytics.consent` (shared with the dApp).

## Cloudflare Pages

**Project name:** `kolatra-landing`  
**Live:** **https://kolatra.com** (apex + `www`)  
**Not** the dApp (`frontend/` → **https://app.kolatra.com**).

### Direct Upload (preferred for this static site)

```bash
# measurement id from env / CF — never commit it
set GA_MEASUREMENT_ID=G-…   # PowerShell: $env:GA_MEASUREMENT_ID="G-…"
node scripts/build-landing.mjs
npx wrangler pages deploy landing/.deploy --project-name=kolatra-landing --commit-dirty=true
```

Set the same variable on the Pages project (Production) so future builds stay
aligned:

```bash
npx wrangler pages secret put GA_MEASUREMENT_ID --project-name=kolatra-landing
# or dashboard → Settings → Environment variables (plaintext is fine; public id)
```

### Git-connected settings (if used)

| Setting | Value |
|---------|-------|
| Framework preset | None |
| Root directory | `landing` |
| Build command | `node ../scripts/build-landing.mjs && cp -R .deploy/. .` |
| Build output directory | `.` |
| Env | `GA_MEASUREMENT_ID` |
| Functions | none |

## Check

`just check` / `node ../scripts/check-landing.mjs` asserts:

- Required files including `robots.txt`, `sitemap.xml`, analytics scripts
- OG/Twitter meta points at `og.png` (1200×630)
- Critical hrefs (`app.kolatra.com`, History CTA, GitHub, faucet, Cardanoscan)
- Hero / How it works (mint → review → My loans → Repay or Claim screenshots) /
  Cardano only · Preprod live · Mainnet Coming soon / Lace copy / BUSL-1.1 footer
- No hardcoded `G-…` ids; no Mesh; no Google Fonts CDNs
- gtag host only referenced from `analytics.js` (dynamic inject after Accept)
