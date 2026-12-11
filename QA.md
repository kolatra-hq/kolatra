# Kolatra — black-box QA guide

Kolatra is a fixed-rate, fixed-term collateralised lending dApp on Cardano: lenders post Offers, borrowers lock collateral and take principal, then repay or the lender claims after the deadline.

**Live under test:** https://app.kolatra.com (Cardano **preprod**). Use **Lace** on Preprod (recommended and tested). Fund tADA from the [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Do **not** use mainnet. Never put seeds or private keys in this report.

This document is self-contained for a QA agent on another machine with **zero** project knowledge. Follow it literally. Tools assumed: a desktop browser + Lace (Preprod). Report **PASS** or **FAIL** per case. Capture **full-page** screenshots at **desktop width ≈1280px** with the **exact filenames** below (both for the fix/case UI and for landing cross-checks when noted).

---

## Global preconditions

1. Lace installed; network set to **Preprod** (not Mainnet).
2. Lace funded with preprod tADA (faucet).
3. Open https://app.kolatra.com in a normal window (not a tiny phone viewport for these captures).
4. If an analytics consent banner appears: Decline or Accept — either is fine; note which.
5. After connecting, the header pill must show `preprod`. If you see *This wallet is on Mainnet…*, switch Lace to Preprod and reconnect.

**Cardanoscan (preprod):** https://preprod.cardanoscan.io/ — paste any tx hash from the dApp success link to verify on-chain.

**Screenshot rules:** full page (or full first viewport if page is short), desktop ~1280px wide, PNG. Name files exactly as specified. When a case says “landing”, also open https://kolatra.com and capture the named landing file.

---

## Cases

### QA-01 — Load dApp (disconnected)

| | |
|--|--|
| **ID** | QA-01 |
| **Preconditions** | Lace installed but **not** connected to the site yet. |
| **Steps** | 1. Open https://app.kolatra.com. 2. Wait until the page finishes loading. |
| **Expected** | Brand lockup “Kolatra” in the header; headline **Fixed-rate loans on Cardano**; **Connect wallet** section visible; network pill may appear as `preprod` once config loads; no blank white page. |
| **PASS** | All expected UI visible; page usable. |
| **FAIL** | Blank page, missing headline, or missing Connect wallet. |
| **Screenshots** | `QA-01_dapp_disconnected.png` |

### QA-02 — Connect Lace (preprod)

| | |
|--|--|
| **ID** | QA-02 |
| **Preconditions** | QA-01 OK; Lace unlocked on **Preprod**. |
| **Steps** | 1. In Connect wallet, click **Lace** (Recommended). 2. Approve the connection in Lace. |
| **Expected** | Connected state shows shortened address (and optional balance); header can show Disconnect; Market / Create offer / My loans become available. Subtitle mentions Lace recommended and tested (no “Mesh” in the connect copy). |
| **PASS** | Connected with address visible; can open Market tab. |
| **FAIL** | Click does nothing with no error; wrong-network error while Lace is on Preprod; connection rejected without visible error. |
| **Screenshots** | `QA-02_lace_connected.png` |

### QA-03 — Create offer (lender)

| | |
|--|--|
| **ID** | QA-03 |
| **Preconditions** | Connected on Preprod; enough tADA for principal + fees (e.g. ≥10 ADA). |
| **Steps** | 1. Open **Create offer**. 2. Enter principal (e.g. 5 ADA), rate, duration, min collateral (e.g. 8 ADA). 3. Review confirmation. 4. Sign in Lace. 5. Wait for success + Cardanoscan link. |
| **Expected** | Offer submitted; success UI with tx hash / Cardanoscan link; offer appears under Market as open. |
| **PASS** | Tx confirmed on Cardanoscan; offer listed. |
| **FAIL** | Sign fails with opaque error; no tx link; offer never appears. |
| **Screenshots** | `QA-03_create-offer_confirmed.png` |
| **Tx** | Record hash: _______________ |

### QA-04 — Borrow (take loan)

| | |
|--|--|
| **ID** | QA-04 |
| **Preconditions** | Open offer on Market; borrower wallet has ≥ min collateral + fees (same Lace account is OK for smoke). |
| **Steps** | 1. Open **Market**. 2. On an open offer, set collateral ≥ minimum. 3. Confirm Borrow. 4. Sign in Lace. |
| **Expected** | Borrow tx success + Cardanoscan link; offer leaves open market; loan shows under **My loans** as active. |
| **PASS** | Tx on Cardanoscan; My loans shows active loan. |
| **FAIL** | Borrow blocked without clear pause/network/collateral message; no tx. |
| **Screenshots** | `QA-04_borrow_confirmed.png` |
| **Tx** | Record hash: _______________ |

### QA-05 — Repay

| | |
|--|--|
| **ID** | QA-05 |
| **Preconditions** | Active loan as borrower; enough ADA for principal + interest + fees. |
| **Steps** | 1. **My loans** → select active loan → **Repay**. 2. Review interest / deadline. 3. Sign in Lace. |
| **Expected** | Repay success + Cardanoscan link; loan shows repaid / disappears from active. |
| **PASS** | Tx on Cardanoscan; loan no longer active. |
| **FAIL** | Repay fails without readable error. |
| **Screenshots** | `QA-05_repay_confirmed.png` |
| **Tx** | Record hash: _______________ |

