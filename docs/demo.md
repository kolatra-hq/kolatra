# Preprod demo walkthrough (~3 minutes)

Judge path for the recorded Cardano **preprod** v2 lifecycle. Every transaction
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

Lender locks principal at the v2 loan script with an `Offer` datum (native-asset
collateral price + `min_fill`).

| | |
|--|--|
| **Tx** | `a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| **Action** | dApp: **Create offer** (native asset + price + min fill). CLI: `just lifecycle-preprod`. |
| **Expected state** | New UTxO at loan script `addr_test1wpz6…3fcy` with datum `Offer` (`lender`, `principal_total`, `rate_bps`, `duration_ms`, collateral asset, `price_num`/`price_den`, `min_fill`) and lovelace = remaining principal. |

Recorded parameters: principal **20 ADA**, rate **1000 bps**, duration **1 h**,
collateral **$KOL** at **2 units / ADA**, min fill **5 ADA**.

---

## 3. Borrow (partial fill 1)

First borrower fills **5 ADA**; offer continues with reduced principal.

| | |
|--|--|
| **Tx** | `6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| **Action** | dApp: **Borrow** amount on the open offer. CLI: first fill in `just lifecycle-preprod`. |
| **Expected state** | Spent Offer; Active UTxO holds exact required `$KOL` qty (+ ~1.46 ₳ min-UTxO companion); continuing Offer with `principal_total` reduced by the fill. |

---

## 4. Borrow (partial fill 2)

Second wallet fills another **5 ADA** against the continuing Offer.

| | |
|--|--|
| **Tx** | `427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5) |
| **Expected state** | Second independent Active loan; Offer continues with remaining principal. |

---

## 5. Repay

Borrower 1 returns principal + interest; collateral asset unlocked.

| | |
|--|--|
| **Tx** | `4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |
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
| **Offer tx** | `9ab297c884ee7f888c858af06e56e5b91e61b539b3e55757eb80729d331a820a` |
| **Cardanoscan (offer)** | [preprod tx](https://preprod.cardanoscan.io/transaction/9ab297c884ee7f888c858af06e56e5b91e61b539b3e55757eb80729d331a820a) |
| **Borrow tx** | `420c0331d242df108b8888e6ad142d96ebf79fcd6b63bffe7ce1cb6074ed8753` |
| **Cardanoscan (borrow)** | [preprod tx](https://preprod.cardanoscan.io/transaction/420c0331d242df108b8888e6ad142d96ebf79fcd6b63bffe7ce1cb6074ed8753) |
| **Claim tx** | `78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789` |
| **Cardanoscan (claim)** | [preprod tx](https://preprod.cardanoscan.io/transaction/78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789) |
| **Expected state** | After deadline, lender receives collateral asset (+ companion ADA); Active UTxO spent. |

---

## 7. Cancel remainder

Lender cancels the unlent remainder of the partial-fill Offer.

| | |
|--|--|
| **Tx** | `a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde` |
| **Cardanoscan** | [preprod tx](https://preprod.cardanoscan.io/transaction/a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde) |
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
