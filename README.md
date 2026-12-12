<p align="center">
  <img src="brand/logo/lockup-horizontal-light.svg" alt="Kolatra" width="360" />
</p>

# Kolatra

Fixed-rate, fixed-term collateralised lending on Cardano.

<p align="center">
  <a href="https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml"><img src="https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-BUSL--1.1-blue" alt="License BUSL-1.1" /></a>
  <img src="https://img.shields.io/badge/network-Cardano%20preprod-0133AD" alt="Network Cardano preprod" />
  <a href="https://aiken-lang.org"><img src="https://img.shields.io/badge/Aiken-v1.1.24-7C3AED" alt="Aiken v1.1.24" /></a>
  <a href="https://meshjs.dev"><img src="https://img.shields.io/badge/MeshJS-2.0.1-00A9E0" alt="MeshJS 2.0.1" /></a>
  <a href="https://github.com/input-output-hk/contracts-library"><img src="https://img.shields.io/badge/contracts--library-0.2.0-F59E0B" alt="contracts-library 0.2.0" /></a>
  <a href="qa/README.md"><img src="https://img.shields.io/badge/QA-reports-0B6670" alt="QA reports" /></a>
  <a href="https://app.kolatra.com"><img src="https://img.shields.io/badge/dApp-app.kolatra.com-0B6670" alt="Live dApp" /></a>
  <a href="https://kolatra.com"><img src="https://img.shields.io/badge/website-kolatra.com-0B6670" alt="Website" /></a>
</p>

## Overview

Kolatra is a **v2** lending protocol on Cardano **preprod**: lenders post Offers
with ADA principal, fixed rate (bps), duration, a **native-asset** collateral
price (never ADA), and a min fill; borrowers take **partial fills**, lock the
required asset quantity, then **Repay**, or lenders **Claim** after the deadline
or **Cancel** an unlent remainder. Protocol pause (IOG
[contracts-library](https://github.com/input-output-hk/contracts-library)
Settings) gates **Borrow** only.

Stack: Aiken on-chain · MeshJS off-chain · Vite + React dApp (CIP-30) ·
Cloudflare Pages + keeper automation.

## Live

| URL | What |
|-----|------|
| **https://app.kolatra.com** | Hosted dApp (preprod) — Market / History public; wallet for actions |
| **https://kolatra.com** | Marketing site |
| Preprod addresses + lifecycle txs | [`deployments/preprod.json`](deployments/preprod.json) |

**Wallet:** Any CIP-30 wallet. Lace is recommended and tested; other wallets
should work but haven't been tested yet. Fund from the
[Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

## Team

Joel Domenech, founder, solo builder (on-chain, off-chain, dApp, infra).

## Features

| Step | Who | On-chain |
|------|-----|----------|
| **Offer** | Lender | Lock ADA principal; fixed rate, duration, native collateral price, min fill |
| **Borrow** | Borrower | Partial fill; lock required native-asset qty; Settings must not pause Borrow |
| **Repay** | Borrower | Return principal + interest; collateral returned |
| **Claim** | Lender | After deadline, take locked collateral |
| **Cancel** | Lender | Withdraw unfilled Offer remainder |

Walkthrough: [`docs/demo.md`](docs/demo.md). Spec: [`spec/loan.md`](spec/loan.md).

## Architecture

| Layer | Role |
|-------|------|
| **On-chain** | Aiken loan validator (Plutus v3) + contracts-library Settings NFT |
| **Off-chain** | MeshJS builders, deploy / smoke / lifecycle / reseed scripts |
| **dApp** | Vite + React CIP-30 UI; same-origin Blockfrost/Demeter proxy |
| **Keeper** | Preprod market top-up + overdue claim automation ([`docs/keeper.md`](docs/keeper.md)) |

```mermaid
flowchart LR
  Wallet[CIP-30 wallet] --> dApp[Vite React dApp]
  dApp --> Proxy["/api proxy"]
  Proxy --> Indexer[Demeter / Blockfrost]
  Indexer --> Loan[Loan validator]
  Indexer --> Settings[Settings NFT]
  Loan -.->|pause Borrow| Settings
  Keeper[Keeper] --> Loan
```

More detail: [`docs/local-dev.md`](docs/local-dev.md),
[`docs/judges.md`](docs/judges.md).

## Preprod deployment

Machine-readable source:
[`deployments/preprod.json`](deployments/preprod.json).

| Field | Value |
|-------|-------|
| Loan validator v2 | script hash `45a1ad6569f67da669d11abc14cd7499b74defd43d6b8b43b45ccf7e` · address [`addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy`](https://preprod.cardanoscan.io/address/addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy) |
| Settings (contracts-library) | policy [`7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0`](https://preprod.cardanoscan.io/tokenPolicy?policyId=7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0) · address [`addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es`](https://preprod.cardanoscan.io/address/addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es) |
| Demo test assets (KOL / DemoNft, key-gated faucet) | policy [`b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91`](https://preprod.cardanoscan.io/tokenPolicy?policyId=b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91) |
| Lifecycle collateral policy | [`159a5605d287153aaa24d5df4d9cd5f50667481fa1a26f3712a6d259`](https://preprod.cardanoscan.io/tokenPolicy?policyId=159a5605d287153aaa24d5df4d9cd5f50667481fa1a26f3712a6d259) |
| Retired v1 loan | address [`addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0`](https://preprod.cardanoscan.io/address/addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0) (retired) |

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
| `just check-demo-docs` | Demo + judges links; README ↔ `preprod.json` |

CI: `unit` / `e2e` / `frontend` / `landing` / `pages-build` → `ci-ok`.

## QA

Blind end-user QA (Lace / preprod): [`qa/README.md`](qa/README.md). Plan:
[`QA.md`](QA.md).

## Security & known limitations

- Protocol and Settings are **not audited**. Two independent external audits are
  required before any mainnet deployment.
- Threat model + fuzz coverage: [`spec/threat-model.md`](spec/threat-model.md).
- Single script input (double-satisfaction guard); Borrow/Repay validity window
  ≤ 1 h; pause blocks **Borrow** only — see [`docs/local-dev.md`](docs/local-dev.md#security).
- Known limitation: no thread / auth token — [`spec/loan.md`](spec/loan.md).
- Same-origin `/api/blockfrost` keeps provider keys server-side. Never put chain
  keys in `VITE_*` or committed `.env`.

## Roadmap

Preprod is live for evaluation and the Cardano DevEx Hackathon 2026. Mainnet is
**Coming soon** and remains blocked until the audit bar above is met. Track
changes in [`CHANGELOG.md`](CHANGELOG.md).

## Licence

[Business Source License 1.1](https://mariadb.com/bsl11/) (BUSL-1.1). Licensor:
**Joel Domenech**. Licensed Work: **Kolatra** (c) 2026 Joel Domenech.

Non-production use is allowed (evaluation, testing, education, and
judging/promotion for the Cardano DevEx Hackathon 2026). **No production or
commercial use** under this grant. On **2028-01-01** the Change License becomes
**Apache License, Version 2.0**. Full terms: [`LICENSE`](LICENSE).
