<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/lockup-horizontal-dark.svg" />
    <img src="brand/logo/lockup-horizontal-light.svg" alt="Kolatra" width="360" />
  </picture>
</p>

<h1 align="center">Kolatra</h1>

<p align="center">
  Fixed-rate, fixed-term collateralised lending on Cardano preprod.
</p>

<p align="center">
  <a href="https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml"><img src="https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="qa/README.md"><img src="https://img.shields.io/badge/QA-reports-2ea44f?style=flat&labelColor=555" alt="QA reports" /></a>
  <a href="devnet/README.md"><img src="https://img.shields.io/badge/E2E-Yaci%20%C2%B7%20devnet-2ea44f?style=flat&labelColor=555" alt="E2E Yaci · devnet" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/network-Cardano%20preprod-0366d6?style=flat&labelColor=555" alt="Network Cardano preprod" />
  <a href="https://aiken-lang.org"><img src="https://img.shields.io/badge/Aiken-v1.1.24-0366d6?style=flat&labelColor=555" alt="Aiken v1.1.24" /></a>
  <a href="https://meshjs.dev"><img src="https://img.shields.io/badge/MeshJS-2.0.1-0366d6?style=flat&labelColor=555" alt="MeshJS 2.0.1" /></a>
  <a href="https://github.com/input-output-hk/cardano-init"><img src="https://img.shields.io/badge/cardano--init-scaffold-0366d6?style=flat&labelColor=555" alt="cardano-init" /></a>
  <a href="https://github.com/input-output-hk/contracts-library"><img src="https://img.shields.io/badge/contracts--library-0.2.0-0366d6?style=flat&labelColor=555" alt="contracts-library 0.2.0" /></a>
  <a href="https://demeter.run"><img src="https://img.shields.io/badge/provider-Demeter-0366d6?style=flat&labelColor=555" alt="Demeter provider" /></a>
</p>

<p align="center">
  <a href="https://app.kolatra.com"><img src="https://img.shields.io/badge/dApp-app.kolatra.com-6f42c1?style=flat&labelColor=555" alt="Live dApp" /></a>
  <a href="https://kolatra.com"><img src="https://img.shields.io/badge/website-kolatra.com-6f42c1?style=flat&labelColor=555" alt="Website" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-BUSL--1.1-6f42c1?style=flat&labelColor=555" alt="License BUSL-1.1" /></a>
</p>

Pitch deck: [pitch/kolatra-pitch.pdf](pitch/kolatra-pitch.pdf)

## Overview

