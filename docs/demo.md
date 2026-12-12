# Preprod demo walkthrough (~3 minutes)

Judge path for the recorded Cardano **preprod** loan lifecycle. Every transaction
hash below is taken from [`deployments/preprod.json`](../deployments/preprod.json)
(never invent hashes).

**Prerequisites:** CIP-30 wallet on Preprod (Lace recommended and tested), faucet tADA, and a server-side
`DEMETER_API_KEY` (recommended) or temporary `BLOCKFROST_PROJECT_ID` in
`.env.local` — see [README Quickstart](../README.md#quickstart).

| Mode | How |
|------|-----|
| **Recorded (read-only)** | `just demo` — prints each step, tx hash, and Cardanoscan link from `deployments/preprod.json` (no API key, no `MNEMONIC`) |
| **dApp** | `just frontend` (local Vite) |
| **CLI lifecycle** | Operators with funded `MNEMONIC`: `just lifecycle-preprod` (partial fills → repay → claim → cancel) |

Public Settings / loan addresses: [Preprod deployment](./local-dev.md#preprod-deployment) ·
[`deployments/preprod.json`](../deployments/preprod.json).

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

## 2. Offer (partial-fill sized)

Lender locks principal at the loan script with an `Offer` datum (native-asset
collateral price + `min_fill`).

| | |
|--|--|
| **Tx** | `409f50e729925cd54270ad263b8ccfe95daea61b292d08d3a6f475056b616cc2` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/409f50e729925cd54270ad263b8ccfe95daea61b292d08d3a6f475056b616cc2) |
| **Action** | dApp: **Create offer** (native asset + price + min fill). CLI: `just lifecycle-preprod`. |
| **Expected state** | New UTxO at loan script `addr_test1wpz6…3fcy` with datum `Offer` (`lender`, `principal_total`, `rate_bps`, `duration_ms`, collateral asset, `price_num`/`price_den`, `min_fill`) and lovelace = remaining principal. |

Recorded parameters: principal **20 ADA**, rate **1000 bps**, duration **1 h**,
collateral **$KOL** at **2 units / ADA**, min fill **5 ADA**.

---

## 3. Borrow (partial fill 1)

First borrower fills **5 ADA**; offer continues with reduced principal.

| | |
|--|--|
| **Tx** | `2771c2c89ed1f880fe4600e142fd0fd1157939aaacd0006a6f0064737d43fe45` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/2771c2c89ed1f880fe4600e142fd0fd1157939aaacd0006a6f0064737d43fe45) |
| **Action** | dApp: **Borrow** amount on the open offer. CLI: first fill in `just lifecycle-preprod`. |
| **Expected state** | Spent Offer; Active UTxO holds exact required `$KOL` qty (+ ~1.46 ₳ min-UTxO companion); continuing Offer with `principal_total` reduced by the fill. |

---

## 4. Borrow (partial fill 2)

Second wallet fills another **5 ADA** against the continuing Offer.

| | |
|--|--|
| **Tx** | `2c3b6b438e15bf192aa9e331da08478543e9ec50d2a47b0e338df372fc320927` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/2c3b6b438e15bf192aa9e331da08478543e9ec50d2a47b0e338df372fc320927) |
| **Expected state** | Second independent Active loan; Offer continues with remaining principal. |

---

## 5. Repay

Borrower 1 returns principal + interest; collateral asset unlocked.

| | |
|--|--|
| **Tx** | `32b1564100ee904d0e11ba7abfdbab7bf888aec688ffe7cff51dfc5b1f773efb` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/32b1564100ee904d0e11ba7abfdbab7bf888aec688ffe7cff51dfc5b1f773efb) |
| **Action** | dApp: **Repay** on the active loan. CLI: repay step of lifecycle. |
| **Expected state** | Active UTxO spent; lender received ≥ principal + interest (accrued to the Finite validity **upper** bound); borrower received collateral asset + companion ADA. |

Interest formula:
`ceil(principal * rate_bps * elapsed_ms / (10_000 * 31_536_000_000))` —
see [`spec/loan.md`](../spec/loan.md).

---

## 6. Claim (after short deadline)

Separate short-duration offer → borrow → wait → lender **Claim**.

| | |
|--|--|
| **Offer tx** | `0b872eddaa31a30828a0d81f3cb42366cbe6e6eb29333bce665c625a849e6ebe` |
| **Cardanoscan (offer)** | [preprod tx](https://preprod.cardanoscan.io/transaction/0b872eddaa31a30828a0d81f3cb42366cbe6e6eb29333bce665c625a849e6ebe) |
| **Borrow tx** | `200f083861ea72c14ee32643409fa566e253705e9e858c14bfbddfa2fc506861` |
| **Cardanoscan (borrow)** | [preprod tx](https://preprod.cardanoscan.io/transaction/200f083861ea72c14ee32643409fa566e253705e9e858c14bfbddfa2fc506861) |
| **Claim tx** | `c215210b702e438cbe479714f2fd3ec0c9b5ef3dd0421b564cc361a2016de3f8` |
| **Cardanoscan (claim)** | [preprod tx](https://preprod.cardanoscan.io/transaction/c215210b702e438cbe479714f2fd3ec0c9b5ef3dd0421b564cc361a2016de3f8) |
| **Expected state** | After deadline, lender receives collateral asset (+ companion ADA); Active UTxO spent. |

---

## 7. Cancel remainder

Lender cancels the unlent remainder of the partial-fill Offer.

| | |
|--|--|
| **Tx** | `3a8d699dd4526d198f8b3d75c7ae92efe599b9e3c04362f212952d1656ef8bef` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/3a8d699dd4526d198f8b3d75c7ae92efe599b9e3c04362f212952d1656ef8bef) |
| **Expected state** | Remaining Offer UTxO spent; lender receives ≥ remaining `principal_total`. |

---

## Source of truth

| Artifact | Path |
|----------|------|
| Machine-readable hashes | [`deployments/preprod.json`](../deployments/preprod.json) |
| Human table | [`deployments/preprod.md`](../deployments/preprod.md) |
| Protocol rules | [`spec/loan.md`](../spec/loan.md) |

Integrity check (local / CI): `just check-demo-docs` asserts every 64-hex tx hash
in this file appears in `deployments/preprod.json` with a Cardanoscan link.
