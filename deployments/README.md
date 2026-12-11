# Deployments

Public, network-specific Settings / loan identifiers and lifecycle txs. Safe to commit.
Written by `just record-preprod-deployment` / `just lifecycle-preprod` / `just reseed-preprod`.

Read-only live view (pause flag + decoded loan UTxOs): `just preprod-status`
(provider key from `.env.local` / `off-chain/.env`, never printed).

| File | Network |
|------|---------|
| [`preprod.json`](./preprod.json) / [`preprod.md`](./preprod.md) | Cardano preprod |

Also mirrored in the root [`README.md`](../README.md) **Preprod deployment** table.

## Preprod summary (v2)

| Field | Value |
|-------|-------|
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` (`settings`) |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `45a1ad6569f67da669d11abc14cd7499b74defd43d6b8b43b45ccf7e` |
| Loan script address | `addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Settings launch tx | [`3e320bbb…2536`](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) · [cexplorer](https://preprod.cexplorer.io/tx/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| Seed UTxO | `d1144113a745a18b6c9f7f639e84c922fe556a5e404f923cf1d65fd3c65a1dc0#0` |
| Legacy v1 loan address (retired) | `addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0` — abandoned; app is v2-only |
| Shared test-assets policy (preprod only) | `b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91` — faucet-gated native `sig(faucetKeyHash)`; `$KOL` + `KolatraDemoNft1–3`. **Never mainnet.** |

### Lifecycle (v2)

| Step | Tx | Explorers |
|------|-----|-----------|
| Offer (partial) | `a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434` | [cardanoscan](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| Borrow fill 1 | `6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9` | [cardanoscan](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| Borrow fill 2 | `427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5` | [cardanoscan](https://preprod.cardanoscan.io/transaction/427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5) |
| Repay | `4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190` | [cardanoscan](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |
| Claim | `78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789` | [cardanoscan](https://preprod.cardanoscan.io/transaction/78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789) |
| Cancel remainder | `a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde` | [cardanoscan](https://preprod.cardanoscan.io/transaction/a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde) |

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
