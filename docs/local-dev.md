# Local development, Pages, and project detail

Short entry point: [`README.md`](../README.md).

## Try it (detail)

```bash
cp .env.example .env.local
# Paste ONE server-side key (never into committed `.env`, never VITE_):
#   DEMETER_API_KEY=…          # recommended (Demeter Blockfrost-compatible)
#   BLOCKFROST_PROJECT_ID=…    # temporary fallback
just frontend
```

**Provider note:** Prefer `DEMETER_API_KEY`. Blockfrost is shutting down —
**preprod** API ends **30 Dec 2026**, **mainnet** ends **31 Jan 2027**.

Public Settings (`VITE_SETTINGS_*`) are filled from
[`deployments/preprod.json`](../deployments/preprod.json) when present. No
`MNEMONIC` is required to run the dApp.

### Local faucet proxy

When `FAUCET_MNEMONIC` is **unset**, Vite’s faucet middleware proxies
`/api/test-assets/*` to **https://app.kolatra.com** so local UI can use the
hosted cosign/eligibility without a local faucet key. When set, handlers run
locally with that mnemonic.

## Preprod deployment

Machine-readable source of truth:
[`deployments/preprod.json`](../deployments/preprod.json).

| Field | Value |
|-------|-------|
| Protocol | v3 (Offer/Loan thread NFTs, native-asset collateral, partial fills) |
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` (`settings`) |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `7511a991830498eacc05c0927a998f7c55ae7fb6678ebe7549534a68` |
| Loan script address | `addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Lifecycle offer (partial) | [`a0a290df…7434`](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| Lifecycle borrow fill 1 | [`6e38bba9…53f9`](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| Lifecycle borrow fill 2 | [`427a0d89…28b5`](https://preprod.cardanoscan.io/transaction/427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5) |
| Lifecycle repay | [`4c7b76f1…4190`](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |
| Lifecycle claim | [`78f96c87…7789`](https://preprod.cardanoscan.io/transaction/78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789) |
| Lifecycle cancel | [`a70b83f8…1bde`](https://preprod.cardanoscan.io/transaction/a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde) |

### Redeploy Settings (operators)

Needs `DEMETER_API_KEY` + funded `MNEMONIC` in `.env.local` or `off-chain/.env`:

```bash
just ensure-deploy-env    # prints funding_address only
just deploy-preprod       # settings-init + deployments/preprod.{json,md}
```

### Read-only preprod status

```bash
just preprod-status
```

## Hackathon checklist

- [ ] Clone repo; install [Node.js 22+](https://nodejs.org),
      [Aiken v1.1.24](https://aiken-lang.org), [just](https://github.com/casey/just)
- [ ] `just build`
- [ ] `just test` (or `just test-unit` without Yaci)
- [ ] `cp .env.example .env.local` → paste `DEMETER_API_KEY`
- [ ] `just frontend` → Lace on Preprod → Offer / Borrow / Repay
- [ ] Optional: **Get test assets** (1000 `$KOL` + demo NFTs)
- [ ] Skim [`docs/demo.md`](./demo.md) and [`spec/loan.md`](../spec/loan.md)
- [ ] Confirm lifecycle txs in [`deployments/preprod.json`](../deployments/preprod.json)

## Architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    Wallet[CIP-30 wallet]
    UI[Vite React dApp]
  end
  subgraph pages [Cloudflare Pages]
    Proxy["/api/blockfrost proxy"]
    Static[landing static site]
  end
  subgraph chain [Cardano preprod]
    Loan[Loan validator]
    Settings[Settings NFT]
  end
  Wallet --> UI
  UI --> Proxy
  Proxy --> BF[Demeter / Blockfrost]
  BF --> Loan
  BF --> Settings
  Loan -.->|ref input pause_protocol| Settings
  Static -.->|CTA| UI
```

```
kolatra/
├── on-chain/          # Aiken loan validator
├── off-chain/         # MeshJS builders + Settings
├── blueprint/         # CIP-57 plutus.json
├── spec/              # protocol + threat model
├── frontend/          # dApp + Pages Functions
├── landing/           # static kolatra.com
├── docs/              # demo, judges, keeper, local-dev
├── deployments/       # public preprod refs
└── qa/                # blind QA plan + run reports
```

## Security

- **Single script input:** every loan spend requires exactly one input whose
  payment credential is this script (double-satisfaction guard).
- **Bounded validity:** Borrow / Repay need a Finite upper bound with width ≤ 1 h.
- **Pause:** Settings `pause_protocol` blocks **Borrow** only.
- **Settings:** IOG contracts-library (beta; no independent security review yet).
- **v3:** Offer/Loan thread NFTs authenticate protocol UTxOs — see [`spec/loan.md`](../spec/loan.md).
- **Threat model:** [`spec/threat-model.md`](../spec/threat-model.md).
- **Proxy:** same-origin `/api/blockfrost` keeps keys server-side. Never put chain
  keys in `VITE_*` or committed `.env`.

## Prior work

| Kind | Component | Notes |
|------|-----------|-------|
| **Reused** | [cardano-init](https://github.com/input-output-hk/cardano-init) scaffold | First commit; repo layout, `just`, Yaci. |
| **Reused** | IOG [contracts-library](https://github.com/input-output-hk/contracts-library) Settings | Pause NFT for Borrow. |
| **Reused** | [MeshJS](https://meshjs.dev) / [Aiken](https://aiken-lang.org) | Mesh 2.0.1; Aiken v1.1.24. |
| **Original** | Loan validator + Mesh builders + dApp + landing | v3 thread NFTs + native-asset collateral + partial fills. |

## Frontend & landing (Cloudflare Pages)

| Site | Root | Build | Output | Node |
|------|------|-------|--------|------|
| **app.kolatra.com** | `frontend` | `cd .. && bash scripts/pages-build-frontend.sh` | `dist` | 22 |
| **kolatra.com** | `landing` | _(empty)_ | `.` | n/a |

Full env / secrets: [`frontend/README.md`](../frontend/README.md),
[`landing/README.md`](../landing/README.md).
