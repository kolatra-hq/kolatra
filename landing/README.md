# Kolatra landing (kolatra.com)

Static marketing site for **https://kolatra.com** — separate Cloudflare Pages
project from the dApp at **https://app.kolatra.com**.

- English, no analytics / tracking pixels
- No build step: plain HTML + CSS + SVG
- Preprod references link to Cardanoscan

## Local

From the repo root:

```bash
just landing          # serves landing/ (python http.server on :4173)
# or open landing/index.html directly
```

From this directory:

```bash
just serve
just check            # HTML / critical-link smoke (also used in CI)
```

## Cloudflare Pages

Separate Pages project from the dApp (`frontend/` → **app.kolatra.com**).

| Setting | Value |
|---------|-------|
| Root directory | `landing` |
| Build command | _(none / empty)_ |
| Build output directory | `/` (or leave default when root is `landing`) |
| Node version | n/a (static assets only) |
| Functions | none |

Custom domain: `kolatra.com` (apex + `www` → this project). Keep
`app.kolatra.com` on the **frontend** Pages project, which builds with
`bash scripts/pages-build-frontend.sh` (see [`frontend/README.md`](../frontend/README.md)).

## Check

`just check` / `node ../scripts/check-landing.mjs` asserts:

- `index.html`, `styles.css`, `favicon.svg`, `og.svg` exist
- Critical hrefs (`app.kolatra.com`, GitHub, faucet, Cardanoscan smoke txs)
- No obvious tracking snippets (`gtag`, `googletagmanager`, etc.)
