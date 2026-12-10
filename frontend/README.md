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
- Public env vars (see [`.env.example`](.env.example))

## Scripts

```bash
cp .env.example .env.local   # then fill Settings fields (+ local Blockfrost)
npm ci
npm run dev                  # local Vite (proxy if BLOCKFROST_PROJECT_ID set)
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
| Cloudflare Pages **secret** | `BLOCKFROST_PROJECT_ID` | Server-only. Never a `VITE_` var. |
| Local Vite (Demeter) | `DEMETER_API_KEY` | Server-only; preferred for judges / cardano-init |
| Local Vite (Blockfrost) | `BLOCKFROST_PROJECT_ID` | Server-only alternative |
| Optional server env | `BLOCKFROST_NETWORK` | `preview` \| `preprod` \| `mainnet` |
| Public (default) | `VITE_BLOCKFROST_API_URL=/api/blockfrost` | Mesh base URL → proxy |
| Local-dev fallback | `VITE_BLOCKFROST_PROJECT_ID` | Only when proxy URL is empty; **do not commit** |

Local Vite can use the same `/api/blockfrost` path. In `.env.local` (no `VITE_`
prefix) set **one** of:

| Variable | Upstream |
|----------|----------|
| `DEMETER_API_KEY` | Demeter Blockfrost-compatible host (preferred; cardano-init) |
| `BLOCKFROST_PROJECT_ID` | `cardano-<network>.blockfrost.io` |

From the repo root, `just frontend` prepares `.env.local` (public Settings from
`deployments/preprod.json` when present) and starts Vite.

### Same-origin CORS and quota

Requests **without** an `Origin` header pass the same-origin check (non-CORS
clients such as `curl`, server-to-server tools, or some health probes). That
means anyone who can reach the deployment URL can hit `/api/blockfrost` and
consume the Blockfrost project quota. Prefer a Cloudflare rate-limit rule (or
WAF) on `/api/blockfrost*` in production; the allowlist alone does not cap
request volume.

## Cloudflare Pages

Build command (from repo root, after secrets/env are configured):

```bash
just build-on-chain && just build-off-chain && cd frontend && npm ci && npm run build
```

**Output directory:** `frontend/dist`  
**Root directory / Functions:** `frontend` (so `functions/` is deployed)

**Node version:** `22`

### Build / runtime environment

| Variable | Where | Required | Notes |
|----------|-------|----------|-------|
| `VITE_CARDANO_NETWORK` | Build | no (default `preprod`) | `preview` \| `preprod` \| `mainnet` |
| `VITE_BLOCKFROST_API_URL` | Build | no (default `/api/blockfrost`) | Prefer proxy URL |
| `VITE_SETTINGS_POLICY_ID` | Build | yes | Settings NFT policy id |
| `VITE_SETTINGS_TOKEN_NAME` | Build | yes | Usually `73657474696e6773` |
| `VITE_SETTINGS_ADDRESS` | Build | yes | Address holding the Settings NFT |
| `BLOCKFROST_PROJECT_ID` | **Secret** | yes (on CF) | Injected by the Pages Function only |
| `BLOCKFROST_NETWORK` | Runtime | no | Override network slug if needed |

Vite inlines `VITE_*` at build time. Keep `BLOCKFROST_PROJECT_ID` as a Pages
secret / encrypted env — never as `VITE_BLOCKFROST_PROJECT_ID` on Cloudflare.
