# Kolatra — black-box QA guide

Kolatra is a fixed-rate, fixed-term collateralised lending dApp on Cardano
(**v2**): lenders post Offers with ADA principal and a **native-asset**
collateral (never ADA); borrowers lock the required asset quantity (partial
fills allowed), then repay or the lender claims after the deadline.

**Live under test:** https://app.kolatra.com (Cardano **preprod**). Use **Lace**
on Preprod (recommended and tested). Do **not** use mainnet. Never put seeds or
private keys in this report.

This document is self-contained for a QA agent with **zero** project knowledge.
Follow labels and values **literally**. Tools: desktop browser + Lace (Preprod).
Report **PASS** or **FAIL** per case. Capture **full-page** screenshots at
**desktop width ≈1280px** with the **exact filenames** below.

---

## Collateral = native asset (never ADA)

- Loan collateral is a native asset (`policy` + `name`) chosen on **Create offer**.
- Required qty = `ceil(fill_lovelace * price_num / price_den)`.
- ~1.46 ₳ min-UTxO that travels with the token is **not** collateral (returns with
  the asset on Repay / to lender on Claim).
- **Get test assets** (preprod-only) mints **1000 `$KOL`** + missing
  **KolatraDemoNft1–3** under the **faucet-gated** policy
  (`deployments/preprod.json` `testAssets.policyId`, API co-sign, 24h cooldown,
  &lt;1000 KOL). Seeded Market offers use the same policy. NFT mode uses those
  fixed demo NFT names.
- Existing v1 Active loans (ADA collateral) remain visible for **Repay** / **Claim**
  only; new Offers are v2-only.

---

## Funding (exact faucet)

1. Open **https://docs.cardano.org/cardano-testnets/tools/faucet**
2. Environment: **Preprod** (pre-production).
3. Paste your Lace **Preprod** receive address (`addr_test1…`).
4. Click **Receive test ada**. Wait until Lace shows the balance.

**How much tADA for a full single-wallet run:** fund **≥ 50 tADA** before starting,
then click **Get test assets** once before Create offer / Borrow.

| Use | Amount |
|-----|--------|
| Offer A (QA-06 claim path) principal | 5 ₳ |
| Offer B (QA-03→05 repay path) principal | 5 ₳ |
| Offer C (QA-07 cancel) principal | 5 ₳ |
| Fees + mint (QA-10) + tip | ≈ 5–10 ₳ |
| **Total recommended** | **≥ 50 tADA** + minted `$KOL` |

Same Lace account as lender **and** borrower is OK for this smoke.

---

## Exact form values (pinned)

From `CreateOffer` / `MarketList` labels. Rate is **APR (%)** in the UI (not bps).
App converts: 10% → 1000 bps.

| Field label | Value |
|-------------|--------|
| **Principal (ADA)** | `5` |
| **APR (%)** | `10` |
| **Duration (hours)** | see path below |
| **Min fill (ADA)** | `5` (NFT mode locks min fill = principal) |
| **Collateral asset** | `$KOL` (after **Get test assets**) |
| **Collateral units per ADA** | `2` |
| Market **Borrow amount (ADA)** | `5` (or leave blank for full remaining) |

### Shortest duration (app + validator)

- App: `Duration (hours)` must be a **positive** number (`hours > 0`). Fractions allowed.
- **Pinned shortest for QA-06 (Claim):** **Duration (hours) = `0.025`** → **90 seconds**.
- **Pinned for repay path (QA-03→05):** **Duration (hours) = `1`**.

**QA-06 wait:** after Borrow A is confirmed, wait **≥ 2 minutes** (90s term + ≥30s
tip/block buffer), then **Refresh** on **My loans** until **Claim** is enabled.

---

## Recommended run order (overlap QA-06 wait)

1. **QA-01** → **QA-02** → **QA-10** (mint test assets early)
2. **Start QA-06 early:** Create Offer A (`Duration (hours)=0.025`, `$KOL`) → Borrow A → note wall-clock time → continue while waiting
3. **QA-03** Offer B (`Duration (hours)=1`) → **QA-04** Borrow B → **QA-05** Repay B
4. **QA-07** Create Offer C → Cancel C
5. **Finish QA-06:** after ≥2 minutes from Borrow A, Claim A
6. **QA-08** → **QA-09** → **QA-11**

**QA-07 needs its own separate offer (Offer C).** Do not cancel Offer A (needed for Claim) or Offer B (repay path).

**Cardanoscan (preprod):** https://preprod.cardanoscan.io/ — open the dApp **View on Cardanoscan** link for each success.

**Screenshot rules:** full page (or full first viewport if short), desktop ~1280px, PNG. Exact filenames below.

---

## Cases

### QA-01 — Load dApp (disconnected) + public Market/History

