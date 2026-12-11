# Kolatra frontend

Vite + React + TypeScript dApp for Kolatra fixed-rate loans. Wallet connect
accepts **any** installed CIP-30 wallet. **Lace is recommended and tested**
(listed first with a Recommended badge); other wallets should work but have not
been tested yet. After `enable()`, the app checks `getNetworkId()` **and** the
bech32 address prefix (`addr1` / `addr_test1`) against `VITE_CARDANO_NETWORK`
and refuses to connect on mismatch (e.g. mainnet wallet → preprod dApp).

Chain reads/submits go through a **same-origin Blockfrost proxy**
(`functions/api/blockfrost/[[path]].ts`) so the project id stays server-side.
Local `just frontend` / Vite uses the same GET TTL rules via an in-memory LRU (`blockfrost-cache.ts`).

## Requirements

- **Node.js 22+**
- Built off-chain package (`just build-off-chain` from the repo root, after the
  on-chain blueprint exists)
- Public env vars — prefer repo-root [`.env.example`](../.env.example) →
  gitignored `.env.local` (never committed `.env` for secrets). See also
  [`.env.example`](.env.example) for frontend-only overrides.

## Scripts

```bash
# From repo root (preferred for judges):
#   cp .env.example .env.local   # paste DEMETER_API_KEY or BLOCKFROST_PROJECT_ID
#   just frontend
cp .env.example .env.local   # frontend-only override; or use root `.env.local`
npm ci
npm run dev                  # local Vite (proxy if Demeter/Blockfrost secret set)
npm run build                # → dist/ (+ Pages Functions under functions/)
npm test                     # Vitest + Testing Library (includes proxy logic)
npm run test:prod-smoke      # Vite preview + headless Chromium (needs dist/)
```

Production builds use `vite-plugin-node-polyfills` in full mode (`process`,
`Buffer`, `global`, and Node built-ins including stream/crypto/util/events) so
Mesh / readable-stream do not blank the page with `process is not defined`.

Root helpers:

```bash
just build-frontend
just test-frontend
just mint-test-collateral   # preprod-only NFT; MNEMONIC + provider key
```

Connected on **preprod**, the dApp shows **Get test collateral** (mint
`KolatraTestCollateral` via Lace). Hidden on mainnet/preview.

## Blockfrost proxy

| Layer | Variable | Notes |
|-------|----------|-------|
| Pages / Vite **secret** (preferred) | `DEMETER_API_KEY` | Server-only. Upstream `https://<key>.cardano-<network>.blockfrost-m1.demeter.run/api/v0`. Scrubbed from responses. |
| Pages / Vite **secret** (fallback) | `BLOCKFROST_PROJECT_ID` | Server-only. `cardano-<network>.blockfrost.io` + `project_id` header. |
| Optional server env | `BLOCKFROST_NETWORK` | `preview` \| `preprod` \| `mainnet` (required for Demeter if not defaulting via env) |
| Optional server env | `PROXY_RATE_LIMIT_PER_MIN` | Best-effort in-memory limit per `CF-Connecting-IP` (default **300**; **`0` = off**). Returns **429** + `Retry-After`. Default 300 fits MeshJS multi-calls (preprod Offer→Borrow→Repay ≈**56** provider calls: 24+16+14) plus dApp refreshes and shared-IP `wrangler pages dev`. Not global across CF isolates — also configure a Cloudflare rate-limit rule on `/api/blockfrost*` in production. |
| Public (default) | `VITE_BLOCKFROST_API_URL=/api/blockfrost` | Mesh base URL → proxy |
| Local-dev fallback | `VITE_BLOCKFROST_PROJECT_ID` | Only when proxy URL is empty; **do not commit** |

Local Vite can use the same `/api/blockfrost` path. In **gitignored** root
`.env.local` or `frontend/.env.local` (never the committed root `.env`, never
`VITE_`) set **one** of:

| Variable | Upstream |
|----------|----------|
| `DEMETER_API_KEY` | Demeter Blockfrost-compatible host (preferred; cardano-init) |
| `BLOCKFROST_PROJECT_ID` | `cardano-<network>.blockfrost.io` |

From the repo root, `just frontend` prepares root `.env.local` (public Settings
from `deployments/preprod.json` when present) and starts Vite. Use a CIP-30
wallet on **Preprod** (Lace recommended and tested); faucet:
https://docs.cardano.org/cardano-testnets/tools/faucet

### Same-origin CORS and quota

