# Kolatra frontend

Vite + React + TypeScript dApp for Kolatra fixed-rate loans. Wallet connect uses
MeshJS CIP-30 (`BrowserWallet`) and accepts **any** installed CIP-30 wallet.
**Lace** and **Eternl** are recommended (preprod support); Lace is listed first
in the picker. Tested with Lace. After connect, the app checks
`getNetworkId()` against `VITE_CARDANO_NETWORK` and blocks transactions on
mismatch (e.g. “Switch your wallet to Preprod”).

Chain reads/submits go through a **same-origin Blockfrost proxy**
(`functions/api/blockfrost/[[path]].ts`) so the project id stays server-side.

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
```

Root helpers:

```bash
just build-frontend
just test-frontend
```

## Blockfrost proxy

| Layer | Variable | Notes |
|-------|----------|-------|
| Pages / Vite **secret** (preferred) | `DEMETER_API_KEY` | Server-only. Upstream `https://<key>.cardano-<network>.blockfrost-m1.demeter.run/api/v0`. Scrubbed from responses. |
| Pages / Vite **secret** (fallback) | `BLOCKFROST_PROJECT_ID` | Server-only. `cardano-<network>.blockfrost.io` + `project_id` header. |
| Optional server env | `BLOCKFROST_NETWORK` | `preview` \| `preprod` \| `mainnet` (required for Demeter if not defaulting via env) |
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
from `deployments/preprod.json` when present) and starts Vite. Use **Lace** or
**Eternl** on Preprod; faucet:
https://docs.cardano.org/cardano-testnets/tools/faucet

### Same-origin CORS and quota

Requests **without** an `Origin` header pass the same-origin check (non-CORS
clients such as `curl`, server-to-server tools, or some health probes). That
means anyone who can reach the deployment URL can hit `/api/blockfrost` and
consume the Blockfrost project quota. Prefer a Cloudflare rate-limit rule (or
WAF) on `/api/blockfrost*` in production; the allowlist alone does not cap
request volume.

## Cloudflare Pages

Separate Pages project from the marketing site (`landing/` → **kolatra.com**).
This project serves **https://app.kolatra.com**.

Use **Root directory `frontend`** so Pages picks up `functions/` automatically:

| Setting | Value |
|---------|-------|
| Root directory | `frontend` |
| Build command | `cd .. && bash scripts/pages-build-frontend.sh` |
| Build output directory | `dist` |
| Node version | `22` (`NODE_VERSION=22` or the Pages Node 22 image) |

`scripts/pages-build-frontend.sh` (Linux + Node 22 only) installs **pinned Aiken
v1.1.24** from the official musl tarball (checksum verified), builds on-chain →
off-chain → `frontend/dist`, and does **not** use `just`. When `VITE_SETTINGS_*`
/ network are unset, it seeds public values from `deployments/preprod.json`.

```bash
# CI / local Linux proof
bash scripts/pages-build-frontend.sh
node scripts/pages-build-frontend.test.mjs   # pin/contract smoke (any OS)
```

### Build / runtime environment

| Variable | Where | Required | Notes |
|----------|-------|----------|-------|
| `VITE_CARDANO_NETWORK` | Build | no (default `preprod`) | `preview` \| `preprod` \| `mainnet` |
| `VITE_BLOCKFROST_API_URL` | Build | no (default `/api/blockfrost`) | Prefer proxy URL |
| `VITE_SETTINGS_POLICY_ID` | Build | yes | Settings NFT policy id |
| `VITE_SETTINGS_TOKEN_NAME` | Build | yes | Usually `73657474696e6773` |
| `VITE_SETTINGS_ADDRESS` | Build | yes | Address holding the Settings NFT |
| `DEMETER_API_KEY` | **Secret** | preferred | Pages Function / Vite proxy (Demeter host key) |
| `BLOCKFROST_PROJECT_ID` | **Secret** | fallback | Pages Function / Vite proxy (blockfrost.io) |
| `BLOCKFROST_NETWORK` | Runtime | no | Override network slug if needed |

Vite inlines `VITE_*` at build time. Keep `DEMETER_API_KEY` /
`BLOCKFROST_PROJECT_ID` as Pages secrets / encrypted env — never as `VITE_`
vars on Cloudflare.