### QA-06 — Claim / default path

| | |
|--|--|
| **ID** | QA-06 |
| **Preconditions** | Active loan **past deadline** (create a short-duration offer, borrow, wait). Connected as **lender**. |
| **Steps** | 1. Wait until after deadline. 2. As lender, **My loans** → **Claim**. 3. Confirm and sign in Lace. |
| **Expected** | Claim available after deadline; success tx + Cardanoscan; collateral claimed. |
| **PASS** | Claim tx on Cardanoscan. |
| **FAIL** | Claim stays disabled long after deadline; or claim fails silently. |
| **Screenshots** | `QA-06_claim_confirmed.png` |
| **Tx** | Record hash: _______________ |

### QA-07 — Cancel unfilled offer

| | |
|--|--|
| **ID** | QA-07 |
| **Preconditions** | Open offer you created; not borrowed. |
| **Steps** | 1. **My loans** (or offers section) → **Cancel** on the open offer. 2. Sign in Lace. |
| **Expected** | Cancel tx success; offer removed from Market. |
| **PASS** | Tx on Cardanoscan; market no longer lists that offer. |
| **FAIL** | Cancel unavailable or fails without error. |
| **Screenshots** | `QA-07_cancel_confirmed.png` |
| **Tx** | Record hash: _______________ |

### QA-08 — Wrong network (mainnet Lace)

| | |
|--|--|
| **ID** | QA-08 |
| **Preconditions** | Disconnect if connected. Switch Lace network to **Mainnet**. |
| **Steps** | 1. Reload https://app.kolatra.com. 2. Click Lace to connect. |
| **Expected** | Connection **refused**; visible error exactly or equivalent to: *This wallet is on Mainnet. Switch it to Preprod and connect again.* App stays disconnected (no Market actions). |
| **PASS** | Error shown; not connected. |
| **FAIL** | Connects on mainnet anyway; or no error. |
| **Screenshots** | `QA-08_wrong-network_error.png` |
| **Cleanup** | Switch Lace back to **Preprod** before further cases. |

### QA-09 — Errors / empty market

| | |
|--|--|
| **ID** | QA-09 |
| **Preconditions** | Connected on Preprod. Prefer a state with **no** open offers (or note if offers exist). |
| **Steps** | 1. Open **Market**. 2. If empty, read the empty copy. 3. Optionally trigger a bad borrow (collateral below minimum) and read the error. |
| **Expected** | Empty copy: *No open offers yet. Create one from the Create offer tab.* Insufficient collateral shows a clear readable error (not a raw stack trace). |
| **PASS** | Copy/errors are clear and actionable. |
| **FAIL** | Blank empty state; cryptic errors only. |
| **Screenshots** | `QA-09_market_empty_or_error.png` |

### QA-10 — Get test collateral (preprod only)

| | |
|--|--|
| **ID** | QA-10 |
| **Preconditions** | Connected on Preprod; feature visible only when network is preprod. |
| **Steps** | 1. With Lace connected, find **Get test collateral** below the tabs. 2. Click and sign in Lace. 3. Confirm mint tx on Cardanoscan; check Lace assets for `KolatraTestCollateral`. |
| **Expected** | Mint succeeds on preprod; NFT appears in Lace. Control must **not** appear if the app were on mainnet (N/A on live preprod). Optional CLI: `just mint-test-collateral` (same asset; never on mainnet). |
| **PASS** | Tx + asset in wallet. |
| **FAIL** | Button missing on preprod; mint fails silently. |
| **Screenshots** | `QA-10_test-collateral_minted.png` |
| **Tx** | Record hash: _______________ |

### QA-11 — Landing cross-check

| | |
|--|--|
| **ID** | QA-11 |
| **Preconditions** | None. |
| **Steps** | 1. Open https://kolatra.com. 2. Confirm marketing landing loads (brand, hero). |
| **Expected** | Landing loads; distinct from the dApp; brand present. |
| **PASS** | Landing OK. |
| **FAIL** | Landing broken or blank. |
| **Screenshots** | `QA-11_landing_home.png` |

---

## Results table (QA fills and returns)

| ID | PASS/FAIL | Screenshot files | Tx hash (if any) | Notes |
|----|-----------|------------------|------------------|-------|
| QA-01 | | `QA-01_dapp_disconnected.png` | — | |
| QA-02 | | `QA-02_lace_connected.png` | — | |
| QA-03 | | `QA-03_create-offer_confirmed.png` | | |
| QA-04 | | `QA-04_borrow_confirmed.png` | | |
| QA-05 | | `QA-05_repay_confirmed.png` | | |
| QA-06 | | `QA-06_claim_confirmed.png` | | |
| QA-07 | | `QA-07_cancel_confirmed.png` | | |
| QA-08 | | `QA-08_wrong-network_error.png` | — | |
| QA-09 | | `QA-09_market_empty_or_error.png` | — | |
| QA-10 | | `QA-10_test-collateral_minted.png` | | |
| QA-11 | | `QA-11_landing_home.png` | — | |

**QA agent:** _______________  
**Date (Europe/Madrid):** _______________  
**Browser / Lace version:** _______________  
