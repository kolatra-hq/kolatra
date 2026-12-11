# Preprod market keeper (auto top-up)

Scheduled job that keeps the faucet-gated demo market liquid.

## What it does

Using the **seed wallet** (`MNEMONIC` / `KEEPER_MNEMONIC` secret only — never commit or print):

1. **KOL offers:** if a seed-owned Offer’s remaining principal is **&lt; 100 ₳**, cancel it and recreate at the template target (from `deployments/preprod.json` reseed rows, default 500 ₳).
2. **Demo NFT offers:** if any of `KolatraDemoNft1–3` is missing as an open seed Offer, recreate a single-fill NFT offer under the faucet-gated policy.

Loan validator v2 is unchanged.

## Schedule

**Every 10 minutes.**

| Runner | How |
|--------|-----|
| Local / self-hosted | `just keeper-preprod` (or `node off-chain/scripts/keeper-topup-preprod.mjs`) |
| Cron example | `*/10 * * * * cd /path/to/kolatra && just keeper-preprod >> logs/keeper.log 2>&1` |
| Cloudflare Worker | `workers/kolatra-keeper` — Cron Trigger `*/10 * * * *` POSTs `https://app.kolatra.com/api/keeper` (ack). Mesh Wasm cannot run inside Workers, so tx top-up is not in-Worker. |
| GitHub Actions | `.github/workflows/keeper-preprod.yml` — `*/10 * * * *` runs the Mesh top-up script with repo secrets `KEEPER_MNEMONIC`, `KEEPER_DEMETER_API_KEY`, optional `KEEPER_FAUCET_MNEMONIC`. |

Optional Pages ack: set `KEEPER_CRON_SECRET` on **kolatra-app** and on the Worker; `POST /api/keeper` with `Authorization: Bearer <secret>`.

## Secrets

| Env | Role |
|-----|------|
| `MNEMONIC` / `KEEPER_MNEMONIC` | Seed wallet (offers + top-up). **Never print.** |
| `FAUCET_MNEMONIC` / `KEEPER_FAUCET_MNEMONIC` | Only if minting missing NFTs. **Never print.** |
| `DEMETER_API_KEY` / `KEEPER_DEMETER_API_KEY` | Chain access |
| `KEEPER_CRON_SECRET` | Shared bearer for Worker ↔ Pages ack |

## Thresholds

- Top-up when remaining principal **&lt; 100 ₳**
- Default KOL recreate target: **500 ₳** (or the matching reseed template)
