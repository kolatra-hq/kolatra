# Deployments

Public, network-specific Settings / loan identifiers and smoke txs. Safe to commit.
Written by `just deploy-preprod` / `just smoke-preprod`.

Read-only live view (pause flag + decoded loan UTxOs): `just preprod-status`
(provider key from `.env.local` / `off-chain/.env`, never printed).

| File | Network |
|------|---------|
| [`preprod.json`](./preprod.json) / [`preprod.md`](./preprod.md) | Cardano preprod |

Also mirrored in the root [`README.md`](../README.md) **Preprod deployment** table.

## Preprod summary

| Field | Value |
|-------|-------|
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` (`settings`) |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936` |
| Loan script address | `addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Settings launch tx | [`3e320bbb…2536`](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) · [cexplorer](https://preprod.cexplorer.io/tx/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| Seed UTxO | `d1144113a745a18b6c9f7f639e84c922fe556a5e404f923cf1d65fd3c65a1dc0#0` |

### Smoke (offer → borrow → repay)

| Step | Tx | Explorers |
|------|-----|-----------|
| Offer | `330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b` | [cardanoscan](https://preprod.cardanoscan.io/transaction/330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b) · [cexplorer](https://preprod.cexplorer.io/tx/330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b) |
| Borrow | `6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f` | [cardanoscan](https://preprod.cardanoscan.io/transaction/6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f) · [cexplorer](https://preprod.cexplorer.io/tx/6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f) |
| Repay | `b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b` | [cardanoscan](https://preprod.cardanoscan.io/transaction/b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b) · [cexplorer](https://preprod.cexplorer.io/tx/b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b) |

## Cloudflare Pages (`app.kolatra.com`)

Canonical settings: [`frontend/README.md`](../frontend/README.md).

| Setting | Value |
|---------|-------|
| Root directory | `frontend` |
| Build command | `cd .. && bash scripts/pages-build-frontend.sh` |
| Output directory | `dist` |
| Node version | `22` |

### Build-time public env (`VITE_*`)

```bash
VITE_CARDANO_NETWORK=preprod
VITE_BLOCKFROST_API_URL=/api/blockfrost
VITE_SETTINGS_POLICY_ID=7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0
VITE_SETTINGS_TOKEN_NAME=73657474696e6773
VITE_SETTINGS_ADDRESS=addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es
```

### Runtime secrets (Pages encrypted env — never `VITE_`, never committed `.env`)

| Secret | Notes |
|--------|-------|
| `DEMETER_API_KEY` | Preferred — Demeter Blockfrost-compatible host key |
| `BLOCKFROST_PROJECT_ID` | Fallback — blockfrost.io project id |
| `BLOCKFROST_NETWORK` | Optional; default `preprod` |
