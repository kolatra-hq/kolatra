# Preprod market keeper (auto top-up)

Scheduled job that keeps the faucet-gated demo market liquid and surfaces
Claimed rows in History for expired seed-lender Actives (e.g. the 2-minute
demo offer).

## What it does

Using the **seed wallet** (`MNEMONIC` / `KEEPER_MNEMONIC` secret only — never commit or print):

1. **Claim expired:** any seed-owned **Active** past its deadline → `Claim` (so History shows Claimed).
2. **KOL offers:** if a seed-owned Offer’s remaining principal is **&lt; 100 ₳**, cancel it and recreate at the template target (from `deployments/preprod.json` reseed rows, default 500 ₳).
3. **Demo NFT offers:** if any of `KolatraDemoNft1–3` is missing as an open seed Offer, recreate a single-fill NFT offer under the faucet-gated policy.

Loan validator v3 (Offer/Loan thread NFTs) is unchanged by the keeper.

## Schedule

**Every 10 minutes.**

| Runner | How |
|--------|-----|
| Local / self-hosted | `just keeper-preprod` (or `node off-chain/scripts/keeper-topup-preprod.mjs`) |
| Cloudflare Worker | `workers/kolatra-keeper` — Cron Trigger `*/10 * * * *` dispatches GitHub Actions via `workflow_dispatch`, then POSTs Pages `/api/keeper` (ack). Mesh Wasm cannot run inside Workers. |
| GitHub Actions | `.github/workflows/keeper-preprod.yml` — `workflow_dispatch` (preferred) + optional `schedule`; builds on-chain/off-chain then runs Mesh top-up with repo secrets. |

GitHub’s repo `schedule` trigger is unreliable on quiet forks — the Worker →
`workflow_dispatch` path is the source of truth for production ticks.

## Secrets

| Env | Where | Role |
|-----|-------|------|
| `MNEMONIC` / `KEEPER_MNEMONIC` | GHA / local | Seed wallet (offers + top-up + claim). **Never print.** |
| `FAUCET_MNEMONIC` / `KEEPER_FAUCET_MNEMONIC` | GHA / local | Only if minting missing NFTs. **Never print.** |
| `DEMETER_API_KEY` / `KEEPER_DEMETER_API_KEY` | GHA / local | Chain access |
| `KEEPER_CRON_SECRET` | Pages + Worker | Shared bearer for Worker ↔ Pages ack |
| `KEEPER_GITHUB_TOKEN` | Worker | Fine-grained PAT (`actions:write` on `kolatra-hq/kolatra`) for `workflow_dispatch`. **Never print.** |

Optional Worker vars: `GITHUB_OWNER` (default `kolatra-hq`), `GITHUB_REPO` (`kolatra`),
`KEEPER_WORKFLOW` (`keeper-preprod.yml`), `GITHUB_REF` (`main`), `KEEPER_ACK_URL`.

## Thresholds

- Top-up when remaining principal **&lt; 100 ₳**
- Default KOL recreate target: **500 ₳** (or the matching reseed template)
