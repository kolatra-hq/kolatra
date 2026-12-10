# Kolatra frontend

Vite + React + TypeScript dApp for Kolatra fixed-rate loans. Wallet connect uses
MeshJS CIP-30 (`BrowserWallet`) and accepts **any** installed CIP-30 wallet.
**Lace** and **Eternl** are recommended (preprod support); Lace is listed first
in the picker. Tested with Lace. After connect, the app checks
`getNetworkId()` against `VITE_CARDANO_NETWORK` and blocks transactions on
mismatch (e.g. “Switch your wallet to Preprod”).

Transaction building reuses [`kolatra-off-chain`](../off-chain) (`LoanContract`)
— no duplicated tx logic.

## Requirements

- **Node.js 22+**
- Built off-chain package (`just build-off-chain` from the repo root, after the
  on-chain blueprint exists)
- Public env vars (see [`.env.example`](.env.example))

## Scripts

```bash
cp .env.example .env.local   # then fill Blockfrost + Settings fields
npm ci
npm run dev                  # local Vite
npm run build                # → dist/
npm test                     # Vitest + Testing Library
```

Root helpers:

```bash
just build-frontend
just test-frontend
```

## Cloudflare Pages

Build command (from repo root, after secrets/env are configured):

```bash
just build-on-chain && just build-off-chain && cd frontend && npm ci && npm run build
```

**Output directory:** `frontend/dist`

**Node version:** `22`

### Build environment variables (Cloudflare)

| Variable | Required | Notes |
|----------|----------|-------|
| `VITE_CARDANO_NETWORK` | no (default `preprod`) | `preview` \| `preprod` \| `mainnet` |
| `VITE_BLOCKFROST_PROJECT_ID` | one of id/url | Blockfrost project id — **do not commit** |
| `VITE_BLOCKFROST_API_URL` | one of id/url | Full Blockfrost-compatible API base URL |
| `VITE_SETTINGS_POLICY_ID` | yes | Settings NFT policy id |
| `VITE_SETTINGS_TOKEN_NAME` | yes | Usually `73657474696e6773` (`settings`) |
| `VITE_SETTINGS_ADDRESS` | yes | Address holding the Settings NFT |

Vite inlines `VITE_*` at build time; set them on the Cloudflare build, not only
as runtime secrets.