| | |
|--|--|
| **ID** | QA-01 |
| **Preconditions** | Lace installed; **not** connected to the site. |
| **Steps** | 1. Open https://app.kolatra.com. 2. Wait until the page finishes loading. 3. If an analytics banner appears, click **Decline** or **Accept** (note which). 4. Confirm compact top bar: brand **Kolatra**, network selector button (Cardano logo + **Preprod**), button **Connect wallet**. Optional: open the selector — **Cardano Preprod** selected/selectable; other rows greyed with **Coming soon**. 5. Confirm tabs **Market** (default) and **History** are visible **without** connecting. 6. Click **Market** — open offers table or empty copy loads (one `/api/market` request). 7. Click **History** — history rows or empty/loading/cached notice; one `/api/history` request. 8. Confirm secondary **Get test assets** shows hint *Connect Lace on Preprod to enable Get test assets.* (button disabled). |
| **Expected** | Compact shell; Market/History usable disconnected; Create offer / My loans hidden until connect; History must **not** show a red **429** error banner. |
| **PASS when** | Expected chrome visible **and** Market/History work without wallet. |
| **FAIL** | Blank page; Market/History require connect; Create offer visible while disconnected; History shows a red 429. |
| **Screenshots** | `QA-01_dapp_disconnected.png` |

### QA-02 — Connect Lace (preprod)

| | |
|--|--|
| **ID** | QA-02 |
| **Preconditions** | QA-01 OK; Lace unlocked on **Preprod**. |
| **Steps** | 1. Click top-bar **Connect wallet**. 2. In the picker modal, confirm Lace badge **Recommended**. 3. Click **Lace**. 4. Approve the connection in the Lace extension. |
| **Expected** | Modal closes; shortened `addr_test1…` address visible; header ADA = **on-chain** spendable; tabs **Market**, **History**, **Create offer**, **My loans**. |
| **PASS when** | Connected address visible **and** tab **Market** is clickable. |
| **FAIL** | No error and no connect; wrong-network banner while Lace is Preprod. |
| **Screenshots** | `QA-02_lace_connected.png` |

### QA-10 — Get test assets (preprod only; run early)

| | |
|--|--|
| **ID** | QA-10 |
| **Preconditions** | Connected on Preprod. |
| **Steps** | 1. Find secondary **Get test assets**. 2. Click **Get test assets**. 3. Approve mint in Lace. 4. Open **View on Cardanoscan**; in Lace confirm **$KOL** (1000) + one `KolatraTestNft…`. |
| **Expected** | Success banner + Cardanoscan link; assets in Lace. Must **not** appear on mainnet. |
| **PASS when** | Mint success UI **and** both assets visible in Lace. |
| **FAIL** | Button missing on preprod; mint fails silently. |
| **Screenshots** | `QA-10_test-assets_minted.png` |
| **Tx** | _______________ |

### QA-06 (start) — Short offer + borrow (Claim path Offer A)

Run this **before** QA-03 so the wait overlaps later cases.

| | |
|--|--|
| **ID** | QA-06 (start) |
| **Preconditions** | QA-02 + QA-10 OK; ≥50 tADA + `$KOL`. |
| **Steps** | 1. Tab **Create offer**. 2. **Principal (ADA)**=`5`, **APR (%)**=`10`, **Duration (hours)**=`0.025`, **Min fill (ADA)**=`5`, asset **$KOL**, **Collateral units per ADA**=`2`. 3. **Review offer** → **Sign in wallet**. 4. Wait for **Offer submitted:** + Cardanoscan. 5. Tab **Market** → **Refresh**. 6. On the new Open offer, set borrow amount `5` (or blank). 7. **Borrow** → sign. 8. Wait for **Borrow submitted:**. 9. Note the time — wait **≥ 2 minutes** before finishing Claim. |
| **PASS when (this half)** | Offer A + Borrow A each show Cardanoscan; Market no longer lists that offer (or remaining principal is 0). |
| **Tx Offer A** | _______________ |
| **Tx Borrow A** | _______________ |

### QA-03 — Create offer (repay path Offer B)

| | |
|--|--|
| **ID** | QA-03 |
| **Preconditions** | Connected; `$KOL` available. |
| **Steps** | 1. Tab **Create offer**. 2. **Principal (ADA)**=`5`, **APR (%)**=`10`, **Duration (hours)**=`1`, **Min fill**=`5`, `$KOL`, units/ADA=`2`. 3. **Review offer** → sign. |
| **Expected** | Banner **Offer submitted:** + Cardanoscan. Market row shows remaining principal, collateral asset/price, min fill, State **Open**. |
| **PASS when** | Success banner + offer row on Market. |
| **Screenshots** | `QA-03_create-offer_confirmed.png` |
| **Tx** | _______________ |

### QA-04 — Borrow (Offer B)

| | |
|--|--|
| **ID** | QA-04 |
| **Preconditions** | Offer B open; wallet holds enough `$KOL` for required qty. |
| **Steps** | 1. Tab **Market**. 2. On Offer B, borrow amount `5`. 3. Confirm UI shows exact collateral required + ~1.46 ₳ min-ADA note. 4. **Borrow** → sign. |
| **Expected** | **Borrow submitted:** + Cardanoscan. **My loans** → **As borrower** lists the loan with **Repay**. |
| **PASS when** | Borrow success + loan listed under As borrower. |
| **Screenshots** | `QA-04_borrow_confirmed.png` |
| **Tx** | _______________ |