Kolatra is a **v3** lending protocol on Cardano **preprod**: lenders post Offers
with ADA principal, fixed rate (bps), duration, a **native-asset** collateral
price (never ADA), and a min fill; borrowers take **partial fills**, lock the
required asset quantity, then **Repay**, or lenders **Claim** after the deadline
or **Cancel** an unlent remainder. Protocol pause (IOG
[contracts-library](https://github.com/input-output-hk/contracts-library)
Settings) gates **Borrow** only.

**Wallet:** Any CIP-30 wallet. Lace is recommended and tested; other wallets
should work but haven't been tested yet. Fund from the
[Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

### Components / documents

| Component | Design / Spec | Code | Tests | Docs |
|-----------|---------------|------|-------|------|
| Loan validator (on-chain) | [loan.md](spec/loan.md) · [threat-model.md](spec/threat-model.md) | [loan.ak](on-chain/validators/loan.ak) | [loan.ak](on-chain/validators/loan.ak) (unit + property) | [local-dev.md](docs/local-dev.md) · [demo.md](docs/demo.md) |
| Off-chain builders | [loan.md](spec/loan.md) | [contract.ts](off-chain/src/contract.ts) · [settings.ts](off-chain/src/settings.ts) | [contract.test.ts](off-chain/src/contract.test.ts) · [integration](off-chain/src/contract.integration.test.ts) · [devnet](devnet/README.md) | [local-dev.md](docs/local-dev.md) |
| dApp | [demo.md](docs/demo.md) | [frontend/](frontend/) | [frontend/src/](frontend/src/) (Vitest) | [frontend/README.md](frontend/README.md) |
| Keeper | | [workers/kolatra-keeper/](workers/kolatra-keeper/) | | [keeper.md](docs/keeper.md) |

```mermaid
flowchart TB
  Wallet["CIP-30 wallet"]
  dApp["dApp"]
  Offchain["Off-chain builders"]
  Keeper["Keeper"]
  Loan["Loan validator"]
  Settings["contracts-library Settings"]
  Stdlib["Aiken stdlib"]
  Mesh["MeshJS"]
  Provider["Demeter / Blockfrost"]

  Wallet --> dApp
  dApp --> Offchain
  dApp --> Mesh
  dApp --> Provider
  Keeper --> Offchain
  Keeper --> Provider
  Offchain --> Mesh
  Offchain --> Loan
  Offchain --> Settings
  Loan --> Settings
  Loan --> Stdlib
```

## Preprod deployment

Machine-readable source:
[`deployments/preprod.json`](deployments/preprod.json).

| Field | Value |
|-------|-------|
| Loan validator v3 | script hash `7511a991830498eacc05c0927a998f7c55ae7fb6678ebe7549534a68` · address [`addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq`](https://preprod.cardanoscan.io/address/addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq) |
| Settings (contracts-library) | policy [`7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0`](https://preprod.cardanoscan.io/tokenPolicy?policyId=7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0) · address [`addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es`](https://preprod.cardanoscan.io/address/addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es) |
| Demo test assets (KOL / DemoNft, key-gated faucet) | policy [`b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91`](https://preprod.cardanoscan.io/tokenPolicy?policyId=b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91) |
| Lifecycle collateral policy | [`159a5605d287153aaa24d5df4d9cd5f50667481fa1a26f3712a6d259`](https://preprod.cardanoscan.io/tokenPolicy?policyId=159a5605d287153aaa24d5df4d9cd5f50667481fa1a26f3712a6d259) |
| Retired v2 loan | address [`addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy`](https://preprod.cardanoscan.io/address/addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy) (retired) |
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

Blind end-user QA (Lace / Preprod): [`qa/README.md`](qa/README.md), plan
[`qa/QA.md`](qa/QA.md); latest run 5: 23/23 PASS on loan v3.

## Security & known limitations

- Protocol and Settings have not had an independent security review. Two
  independent external audits are required before any mainnet deployment.
- Report vulnerabilities privately — see [`SECURITY.md`](SECURITY.md).
- Threat model + fuzz coverage: [`spec/threat-model.md`](spec/threat-model.md).
- Single script input (double-satisfaction guard); Borrow/Repay validity window
  ≤ 1 h; pause blocks **Borrow** only — see [`docs/local-dev.md`](docs/local-dev.md#security).
- An external review flagged forged Offer/Active UTxOs at the script address
  (missing state token). **v3** adds Offer/Loan thread NFTs so authentic
  protocol UTxOs are distinguishable on-chain — [`spec/loan.md`](spec/loan.md).
- Same-origin `/api/blockfrost` keeps provider keys server-side. Never put chain
  keys in `VITE_*` or committed `.env`.

## Team

Joel Domenech, founder, solo builder (on-chain, off-chain, dApp, infra).

## Roadmap

Preprod is live for evaluation and the Cardano DevX Hackathon 2026. Mainnet is
**Coming soon** and remains blocked until the external-review bar above is met.
Loan **v3** (Offer/Loan thread NFTs) supersedes retired v2. Track changes in
[`CHANGELOG.md`](CHANGELOG.md).

## Licence

[Business Source License 1.1](https://mariadb.com/bsl11/) (BUSL-1.1). Licensor:
**Joel Domenech**. Licensed Work: **Kolatra** (c) 2026 Joel Domenech.

Non-production use is allowed (evaluation, testing, education, and
judging/promotion for the Cardano DevX Hackathon 2026). **No production or
commercial use** under this grant. On **2028-01-01** the Change License becomes
**Apache License, Version 2.0**. Full terms: [`LICENSE`](LICENSE).
