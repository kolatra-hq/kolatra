# Preprod market keeper (auto top-up)

Scheduled job that keeps the faucet-gated demo market liquid.

## What it does

Using the **seed wallet** (`MNEMONIC` env secret only — never commit or print):

1. **KOL offers:** if a seed-owned Offer’s remaining principal is **&lt; 100 ₳**, cancel it and recreate at the template target (from `deployments/preprod.json` reseed rows, default 500 ₳).
2. **Demo NFT offers:** if any of `KolatraDemoNft1–3` is missing as an open seed Offer, recreate a single-fill NFT offer under the faucet-gated policy.

Loan validator v2 is unchanged.

## Schedule

**Every 10 minutes.**

| Runner | How |
|--------|-----|
| Local / self-hosted | `just keeper-preprod` (or `just -f off-chain/Justfile keeper-preprod`) |
| Cron example | `*/10 * * * * cd /path/to/kolatra && just keeper-preprod >> logs/keeper.log 2>&1` |
| Cloudflare | Cron Trigger (Worker or external scheduler) invoking the same command on a machine that holds `MNEMONIC` + `DEMETER_API_KEY` / `BLOCKFROST_PROJECT_ID` |

Optional HTTP guard for remote schedulers: set `KEEPER_CRON_SECRET` and `POST /api/keeper` with header `Authorization: Bearer <secret>` (Pages Function acknowledges the schedule; heavy Mesh top-up still runs via the off-chain script on the operator host).

## Secrets

| Env | Role |
|-----|------|
| `MNEMONIC` | Seed wallet (offers + top-up). **Never print.** |
| `FAUCET_MNEMONIC` | Faucet cosign for Get test assets / mint (not required for top-up of existing inventory). **Never print.** |
| `DEMETER_API_KEY` or `BLOCKFROST_PROJECT_ID` | Chain access |

## Thresholds

- Top-up when remaining principal **&lt; 100 ₳**
- Default KOL recreate target: **500 ₳** (or the matching reseed template)