Requests **without** an `Origin` header pass the same-origin check (non-CORS
clients such as `curl`, server-to-server tools, or some health probes). That
means anyone who can reach the deployment URL can hit `/api/blockfrost` and
consume the Blockfrost project quota. The Pages Function applies a best-effort
in-memory per-IP limit (`PROXY_RATE_LIMIT_PER_MIN`, default **300**; `0` disables),
keyed by `CF-Connecting-IP`. Default 300 is sized for MeshJS multi-calls during
Offer→Borrow→Repay (measured **56** provider calls on preprod: 24+16+14) plus UI
refreshes and local `wrangler pages dev` (same IP bucket). Counters live in the
isolate only — they are **not** a global Cloudflare limit; expired buckets are
pruned when the map exceeds ~10k keys. Prefer a Cloudflare rate-limit rule (or
WAF) on `/api/blockfrost*` in production in addition to this guard.

## Cloudflare Pages

**Project:** dApp at **https://app.kolatra.com**  
**Not** the marketing site (`landing/` → **https://kolatra.com** — separate Pages project).

| Setting | Value |
|---------|-------|
| Framework preset | None |
| Root directory | `frontend` |
| Build command | `cd .. && bash scripts/pages-build-frontend.sh` |
| Build output directory | `dist` |
| Node.js version | `22` |

Root directory `frontend` lets Pages discover `functions/` (Blockfrost proxy). The
build command `cd ..` so the script can reach `on-chain/`, `off-chain/`, and
`scripts/` in the full clone.

[`scripts/pages-build-frontend.sh`](../scripts/pages-build-frontend.sh) is
**Linux + Node 22 only** and does **not** use `just`. It:

1. Installs pinned **Aiken v1.1.24** (official `x86_64-unknown-linux-musl` tarball + sha256)
2. Builds on-chain → off-chain → `frontend/dist`
3. If `VITE_SETTINGS_*` / `VITE_CARDANO_NETWORK` are unset, seeds them from
   [`deployments/preprod.json`](../deployments/preprod.json) (public refs only)

```bash
# CI / local Linux proof (from repo root)
bash scripts/pages-build-frontend.sh
node scripts/pages-build-frontend.test.mjs   # pin/contract smoke (any OS)
```

### Build / runtime environment

| Variable | Where | Required | Notes |
|----------|-------|----------|-------|
| `VITE_CARDANO_NETWORK` | Build | no | Default `preprod`; script can seed from `deployments/preprod.json` |
| `VITE_BLOCKFROST_API_URL` | Build | no | Default `/api/blockfrost` |
| `VITE_SETTINGS_POLICY_ID` | Build | yes\* | Settings NFT policy id |
| `VITE_SETTINGS_TOKEN_NAME` | Build | yes\* | Usually `73657474696e6773` |
| `VITE_SETTINGS_ADDRESS` | Build | yes\* | Address holding the Settings NFT |
| `VITE_GA_MEASUREMENT_ID` | Build | no | Optional GA4 id. Empty = no gtag and no consent banner. Public; do not commit a real production id in the repo. Consent Mode v2 defaults denied; tag loads only after Accept. Events are generic only (no addresses, tx hashes, or amounts). |
| `DEMETER_API_KEY` | **Secret** | preferred | Pages Function proxy (Demeter host key) |
| `BLOCKFROST_PROJECT_ID` | **Secret** | fallback | Pages Function proxy (blockfrost.io) |
| `BLOCKFROST_NETWORK` | Runtime | no | Override network slug if needed |

\*Required at runtime in the bundle. The Pages build script fills these from
`deployments/preprod.json` when unset; override in Pages env for other networks.

Vite inlines `VITE_*` at build time. Keep `DEMETER_API_KEY` /
`BLOCKFROST_PROJECT_ID` as Pages **secrets** — never as `VITE_` vars.

### Optional analytics (GA4)

Set `VITE_GA_MEASUREMENT_ID` in the Pages build env (or local `.env.local`) to
enable a minimal Accept/Decline banner. With an empty id the dApp never loads
gtag. Consent Mode v2 starts denied; the Google tag is injected only after
**Accept** (choice persisted in `localStorage`). Tracked signals: automatic
`page_view` plus generic events `wallet_connected`, `offer_created`,
`borrow_submitted`, `repay_submitted` — never wallet addresses, transaction
hashes, or amounts.

### CSP / no secrets

- **Never put secrets in `VITE_*`.** Vite inlines those into the public bundle.
  Chain keys (`DEMETER_API_KEY`, `BLOCKFROST_PROJECT_ID`) stay server-side on the
  Pages Function / Vite proxy (`/api/blockfrost`). Mnemonics belong only in
  gitignored operator env for deploy recipes — not in the dApp.
- **Recommended Cloudflare Pages headers** (dashboard or `_headers`; not shipped
  by default): a Content-Security-Policy that allows self scripts/styles, CIP-30
  wallet injection, the same-origin `/api/blockfrost` proxy, and — only if GA is
  enabled after consent — `https://www.googletagmanager.com` /
  `https://www.google-analytics.com`. Prefer `default-src 'self'` with explicit
  additions rather than a wide `*`. Also consider `Referrer-Policy: no-referrer`
  and disabling framing (`X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`).
- GA loads **only after Accept**; until then no gtag network calls.