### QA-05 — Repay (Offer B)

| | |
|--|--|
| **ID** | QA-05 |
| **Preconditions** | Active borrower loan from QA-04; enough ADA for principal + interest + fees. |
| **Steps** | 1. Tab **My loans** → **As borrower**. 2. **Repay** → review → sign. |
| **Expected** | **Repay submitted:** + Cardanoscan. Loan leaves active borrower list. Collateral `$KOL` returned. |
| **PASS when** | Repay success banner with Cardanoscan. |
| **Screenshots** | `QA-05_repay_confirmed.png` |
| **Tx** | _______________ |

### QA-07 — Cancel unfilled offer (Offer C — separate)

| | |
|--|--|
| **ID** | QA-07 |
| **Preconditions** | Must create a **new** Offer C. |
| **Steps** | 1. Create Offer C (same form as QA-03). 2. **My loans** → **As lender — open offers**. 3. **Cancel** → sign. |
| **Expected** | **Cancel submitted:** + Cardanoscan. Offer C gone from Market. |
| **PASS when** | Cancel success + Offer C no longer listed. |
| **Screenshots** | `QA-07_cancel_confirmed.png` |
| **Tx** | _______________ |

### QA-06 (finish) — Claim after deadline (Offer A)

| | |
|--|--|
| **ID** | QA-06 (finish) |
| **Preconditions** | ≥ **2 minutes** since Borrow A; still connected as lender. |
| **Steps** | 1. **My loans** → **Refresh**. 2. Under **As lender — active**, **Claim** enabled. 3. **Claim** → sign. |
| **Expected** | **Claim submitted:** + Cardanoscan; lender receives `$KOL` (+ companion ADA). |
| **PASS when** | Claim success banner with Cardanoscan. |
| **Screenshots** | `QA-06_claim_confirmed.png` |
| **Tx Claim** | _______________ |

### QA-08 — Wrong network (mainnet Lace)

| | |
|--|--|
| **ID** | QA-08 |
| **Preconditions** | Disconnect if connected. Lace on **Mainnet**. |
| **Steps** | 1. Reload https://app.kolatra.com. 2. **Connect wallet** → **Lace**. |
| **Expected** | Connection refused; alert: *This wallet is on Mainnet. Switch it to Preprod and connect again.* |
| **PASS when** | That exact error (or clear equivalent) **and** wallet stays disconnected. |
| **Screenshots** | `QA-08_wrong-network_error.png` |
| **Cleanup** | Switch Lace back to **Preprod**; reconnect (**QA-02**). |

### QA-09 — Errors / empty market / contention

| | |
|--|--|
| **ID** | QA-09 |
| **Preconditions** | Connected on Preprod. |
| **Steps** | 1. Tab **Market**. 2. If empty, read empty copy. 3. If an open offer exists: attempt borrow with insufficient `$KOL` and read the error. 4. Optional: if another wallet just filled the same offer, confirm a clear refresh/retry message (eUTxO contention). |
| **Expected** | Empty copy or clear collateral / contention error — not a raw stack trace. |
| **PASS when** | Empty copy matches **or** error is clear and actionable. |
| **Screenshots** | `QA-09_market_empty_or_error.png` |

### QA-11 — Landing cross-check

| | |
|--|--|
| **ID** | QA-11 |
| **Preconditions** | None. |
| **Steps** | 1. Open https://kolatra.com. 2. Confirm marketing landing loads (brand **Kolatra**, hero). 3. Confirm copy mentions native-asset / fixed-rate lending (not ADA-collateral wording). |
| **Expected** | Landing loads; distinct from the dApp; brand present. |
| **PASS when** | Landing shows Kolatra brand and is not a blank page. |
| **Screenshots** | `QA-11_landing_home.png` |

---

## Results table (QA fills and returns)

| ID | PASS/FAIL | Screenshot files | Tx hash (if any) | Notes |
|----|-----------|------------------|------------------|-------|
| QA-01 | | `QA-01_dapp_disconnected.png` | — | Public Market+History |
| QA-02 | | `QA-02_lace_connected.png` | — | |
| QA-10 | | `QA-10_test-assets_minted.png` | | Mint early |
| QA-03 | | `QA-03_create-offer_confirmed.png` | | Offer B |
| QA-04 | | `QA-04_borrow_confirmed.png` | | Offer B |
| QA-05 | | `QA-05_repay_confirmed.png` | | Offer B |
| QA-06 | | `QA-06_claim_confirmed.png` | Offer A / Borrow A / Claim | Duration 0.025h; wait ≥2 min |
| QA-07 | | `QA-07_cancel_confirmed.png` | | Offer C separate |
| QA-08 | | `QA-08_wrong-network_error.png` | — | |
| QA-09 | | `QA-09_market_empty_or_error.png` | — | |
| QA-11 | | `QA-11_landing_home.png` | — | |

**QA agent:** _______________  
**Date (Europe/Madrid):** _______________  
**Browser / Lace version:** _______________  
