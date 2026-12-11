# Kolatra

[![ci](https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml/badge.svg)](https://github.com/kolatra-hq/kolatra/actions/workflows/ci.yml)

Fixed-rate, fixed-term **collateralised lending** on Cardano (**v2**). Lenders
post Offers with ADA principal, rate (bps), duration, a **native-asset**
collateral (never ADA), exact collateral price, and min fill; borrowers take
**partial fills**, lock the required asset quantity, then **Repay**, **Claim**
(after deadline), or the lender **Cancel**s an unlent remainder. Protocol pause
(IOG [contracts-library](https://github.com/input-output-hk/contracts-library)
Settings) gates **Borrow** only.

On-chain: Aiken · Off-chain: MeshJS · dApp: Vite + React (CIP-30) · Network default:
**preprod**.

## Try it

| Path | What |
|------|------|
| **https://app.kolatra.com** | Hosted dApp (preprod), when deployed |
| **https://kolatra.com** | Marketing site (static), when deployed |
| Local dApp | `just frontend` after a Demeter or Blockfrost key (below) |

**Public (no wallet):** open https://app.kolatra.com and use tabs **Market**
(open offers) and **History** (Offer / Borrowed / Repaid / Claimed / Cancelled
from the loan script address via `/api/blockfrost`). Connect a wallet only to
act (create, borrow, repay, claim, cancel, mint test assets).

**Wallet:** any CIP-30 wallet on **Preprod** (Lace recommended and tested). Fund
from the
[Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

```bash
cp .env.example .env.local
# Paste ONE server-side key (never into committed `.env`, never VITE_):
#   DEMETER_API_KEY=…          # recommended (Demeter Blockfrost-compatible)
#   BLOCKFROST_PROJECT_ID=…    # temporary fallback (see note below)
just frontend
```

**Provider note:** Prefer `DEMETER_API_KEY`. Blockfrost is shutting down —
**preprod** API ends **30 Dec 2026**, **mainnet** ends **31 Jan 2027**. Keep
`BLOCKFROST_PROJECT_ID` only as a temporary fallback until then.

Public Settings (`VITE_SETTINGS_*`) are filled from
[`deployments/preprod.json`](deployments/preprod.json) when present. No `MNEMONIC`
is required to run the dApp.

## Preprod deployment

| Field | Value |
|-------|-------|
| Protocol | v2 (native-asset collateral, partial fills) |
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` (`settings`) |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `45a1ad6569f67da669d11abc14cd7499b74defd43d6b8b43b45ccf7e` |
| Loan script address | `addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Settings launch tx | [`3e320bbb…2536`](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| Lifecycle offer (partial) | [`a0a290df…7434`](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| Lifecycle borrow fill 1 | [`6e38bba9…53f9`](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| Lifecycle borrow fill 2 | [`427a0d89…28b5`](https://preprod.cardanoscan.io/transaction/427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5) |
| Lifecycle repay | [`4c7b76f1…4190`](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |
| Lifecycle claim | [`78f96c87…7789`](https://preprod.cardanoscan.io/transaction/78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789) |
| Lifecycle cancel | [`a70b83f8…1bde`](https://preprod.cardanoscan.io/transaction/a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde) |

Machine-readable: [`deployments/preprod.json`](deployments/preprod.json).  
**Judge walkthrough** (Settings → Offer → fills → Repay / Claim / Cancel):
[`docs/demo.md`](docs/demo.md).

### Redeploy Settings (operators)

Needs `DEMETER_API_KEY` + funded `MNEMONIC` in `.env.local` or `off-chain/.env`:

```bash
just ensure-deploy-env    # prints funding_address only
just deploy-preprod       # settings-init + deployments/preprod.{json,md}
```

### Read-only preprod status

Inspect Settings pause and loan script UTxOs (decoded Offer/Active state) without
signing. Needs `DEMETER_API_KEY` or `BLOCKFROST_PROJECT_ID` in `.env.local` or
`off-chain/.env` — the key is never printed. No `MNEMONIC` required.

```bash
just preprod-status
```

## Hackathon checklist

- [ ] Clone repo; install [Node.js 22+](https://nodejs.org),
      [Aiken v1.1.24](https://aiken-lang.org), [just](https://github.com/casey/just)
- [ ] `just build`
- [ ] `just test` (unit + e2e) — needs
      [yaci-devkit](https://www.npmjs.com/package/@bloxbean/yaci-devkit) (`npm i -g @bloxbean/yaci-devkit`)
      and **JDK 21**. Shortcut without Yaci: `just test-unit`
- [ ] `cp .env.example .env.local` → paste `DEMETER_API_KEY` (recommended) or temporary `BLOCKFROST_PROJECT_ID`
- [ ] `just frontend` → connect Lace on Preprod (recommended and tested) → Offer / Borrow / Repay
- [ ] Optional preprod mint: `just mint-test-assets` or dApp **Get test assets** (1000 `$KOL` + NFT)
- [ ] Skim [`docs/demo.md`](docs/demo.md) (preprod lifecycle walkthrough) and [`spec/loan.md`](spec/loan.md)
- [ ] Confirm lifecycle txs on Cardanoscan ([Preprod deployment](#preprod-deployment))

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
├── on-chain/          # scaffold (cardano-init) — Aiken loan validator
├── off-chain/         # scaffold (cardano-init) — MeshJS builders + Settings
├── blueprint/         # scaffold (cardano-init) — CIP-57 plutus.json
├── spec/              # scaffold (cardano-init) — protocol spec
├── devnet/            # scaffold (cardano-init) — Yaci DevKit (e2e)
├── Justfile           # scaffold (cardano-init) — see note below
├── frontend/          # addition — dApp + Pages Function proxy
├── landing/           # addition — static kolatra.com
├── docs/              # addition — demo walkthrough, judges map
├── brand/             # addition — brand / lockup assets
├── deployments/       # addition — public preprod refs (safe to commit)
├── scripts/           # addition — Pages build + landing check
└── QA.md              # addition — black-box QA guide (Lace / preprod)
```

Scaffold `just` recipes (`build`, `test`, `devnet`, …) keep the same names and
are extended with frontend, deploy, and test-collateral recipes. Scaffold
sub-`Justfile`s and `devnet/scripts/devnet-test.sh` were adapted to the loan
validator (gift-card example removed).

## Loan lifecycle

```mermaid
stateDiagram-v2
  [*] --> Offer: lender locks principal
  Offer --> Active: Borrow (+ collateral)
  Offer --> [*]: Cancel
  Active --> [*]: Repay (principal + interest)
  Active --> [*]: Claim (after deadline)
```

| Step | Who | On-chain |
|------|-----|----------|
| **Offer** | Lender | Lock principal; fixed `rate_bps`, `duration_ms`, `min_collateral` |
| **Borrow** | Borrower | Deposit ≥ min collateral; start clock; Settings must not pause Borrow |
| **Repay** | Borrower | Return principal + interest to Finite validity **upper** bound |
| **Claim** | Lender | After deadline, take collateral |
| **Cancel** | Lender | Withdraw unfilled Offer |

Interest:
`ceil(principal * rate_bps * elapsed_ms / (10_000 * 31_536_000_000))`
(365-day year; elapsed to validity upper bound). Details:
[`spec/loan.md`](spec/loan.md).

## Testing

| Command | Coverage |
|---------|----------|
| `just build` | On-chain + off-chain + frontend |
| `just test` | Unit + e2e (full CI-equivalent local path) |
| `just test-unit` | Aiken fmt + tests; off-chain typecheck + unit tests (**no Yaci**) |
| `just test-e2e` | Yaci DevKit lifecycle + pause / double-script-input rejection |
| `just test-frontend` | Vitest + Testing Library (UI + proxy logic) |
| `just check-landing` | Static landing HTML / link smoke |
| `just check-demo-docs` | Demo tx hashes ⊆ `deployments/preprod.json`; `docs/judges.md` relative links exist |
| `just demo` | Read-only recorded preprod steps (hash + Cardanoscan) from `deployments/preprod.json` — no keys |
| CI `pages-build` | `bash scripts/pages-build-frontend.sh` in plain `node:22` (no `just`) |

CI jobs: `unit`, `e2e`, `frontend` (includes production preview Chromium smoke),
`landing`, `pages-build` → aggregate `ci-ok`.

## Security

- **Single script input:** every loan spend requires exactly one input whose
  payment credential is this script (double-satisfaction guard; stake ignored).
- **Bounded validity:** Borrow / Repay need a Finite upper bound with width ≤ 1 h;
  Repay accrues interest to that upper bound.
- **Pause:** Settings `pause_protocol` blocks **Borrow** only; Repay / Claim / Cancel still work.
- **Settings:** IOG contracts-library (beta, **not audited**); script hashes may change on v0.x.
- **Known limitation:** no thread / auth token — see [`spec/loan.md`](spec/loan.md).
- **Threat model:** attack surface, mitigations, and fuzz property coverage —
  [`spec/threat-model.md`](spec/threat-model.md).
- **Proxy:** same-origin `/api/blockfrost` keeps keys server-side (`DEMETER_API_KEY` recommended).
  Blockfrost fallback ends **30 Dec 2026** (preprod) / **31 Jan 2027** (mainnet).
  Best-effort in-memory limit per `CF-Connecting-IP` (`PROXY_RATE_LIMIT_PER_MIN`,
  default **300**/min, **0 = off**) returns **429** + `Retry-After` — isolate-local
  only, not global across Cloudflare. Default 300 leaves headroom for MeshJS
  multi-calls: a preprod Offer→Borrow→Repay measure used **56** provider calls
  (24+16+14), mostly `fetchUTxOs` wait polls — a 60/min default is too tight once
  the dApp also refreshes markets/loans, and `wrangler pages dev` shares one IP
  bucket. Production should also add a Cloudflare rate-limit rule on
  `/api/blockfrost*`. Never put chain keys in `VITE_*` or committed `.env`.
- **Optional analytics:** dApp may set public `VITE_GA_MEASUREMENT_ID` (empty =
  no gtag). Consent Mode v2 defaults denied; gtag loads only after Accept.
  Events are generic only (no addresses, tx hashes, amounts).

## Prior work

Only **new work** in this repository is judged (loan validator, Mesh builders, dApp,
landing, deploy path).

| Kind | Component | Notes |
|------|-----------|-------|
| **Reused** | [cardano-init](https://github.com/input-output-hk/cardano-init) scaffold | First commit; repo layout, `just` aggregation, Yaci DevKit wiring. Gift-card example removed. |
| **Reused** | IOG [contracts-library](https://github.com/input-output-hk/contracts-library) Settings | `@contracts-library/meshjs` **0.2.0** (off-chain); `input-output-hk/contracts-library-aiken` **v0.1.0** (on-chain). Pause NFT for Borrow. |
| **Reused** | [MeshJS](https://meshjs.dev) / [Aiken](https://aiken-lang.org) | `@meshsdk/core` **2.0.1**; Aiken **v1.1.24** (CI / Pages pin). |
| **Original** | Loan validator + Mesh loan builders | `on-chain/` loan spending validator; `off-chain/` Offer / Borrow / Repay / Claim / Cancel. |
| **Original** | dApp + landing + preprod deploy path | `frontend/` CIP-30 UI + Pages proxy; `landing/`; `deployments/preprod.*`; `docs/demo.md`. |

Judge-oriented artifact map: [`docs/judges.md`](docs/judges.md).

## Team

**Joel Domenech** — sole builder, Systems Architect
([@jowy81](https://github.com/jowy81)).

## Licence

[Business Source License 1.1](https://mariadb.com/bsl11/) (BUSL-1.1). Licensor:
**Joel Domenech**. Licensed Work: **Kolatra** (c) 2026 Joel Domenech.

Non-production use is allowed (evaluation, testing, education, and
judging/promotion for the Cardano DevEx Hackathon 2026). **No production or
commercial use** under this grant. On **2028-01-01** the Change License becomes
**Apache License, Version 2.0**.

Full terms: [`LICENSE`](LICENSE).

---

## Run locally (detail)

Prerequisites (CI versions): Node.js **22+**, Aiken **v1.1.24**, recent `just`.
For `just test` / `just test-e2e`: [yaci-devkit](https://www.npmjs.com/package/@bloxbean/yaci-devkit) + JDK **21**.

```bash
just build
just test              # or just test-unit (no Yaci)
just landing           # static site on :4173
just clean
```

dApp / env setup: [Try it](#try-it). Secrets stay in gitignored `.env.local` (or
`off-chain/.env`). The committed root `.env` is the connection seam only
(`CARDANO_NETWORK=preprod`, no keys).

## Frontend & landing (Cloudflare Pages)

| Site | Root | Build | Output | Node |
|------|------|-------|--------|------|
| **app.kolatra.com** | `frontend` | `cd .. && bash scripts/pages-build-frontend.sh` | `dist` | 22 |
| **kolatra.com** | `landing` | _(empty)_ | `.` | n/a |

Full env / secrets: [`frontend/README.md`](frontend/README.md),
[`landing/README.md`](landing/README.md).

## Spec & changelog

- Protocol: [`spec/loan.md`](spec/loan.md)
- Threat model: [`spec/threat-model.md`](spec/threat-model.md)
- Judge artifact map: [`docs/judges.md`](docs/judges.md)
- Changes: [`CHANGELOG.md`](CHANGELOG.md)
