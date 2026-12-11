# Judge artifact map

Pointers from common judging axes to artifacts in this repository. Facts and
locations only — draw your own conclusions from the linked material.

| Criterion | Where to look |
|-----------|----------------|
| **Technical execution** | On-chain loan validator [`on-chain/`](../on-chain/) (Aiken); Mesh builders [`off-chain/`](../off-chain/); CIP-30 dApp [`frontend/`](../frontend/); static site [`landing/`](../landing/); CI jobs in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (`unit`, `e2e`, `frontend`, `landing`, `pages-build` → `ci-ok`). Protocol rules: [`spec/loan.md`](../spec/loan.md). |
| **Innovation / applicability** | Fixed-rate, fixed-term collateralised lending pitch and lifecycle in the root [`README.md`](../README.md); Settings-gated **Borrow** only ([`spec/loan.md`](../spec/loan.md)); market / create / my-loans UX in [`frontend/src/`](../frontend/src/). |
| **Completion** | Hackathon checklist in [`docs/local-dev.md`](./local-dev.md#hackathon-checklist); recorded preprod Settings + Offer → Borrow → Repay walkthrough [`docs/demo.md`](./demo.md); machine-readable refs [`deployments/preprod.json`](../deployments/preprod.json); hosted paths under [Live](../README.md#live). |
| **Security** | Double-satisfaction / validity / pause notes in [`docs/local-dev.md`](./local-dev.md#security); threat model + fuzz coverage [`spec/threat-model.md`](../spec/threat-model.md); same-origin Blockfrost proxy + rate limit ([`frontend/functions/api/blockfrost/`](../frontend/functions/api/blockfrost/), [`frontend/README.md`](../frontend/README.md)); optional GA only after consent ([`frontend/README.md`](../frontend/README.md#optional-analytics-ga4)). |
| **cardano-init / contracts-library** | Reused vs original table in [`docs/local-dev.md` Prior work](./local-dev.md#prior-work); Settings dependency via IOG contracts-library (`@contracts-library/meshjs` in off-chain; `input-output-hk/contracts-library-aiken` in on-chain); scaffold origin [cardano-init](https://github.com/input-output-hk/cardano-init). |

## Quick verification paths

| Goal | Command or link |
|------|-----------------|
| Unit + typecheck (no Yaci) | `just test-unit` |
| Full local CI-equivalent | `just test` |
| Frontend tests | `just test-frontend` |
| Landing HTML / link smoke | `just check-landing` |
| Demo tx hashes ⊆ preprod.json | `just check-demo-docs` |
| Preprod explorer table | [`docs/local-dev.md` Preprod deployment](./local-dev.md#preprod-deployment) · [`deployments/preprod.json`](../deployments/preprod.json) |

Versions used in-tree (for attribution checks): Aiken **v1.1.24** (CI / Pages pin),
`@meshsdk/core` **2.0.1**, `@contracts-library/meshjs` **0.2.0**,
`input-output-hk/contracts-library-aiken` **v0.1.0**.
