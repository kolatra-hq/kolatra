# Kolatra

[![ci](https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml/badge.svg)](https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml)

Fixed-rate, fixed-term **collateralised lending** on Cardano (**v2**). Lenders
post Offers with ADA principal, rate (bps), duration, a **native-asset**
collateral (never ADA), exact collateral price, and min fill; borrowers take
**partial fills**, lock the required asset quantity, then **Repay**, **Claim**
(after deadline), or the lender **Cancel**s an unlent remainder. Protocol pause
(IOG [contracts-library](https://github.com/input-output-hk/contracts-library)
Settings) gates **Borrow** only.

On-chain: Aiken · Off-chain: MeshJS · dApp: Vite + React (CIP-30) · Network:
**preprod**.

## Live

| URL | What |
|-----|------|
| **https://app.kolatra.com** | Hosted dApp (preprod) — Market / History public; wallet for actions |
| **https://kolatra.com** | Marketing site |
| Preprod addresses + lifecycle txs | [`deployments/preprod.json`](deployments/preprod.json) |

**Wallet:** any CIP-30 wallet on **Preprod** (Lace recommended). Fund from the
[Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

## Quickstart

```bash
cp .env.example .env.local
# Paste ONE server-side key (never into committed `.env`, never VITE_):
#   DEMETER_API_KEY=…          # recommended
#   BLOCKFROST_PROJECT_ID=…    # temporary fallback (preprod API ends 30 Dec 2026)
just frontend
```

Without `FAUCET_MNEMONIC`, local `/api/test-assets/*` proxies to
`https://app.kolatra.com` (see [`docs/local-dev.md`](docs/local-dev.md)).

## Tests

| Command | Coverage |
|---------|----------|
| `just build` | On-chain + off-chain + frontend |
| `just test-unit` | Aiken + off-chain unit (**no Yaci**) |
| `just test` | Unit + e2e (needs yaci-devkit + JDK 21) |
| `just test-frontend` | Vitest (UI + proxy) |
| `just check-landing` | Static landing smoke |

CI: `unit` / `e2e` / `frontend` / `landing` / `pages-build` → `ci-ok`.

Blind end-user QA runs (Lace / preprod): [`qa/README.md`](qa/README.md).

## Lifecycle (v2)

| Step | Who | On-chain |
|------|-----|----------|
| **Offer** | Lender | Lock ADA principal; fixed rate, duration, native collateral price, min fill |
| **Borrow** | Borrower | Partial fill; lock required native-asset qty; Settings must not pause Borrow |
| **Repay** | Borrower | Return principal + interest; collateral returned |
| **Claim** | Lender | After deadline, take locked collateral |
| **Cancel** | Lender | Withdraw unfilled Offer remainder |

Walkthrough: [`docs/demo.md`](docs/demo.md). Spec: [`spec/loan.md`](spec/loan.md).

## More

- Local / Pages / security / prior work: [`docs/local-dev.md`](docs/local-dev.md)
- Judge artifact map: [`docs/judges.md`](docs/judges.md)
- Keeper (market top-up): [`docs/keeper.md`](docs/keeper.md)
- QA (Lace / preprod): [`QA.md`](QA.md)
- Changelog: [`CHANGELOG.md`](CHANGELOG.md)

## Licence

[Business Source License 1.1](https://mariadb.com/bsl11/) (BUSL-1.1). Licensor:
**Joel Domenech**. Licensed Work: **Kolatra** (c) 2026 Joel Domenech.

Non-production use is allowed (evaluation, testing, education, and
judging/promotion for the Cardano DevEx Hackathon 2026). **No production or
commercial use** under this grant. On **2028-01-01** the Change License becomes
**Apache License, Version 2.0**. Full terms: [`LICENSE`](LICENSE).
