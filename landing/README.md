# Kolatra landing (kolatra.com)

Static marketing site for **https://kolatra.com** — separate Cloudflare Pages
project from the dApp at **https://app.kolatra.com**.

- English, no analytics / tracking pixels
- No build step: plain HTML + CSS + self-hosted fonts/assets
- No Google Fonts / third-party CDNs (brand kit Maturity)
- Preprod references link to Cardanoscan

## Local

From the repo root:

```bash
just landing          # serves landing/ (python http.server on :4173)
just check-landing    # HTML / critical-link smoke (also used in CI)
```

From this directory:

```bash
just serve
just check
```

## Cloudflare Pages

**Project:** marketing site at **https://kolatra.com** (apex + `www`)  
**Not** the dApp (`frontend/` → **https://app.kolatra.com**).

| Setting | Value |
|---------|-------|
| Framework preset | None |
| Root directory | `landing` |
| Build command | _(leave empty)_ |
| Build output directory | `.` |
| Node.js version | n/a (static assets only) |
| Functions | none |

No install or compile step. Deploy the files in this folder as-is.

dApp Pages settings (Node 22 + `scripts/pages-build-frontend.sh`): see
[`frontend/README.md`](../frontend/README.md).

## Check

`just check` / `node ../scripts/check-landing.mjs` asserts:

- `index.html`, `styles.css`, `favicon.svg`, `og.png`, `assets/fonts/fonts.css`,
  `assets/tokens.css` exist
- OG/Twitter meta points at `og.png` (1200×630)
- Critical hrefs (`app.kolatra.com`, GitHub, faucet, Cardanoscan smoke txs)
- No tracking snippets and no `fonts.googleapis` / `fonts.gstatic`
