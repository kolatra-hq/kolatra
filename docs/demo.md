# Preprod demo walkthrough (~3 minutes)

Judge path for the recorded Cardano **preprod** lifecycle. Every transaction
hash below is taken from [`deployments/preprod.json`](../deployments/preprod.json)
(never invent hashes). Claim and Cancel are omitted: they are not recorded in
that file.

**Prerequisites:** CIP-30 wallet on Preprod (Lace recommended and tested), faucet tADA, and a server-side
`DEMETER_API_KEY` (recommended) or temporary `BLOCKFROST_PROJECT_ID` in
`.env.local` — see [README Try it](../README.md#try-it).

| Mode | How |
|------|-----|
| **Recorded (read-only)** | `just demo` — prints each step, tx hash, and Cardanoscan link from `deployments/preprod.json` (no API key, no `MNEMONIC`) |
| **dApp** | `just frontend` (local Vite) |
| **CLI smoke** | Operators with funded `MNEMONIC`: `just smoke-preprod` (offer → borrow → repay) |

Public Settings / loan addresses: [Preprod deployment](../README.md#preprod-deployment).

---

## 1. Settings launch

Protocol Settings NFT (IOG contracts-library) on preprod — reference input for
`pause_protocol` on Borrow.

| | |
|--|--|
| **Tx** | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| **Action** | Operator: `just deploy-preprod` (settings-init). Judges: open the explorer link; no wallet step required. |
| **Expected state** | Settings script UTxO holds the Settings NFT (`policy` `7c9c9d3f…eee0`, token name `73657474696e6773` / `settings`) at `addr_test1wp7fe…84es`. Datum exposes `ProtocolSettings` with `pause_protocol` false after init. Loan validator is parameterised by that NFT. |

---

## 2. Offer

Lender locks principal at the loan script with an `Offer` datum.

| | |
|--|--|
| **Tx** | `330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b) |
| **Action** | dApp: **Create Offer** (sign with lender wallet). CLI: first step of `just smoke-preprod`. |
| **Expected state** | New UTxO at loan script `addr_test1wz6az…k5w0` with datum `Offer` (`lender`, `principal`, `rate_bps`, `duration_ms`, `min_collateral`) and lovelace ≥ principal. Appears as an open offer in the market. |

Smoke parameters used for this recorded tx: principal **5 ADA**, rate **1000 bps**,
duration **1 h**, min collateral **8 ADA**.

---

## 3. Borrow

Borrower accepts the Offer: locks collateral, receives principal, Offer → Active.

| | |
|--|--|
| **Tx** | `6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f) |
| **Action** | dApp: **Borrow** on the open offer (sign with borrower wallet; Settings must not pause Borrow). CLI: second step of `just smoke-preprod`. |
| **Expected state** | Spent Offer UTxO; continuing UTxO at the same loan script address with datum `Active` (`lender` / `borrower`, copied principal + rate, `start_time`, `deadline = start_time + duration_ms`, `collateral`). Borrower received ≥ principal. Badge moves toward **active**. |

Recorded smoke locked **8 ADA** collateral.

---

## 4. Repay

Borrower returns principal + interest; collateral unlocked; loan closed.

| | |
|--|--|
| **Tx** | `b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b) |
| **Action** | dApp: **Repay** on the active loan (review interest + deadline, then sign). CLI: third step of `just smoke-preprod`. |
| **Expected state** | Active UTxO spent; **no** continuing loan UTxO at that script payment credential. Lender received ≥ principal + interest (accrued to the Finite validity **upper** bound); borrower received ≥ collateral. Loan shows **repaid**. |

Interest formula:
`ceil(principal * rate_bps * elapsed_ms / (10_000 * 31_536_000_000))` —
see [`spec/loan.md`](../spec/loan.md).

---

## Not in this recording

**Claim** (after deadline) and **Cancel** (unfilled Offer) are supported in the
dApp and validator, but no Claim/Cancel transaction hashes are present in
`deployments/preprod.json`. Do not invent explorer links for them.

---

## Source of truth

| Artifact | Path |
|----------|------|
| Machine-readable hashes | [`deployments/preprod.json`](../deployments/preprod.json) |
| Human table | [`deployments/preprod.md`](../deployments/preprod.md) |
| Protocol rules | [`spec/loan.md`](../spec/loan.md) |

Integrity check (local / CI): `just check-demo-docs` asserts every 64-hex tx hash
in this file appears in `deployments/preprod.json`.  
Terminal dump of the same steps: `just demo` (`scripts/demo-recorded.mjs`).
