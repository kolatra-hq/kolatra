# Kolatra — black-box QA guide

Kolatra is a fixed-rate, fixed-term collateralised lending dApp on Cardano: lenders post Offers, borrowers lock **ADA** collateral and take principal, then repay or the lender claims after the deadline.

**Live under test:** https://app.kolatra.com (Cardano **preprod**). Use **Lace** on Preprod (recommended and tested). Do **not** use mainnet. Never put seeds or private keys in this report.

This document is self-contained for a QA agent with **zero** project knowledge. Follow labels and values **literally**. Tools: desktop browser + Lace (Preprod). Report **PASS** or **FAIL** per case. Capture **full-page** screenshots at **desktop width ≈1280px** with the **exact filenames** below.

---

## Collateral = ADA (not the test NFT)

- Loan **Min collateral** / borrow collateral are **ADA** (lovelace). UI fields: **Min collateral (ADA)** and Market placeholder **Collateral ₳**.
- **Get test collateral** mints a separate preprod NFT `KolatraTestCollateral` for QA only. It is **not** used as loan collateral.
- Therefore **QA-10 is independent** of QA-04 (Borrow). Do **not** require the NFT before borrowing.

---

## Funding (exact faucet)

1. Open **https://docs.cardano.org/cardano-testnets/tools/faucet**
2. Environment: **Preprod** (pre-production).
3. Paste your Lace **Preprod** receive address (`addr_test1…`).
4. Click **Receive test ada**. Wait until Lace shows the balance.

**How much tADA for a full single-wallet run:** fund **≥ 50 tADA** before starting.

| Use | Amount |
|-----|--------|
| Offer A (QA-06 claim path) principal | 5 ₳ |
| Borrow A collateral | 8 ₳ |
| Offer B (QA-03→05 repay path) principal | 5 ₳ |
| Borrow B collateral | 8 ₳ |
| Offer C (QA-07 cancel only — **separate**) principal | 5 ₳ |
| Fees + mint (QA-10) + tip | ≈ 5–10 ₳ |
| **Total recommended** | **≥ 50 tADA** |

Same Lace account as lender **and** borrower is OK for this smoke.

---

## Exact form values (pinned)

From `CreateOffer` / `MarketList` labels. Rate is **APR (%)** in the UI (not bps). App converts: 10% → 1000 bps.

| Field label | Value |
|-------------|--------|
| **Principal (ADA)** | `5` |
| **APR (%)** | `10` |
| **Duration (hours)** | see path below |
| **Min collateral (ADA)** | `8` |
| Market **Collateral ₳** (borrow) | `8` (or leave blank to use min) |

### Shortest duration (app + validator)

- App: `Duration (hours)` must be a **positive** number (`hours > 0`). Fractions allowed.
- Off-chain: `durationMs` must be **> 0**. Validator has no higher minimum on term length.
- **Pinned shortest for QA-06 (Claim):** **Duration (hours) = `0.025`** → **90 seconds**.
- **Pinned for repay path (QA-03→05):** **Duration (hours) = `1`** (1 hour — repay before deadline; no long wait).

**QA-06 wait:** after Borrow A is confirmed, wait **≥ 2 minutes** (90s term + ≥30s tip/block buffer), then **Refresh** on **My loans** until **Claim** is enabled.

---

## Recommended run order (overlap QA-06 wait)

Do cases in this order so the 90s claim wait overlaps other work:

1. **QA-01** → **QA-02**
2. **Start QA-06 early:** Create Offer A (`Duration (hours)=0.025`) → Borrow A → note wall-clock time → continue while waiting
3. **QA-03** Offer B (`Duration (hours)=1`) → **QA-04** Borrow B → **QA-05** Repay B
4. **QA-07** Create Offer C (**new separate offer**, not A or B) → Cancel C
5. **Finish QA-06:** after ≥2 minutes from Borrow A, Claim A
6. **QA-08** → **QA-09** → **QA-10** → **QA-11**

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
| **Steps** | 1. Open https://app.kolatra.com. 2. Wait until the page finishes loading. 3. If an analytics banner appears, click **Decline** or **Accept** (note which). 4. Confirm compact top bar: brand **Kolatra**, network selector button (Cardano logo + **Preprod**), button **Connect wallet** (no large hero / no explanatory headline). Optional: open the selector — **Cardano Preprod** selected/selectable; **Cardano Mainnet**, **Midnight Preprod**, **Midnight Mainnet** greyed with **Coming soon** (not clickable). Esc closes. 5. Confirm tabs **Market** (default) and **History** are visible **without** connecting. 6. Click **Market** — open offers table or empty copy loads (no wallet; one `/api/market` request). 7. Click **History** — history rows (lifecycle + seed offers), empty copy, loading, or a subtle (non-red) cached notice; one `/api/history` request (no per-tx fan-out). 8. Confirm small secondary **Get test collateral** shows hint *Connect Lace on Preprod to enable Get test collateral.* (button disabled). |
| **Expected** | Compact shell (logo + Cardano/**Preprod** network selector + Connect); tabs **Market** + **History** usable disconnected; **Create offer** / **My loans** hidden until connect; no big hero copy. History must **not** show a red **429** error banner. Reloading Market+History should stay at ≤2 data requests and zero 429s when cache is warm. |
| **PASS when** | Expected chrome visible **and** Market/History work without wallet (no red 429; rows visible when chain has offers/history). |
| **FAIL** | Blank page; large hero still present; Market/History require connect; Create offer visible while disconnected; History shows a red 429; or the browser fires many `/api/blockfrost` calls for History. |
| **Screenshots** | `QA-01_dapp_disconnected.png` |

### QA-02 — Connect Lace (preprod)

| | |
|--|--|
| **ID** | QA-02 |
| **Preconditions** | QA-01 OK; Lace unlocked on **Preprod**. |
| **Steps** | 1. Click top-bar **Connect wallet**. 2. In the picker modal, confirm subtitle *Any CIP-30 wallet. Lace is recommended and tested; other wallets should work but haven't been tested yet.* (no word “Mesh”), Lace badge **Recommended**, and **Retry**. 3. Click **Lace**. 4. Approve the connection in the Lace extension. |
| **Expected** | Modal closes; shortened `addr_test1…` address visible; header ADA = **on-chain** spendable via proxy UTxOs (2dp truncated) — may be **lower** than Lace if Lace still shows a spent UTxO; **Disconnect** available; tabs **Market**, **History**, **Create offer**, **My loans**; network selector still shows Cardano **Preprod** (mainnet rows remain Coming soon / disabled). After submit: optimistic Market/My loans, `?fresh=1` list+balance refresh, pending clears when tx is on-chain (~2 min). |
| **PASS when** | Connected address visible **and** tab **Market** is clickable. |
| **FAIL** | No error and no connect; wrong-network banner while Lace is Preprod; silent reject. |
| **Screenshots** | `QA-02_lace_connected.png` |

### QA-06 (start) — Short offer + borrow (Claim path Offer A)

Run this **before** QA-03 so the wait overlaps later cases. Record results under **QA-06** when Claim finishes.

| | |
|--|--|
| **ID** | QA-06 (start) |
| **Preconditions** | QA-02 OK; ≥50 tADA. |
| **Steps** | 1. Click tab **Create offer**. 2. Set **Principal (ADA)**=`5`, **APR (%)**=`10`, **Duration (hours)**=`0.025`, **Min collateral (ADA)**=`8`. 3. Click **Review offer**. 4. In **Review before signing**, click **Sign in wallet**; approve in Lace. 5. Wait for success banner **Open** + **Offer submitted:** + link **View on Cardanoscan**. 6. Click tab **Market**. 7. Click **Refresh** if needed. 8. On the new Open offer row, set **Collateral ₳**=`8` (or leave blank). 9. Click **Borrow**. 10. In **Review before signing**, click **Sign in wallet**; approve in Lace. 11. Wait for **Active** + **Borrow submitted:** + **View on Cardanoscan**. 12. Note the time — wait **≥ 2 minutes** before finishing Claim (do QA-03…05 and QA-07 meanwhile). |
| **PASS when (this half)** | Offer A tx + Borrow A tx each show **View on Cardanoscan**; Market no longer lists that offer. |
| **Screenshots** | (Claim screenshot later) keep hashes for the results table. |
| **Tx Offer A** | _______________ |
| **Tx Borrow A** | _______________ |

### QA-03 — Create offer (repay path Offer B)

| | |
|--|--|
| **ID** | QA-03 |
| **Preconditions** | Connected; Offer A already borrowed (QA-06 start) or skipped only if Claim not under test. |
| **Steps** | 1. Tab **Create offer**. 2. **Principal (ADA)**=`5`, **APR (%)**=`10`, **Duration (hours)**=`1`, **Min collateral (ADA)**=`8`. 3. Click **Review offer**. 4. Click **Sign in wallet**; approve in Lace. |
| **Expected** | Banner: badge **Open**, text **Offer submitted:**, link **View on Cardanoscan**. Tab **Market** → **Refresh** → row with APR **10.00%**, Principal **5.00 ₳**, Duration **1h**, Min collateral **8.00 ₳**, State **Open**. |
| **PASS when** | Success banner with **Offer submitted:** + **View on Cardanoscan**, and offer row visible on **Market**. |
| **FAIL** | Sign fails with opaque error; no link; offer never listed. |
| **Screenshots** | `QA-03_create-offer_confirmed.png` |
| **Tx** | _______________ |

### QA-04 — Borrow (Offer B)

| | |
|--|--|
| **ID** | QA-04 |
| **Preconditions** | Offer B open on **Market**; wallet has ≥8 ₳ + fees. Collateral is **ADA**, not `KolatraTestCollateral`. |
| **Steps** | 1. Tab **Market**. 2. On Offer B row, **Collateral ₳**=`8`. 3. Click **Borrow**. 4. **Review before signing** → **Sign in wallet**; approve in Lace. |
| **Expected** | Banner: **Active** + **Borrow submitted:** + **View on Cardanoscan**. Offer B leaves Market. Tab **My loans** → **As borrower** shows the loan with **Repay**, **Owed now ≈** (ADA up to 6 decimals) and **Interest at deadline ≈** (full term). |
| **PASS when** | **Borrow submitted:** + **View on Cardanoscan** visible, and **My loans** → **As borrower** lists the loan with owed-now and interest-at-deadline lines. |
| **FAIL** | Borrow blocked without clear pause/network/collateral message; no tx. |
| **Screenshots** | `QA-04_borrow_confirmed.png` |
| **Tx** | _______________ |

### QA-05 — Repay (Offer B)

| | |
|--|--|
| **ID** | QA-05 |
| **Preconditions** | Active borrower loan from QA-04; enough ADA for principal + interest + fees. |
| **Steps** | 1. Tab **My loans**. 2. Under **As borrower**, confirm **Owed now ≈** and **Interest at deadline ≈ (full term)**. 3. Click **Repay**. 4. **Review before signing** shows principal plus interest estimate → **Sign in wallet**; approve in Lace. |
| **Expected** | Banner: **Repaid** (or success badge) + **Repay submitted:** + **View on Cardanoscan**. Loan leaves **As borrower** active list. |
| **PASS when** | **Repay submitted:** + **View on Cardanoscan** visible. |
| **FAIL** | Repay fails without readable error. |
| **Screenshots** | `QA-05_repay_confirmed.png` |
| **Tx** | _______________ |

### QA-07 — Cancel unfilled offer (Offer C — separate)

| | |
|--|--|
| **ID** | QA-07 |
| **Preconditions** | Must create a **new** Offer C. Do **not** use Offer A (claim) or Offer B (repay). |
| **Steps** | 1. Tab **Create offer**. 2. **Principal (ADA)**=`5`, **APR (%)**=`10`, **Duration (hours)**=`1`, **Min collateral (ADA)**=`8`. 3. **Review offer** → **Sign in wallet**. 4. Tab **My loans** → section **As lender — open offers**. 5. On Offer C, click **Cancel**. 6. **Review before signing** → **Sign in wallet**. |
| **Expected** | Banner: **Cancel submitted:** + **View on Cardanoscan**. Offer C gone from Market and from open offers. |
| **PASS when** | **Cancel submitted:** + **View on Cardanoscan**, and Offer C no longer listed. |
| **FAIL** | Cancel unavailable or fails without error. |
| **Screenshots** | `QA-07_cancel_confirmed.png` |
| **Tx** | _______________ |

### QA-06 (finish) — Claim after deadline (Offer A)

| | |
|--|--|
| **ID** | QA-06 (finish) |
| **Preconditions** | ≥ **2 minutes** elapsed since Borrow A confirmed; still connected as same Lace (lender). |
| **Steps** | 1. Tab **My loans**. 2. Click **Refresh**. 3. Under **As lender — active**, find Offer A loan; **Claim** must be enabled (tip: *After the loan deadline, Claim unlocks…*). 4. Click **Claim**. 5. **Review before signing** → **Sign in wallet**. |
| **Expected** | Banner includes **Claim submitted:** + **View on Cardanoscan**. |
| **PASS when** | **Claim submitted:** + **View on Cardanoscan** (and Offer A + Borrow A txs recorded above). |
| **FAIL** | **Claim** still disabled long after 2+ minutes; or claim fails silently. |
| **Screenshots** | `QA-06_claim_confirmed.png` |
| **Tx Claim** | _______________ |

### QA-08 — Wrong network (mainnet Lace)

| | |
|--|--|
| **ID** | QA-08 |
| **Preconditions** | Click **Disconnect** if connected. In Lace, switch network to **Mainnet**. |
| **Steps** | 1. Reload https://app.kolatra.com. 2. Click **Connect wallet** → **Lace**. |
| **Expected** | Connection **refused**; alert text exactly: *This wallet is on Mainnet. Switch it to Preprod and connect again.* No Market actions. |
| **PASS when** | That exact error (or clear equivalent) is shown **and** wallet stays disconnected. |
| **FAIL** | Connects on mainnet; or no error. |
| **Screenshots** | `QA-08_wrong-network_error.png` |
| **Cleanup** | Switch Lace back to **Preprod** before further cases; reconnect (**QA-02** steps). |

### QA-09 — Errors / empty market

| | |
|--|--|
| **ID** | QA-09 |
| **Preconditions** | Connected on Preprod. Prefer no open offers (cancel leftovers or note if others exist). |
| **Steps** | 1. Tab **Market**. 2. If empty, read the empty copy. 3. If an open offer exists: set **Collateral ₳**=`1` (below **Min collateral (ADA)**=`8`) → **Borrow** and read the error. |
| **Expected** | Empty copy exactly: *No open offers yet. Create one from the Create offer tab.* Low collateral: readable error (e.g. collateral below minimum), not a raw stack trace. |
| **PASS when** | Empty copy matches **or** insufficient-collateral error is clear and actionable. |
| **FAIL** | Blank empty state; cryptic errors only. |
| **Screenshots** | `QA-09_market_empty_or_error.png` |

### QA-10 — Get test collateral (preprod only; independent)

| | |
|--|--|
| **ID** | QA-10 |
| **Preconditions** | Connected on Preprod. **Independent of Borrow** — NFT is not loan collateral. |
| **Steps** | 1. Scroll below the tabs to the small secondary **Get test collateral** control. 2. Click button **Get test collateral**. 3. Approve mint in Lace. 4. Open **View on Cardanoscan**; in Lace assets confirm **KolatraTestCollateral**. |
| **Expected** | Success banner with mint result + **View on Cardanoscan**; NFT in Lace. Control is secondary (not a large panel). Must **not** appear on mainnet (N/A on live preprod). |
| **PASS when** | Mint success UI with **View on Cardanoscan** **and** asset visible in Lace. |
| **FAIL** | Button missing on preprod; mint fails silently. |
| **Screenshots** | `QA-10_test-collateral_minted.png` |
| **Tx** | _______________ |

### QA-11 — Landing cross-check

| | |
|--|--|
| **ID** | QA-11 |
| **Preconditions** | None. |
| **Steps** | 1. Open https://kolatra.com. 2. Confirm marketing landing loads (brand **Kolatra**, hero). |
| **Expected** | Landing loads; distinct from the dApp; brand present. |
| **PASS when** | Landing shows Kolatra brand and is not a blank page. |
| **FAIL** | Landing broken or blank. |
| **Screenshots** | `QA-11_landing_home.png` |

---

## Results table (QA fills and returns)

| ID | PASS/FAIL | Screenshot files | Tx hash (if any) | Notes |
|----|-----------|------------------|------------------|-------|
| QA-01 | | `QA-01_dapp_disconnected.png` | — | Public Market+History |
| QA-02 | | `QA-02_lace_connected.png` | — | |
| QA-03 | | `QA-03_create-offer_confirmed.png` | | Offer B |
| QA-04 | | `QA-04_borrow_confirmed.png` | | Offer B |
| QA-05 | | `QA-05_repay_confirmed.png` | | Offer B |
| QA-06 | | `QA-06_claim_confirmed.png` | Offer A / Borrow A / Claim | Duration 0.025h; wait ≥2 min |
| QA-07 | | `QA-07_cancel_confirmed.png` | | Offer C separate |
| QA-08 | | `QA-08_wrong-network_error.png` | — | |
| QA-09 | | `QA-09_market_empty_or_error.png` | — | |
| QA-10 | | `QA-10_test-collateral_minted.png` | | Independent of Borrow |
| QA-11 | | `QA-11_landing_home.png` | — | |

**QA agent:** _______________  
**Date (Europe/Madrid):** _______________  
**Browser / Lace version:** _______________  
**tADA starting balance:** _______________  
