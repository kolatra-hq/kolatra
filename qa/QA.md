# Kolatra — blind QA test plan (v3 rerun)

**Tested build:** `main` @ `3929b2cd99606363ee1e9ed0ae113b33ec4e0714` · **Date:** 2026-12-12 · Target: https://kolatra.com and https://app.kolatra.com (Cardano Preprod)

**Protocol.** Loan script **v3** (Offer/Loan thread NFTs). Address `addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq` · script hash `7511a991830498eacc05c0927a998f7c55ae7fb6678ebe7549534a68`. The previous **v2** loan script (`addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy`) is **retired** — its offers must not appear in Market.

**What the product is.** Kolatra is a peer-to-peer lending dApp on the Cardano **Preprod** test network. Lenders post offers of ADA, borrowers lock a native token (KOL test token or a demo NFT) as collateral at a fixed price, repay with interest, or the lender claims the collateral after the deadline.
**What you test.** A landing page (https://kolatra.com) and a web app (https://app.kolatra.com), using the **Lace** browser wallet on **Preprod** with **test ADA only** (no real money). This plan is self-contained for a full v3 lifecycle with Lace: create offer, partial borrow, repay, claim on a 2-minute NFT offer, cancel, plus a check that retired v2 offers no longer appear. Historical run reports remain in `run1.md`–`run4.md` and are not re-executed here.

You need no other knowledge. Follow every step literally, in order. Report **PASS** or **FAIL** per case with the named screenshot (take a screenshot for PASS **and** FAIL).

> **Safety rules.** Use a brand-new throw-away Lace wallet created only for this test. **Never put your seed phrase, private keys or passwords in the report, screenshots, chat or anywhere else** (write the seed on paper only if Lace forces you to; do not photograph it). Never use Mainnet funds. Never send anything on Mainnet.

---

## 0. Prerequisites (do once)

| # | Step | Done when |
|---|------|-----------|
| P1 | Install **Google Chrome** (desktop, latest). | Chrome opens. |
| P2 | Install the **Lace** extension from the Chrome Web Store (publisher: Input Output / IOG; search "Lace Cardano wallet"). Pin it to the toolbar. | Lace icon visible. |
| P3 | Open Lace and **create a new wallet** (not "restore"). Complete the onboarding. Keep the seed phrase private (see safety rules). | Lace shows an empty wallet. |
| P4 | In Lace, switch the network to **Preprod** (Lace: open the wallet menu / profile or settings icon → **Network** → choose **Preprod**; on some versions it is under Settings → Network). | Lace shows a "Preprod" label (testnet badge) and your receive address starts with `addr_test1`. |
| P5 | Copy your Lace **receive address** (`addr_test1…`). | Address in clipboard. |
| P6 | Get test ADA from the official Cardano testnet faucet: https://docs.cardano.org/cardano-testnets/tools/faucet (this page links to the faucet tool; the faucet itself is currently served at https://faucet.preprod.world.dev.cardano.org/basic-faucet — verified reachable on 2026-12-11). Choose environment **Preprod** (pre-production), action "Receive test ada", paste your address, leave the API key empty, click **Receive test ada**. If it asks for a captcha, solve it. | After 1–5 min Lace shows **at least 50 tADA** (you need ≥ 50). If the faucet is down or rate-limited, wait 10 min and retry; if still impossible, mark all wallet cases **BLOCKED** and say why. |
| P7 | Lace may ask you to set **collateral** (~5 tADA reserved for smart-contract transactions) the first time. Accept it if offered (Lace → Settings / "Collateral"). | Not an error; just note it in your report if it appears. |
| P8 | Open Chrome DevTools once (F12) → **Console** tab, keep it open for the web cases; note any **red** errors you see on each page. | – |

Timing: Preprod blocks take ~20 s. After every transaction, **wait up to 3 minutes** and click the **Refresh** button of the current tab before judging the result. The History tab retries silently by itself and should never show an error banner; if it is empty, click **Refresh** up to 3 times (and note it if it stayed empty).

If the app shows an "Optional analytics" banner, click **Decline**.

Screenshots: save as PNG in one folder using the **exact** names below (full browser window, desktop ≈1280×800 unless said otherwise).

---

## 1. Test cases

### KOL-QA-01 — Landing page loads and leads to the app
**Steps**
1. Open https://kolatra.com in Chrome.
2. Read the headline and scroll the whole page.
3. Click **Launch app** (top right / hero button).

**Expected**
- Tab title: "Kolatra — Fixed-rate collateralised lending on Cardano".
- Headline "Fixed-rate collateralised lending on Cardano"; sections **How it works** (Offer / Borrow / Repay or Claim), **Why fixed-rate**, **Safety notes**, **Preprod references**, **Try it on preprod**; footer with "BUSL-1.1".
- No broken images, no overlapping text, no red console errors.
- **Launch app** opens https://app.kolatra.com (same or new tab).

**PASS** if all of the above hold. **FAIL** otherwise (write what is broken).
**Screenshots:** `KOL-QA-01_landing.png` (top of landing), `KOL-QA-01_landing_full.png` (full-page capture, e.g. DevTools "Capture full size screenshot").

### KOL-QA-02 — Landing references are current
**Steps**
1. On https://kolatra.com scroll to **Preprod references**.
2. Read the **Loan script** row (shortened address) and the transaction rows (Smoke offer / borrow / repay).
3. Click the **Loan script** link, then one **Smoke** transaction link (Cardanoscan may show a browser check first; complete it).

**Expected**
- The table has the rows **Settings policy**, **Settings address**, **Loan script (v3)**, **Settings launch**, **Lifecycle offer**, **Lifecycle borrow**, **Lifecycle repay**, **Lifecycle claim**, **Lifecycle cancel**.
- The **Loan script (v3)** address is shown shortened as `addr_test1wp63r2…5zfq` (full value `addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq`); the hash next to it is `7511a991…4a68`.
- Links open the correct Cardanoscan **preprod** pages (not 404).
- On the landing page the **History** buttons/links (top navigation, hero, "Try it on preprod", footer) point to `https://app.kolatra.com/#history`. Hover one and check the target in the browser's status bar, or click it: the app must open **directly on the History tab** (address bar ends in `#history`, the **History** tab is highlighted).

**PASS** if the loan script address is `addr_test1wp63r2…5zfq`, the links open, and a landing **History** link opens the app on the History tab. **FAIL** if the address starts with anything else (e.g. `addr_test1wz6az…` or retired v2 `addr_test1wpz6rt…`), a link is 404, or History lands on the Market tab — write what you saw.
**Screenshots:** `KOL-QA-02_landing_refs.png`, `KOL-QA-02_history_deeplink.png` (app opened from the landing History link).

### KOL-QA-03 — App loads without a wallet, Market shows offers
**Steps**
1. Open https://app.kolatra.com in a fresh tab (wallet **not** connected).
2. Wait up to 10 s. Look at the **Market** tab (default).

**Expected**
- Header: Kolatra logo, a **Preprod** pill, a blue **Connect wallet** button.
- Tabs visible: **Market**, **History** (no *Create offer* / *My loans* yet).
- Heading **Open offers**, the line "Loans in ADA against native-asset collateral. Price is ADA per 1000 units; “Lock for full” is the qty needed for the remaining principal. ~1.46 ₳ min-UTxO travels with the token and is not collateral." and a table with columns **State, APR, Remaining, Duration, Price, Lock for full, Borrow**.
- Exactly **8** Open rows when the market is fully seeded (4 KOL + 4 NFT). Typical rows (Remaining and "Lock for full" vary a bit after partial borrows):

| APR | Remaining | Duration | Price | Lock for full |
|-----|-----------|----------|-------|---------------|
| 12.00% | 500.00 ₳ | 24h | 8.00 ₳ / 1000 KOL | 62500 KOL |
| 15.00% | 500.00 ₳ | 7d | 8.50 ₳ / 1000 KOL | 58824 KOL |
| 10.00% | ≈492 ₳ | **3d** | 7.50 ₳ / 1000 KOL | ~65621 KOL |
| 10.00% | 100.00 ₳ | **2m** | 7.50 ₳ / 1000 KOL | ~13334 KOL |
| 10.00% | 10.00 ₳ | 24h | 10000.00 ₳ / 1000 KolatraDemoNft1 | 1 KolatraDemoNft1 |
| 10.00% | 11.00 ₳ | 24h | 11000.00 ₳ / 1000 KolatraDemoNft2 | 1 KolatraDemoNft2 |
| 10.00% | 12.00 ₳ | 24h | 12000.00 ₳ / 1000 KolatraDemoNft3 | 1 KolatraDemoNft3 |
| 10.00% | 10.00 ₳ | **2m** | 10000.00 ₳ / 1000 KolatraDemoNft2 | 1 KolatraDemoNft2 |

  Seed set types: three long-term KOL offers (24h / 7d / 3d), one **2-minute KOL** offer, three 24h single-fill NFT offers (Nft1–3), and one **2-minute single-fill NFT** offer (Nft2). The Open count can drop by offers the tester fills or cancels during the run; an NFT row can also be missing for a few minutes after someone borrows it (re-published automatically every ~10 min).
- Footer text under the table: "Browsing without a wallet. Connect Lace to borrow against an offer."
- No red banner, no console errors.

**PASS** if offers load within 10 s with the columns and Price / Lock for full values above (Lock for full may differ slightly; the Price must match; Open count may be below 8 if you already filled/cancelled seed rows in this run). **FAIL** if empty table, error banner or infinite "Loading market…" (click **Refresh** once before failing).
**Screenshot:** `KOL-QA-03_market_nowallet.png`.

### KOL-QA-04 — Network selector: only Preprod is selectable
**Steps**
1. In the app header click the **Preprod** pill.
2. Try to click each entry in the opened menu.

**Expected**
- Menu lists exactly **two** entries: **Cardano Preprod** (selectable, highlighted) and **Cardano Mainnet** (greyed, "Coming soon"). There are **no Midnight entries**.
- Greyed entries cannot be selected; the header still says **Preprod**.
- Press Esc: menu closes.

**PASS** if only Cardano Preprod is selectable and only those two entries are listed. **FAIL** if any other network can be selected.
**Screenshot:** `KOL-QA-04_network_menu.png` (menu open).

### KOL-QA-05 — Connect Lace
**Steps**
1. Make sure Lace is on **Preprod** (P4).
2. Click **Connect wallet**. A dialog "Connect wallet" opens.
3. Read the sentence under the title, then click the **Lace** entry (it has a **Recommended** badge). If Lace is not listed, click **Retry**.
4. Approve the connection in the Lace popup.

**Expected**
- Dialog sentence: "Any CIP-30 wallet. Lace is recommended and tested; other wallets should work but haven't been tested yet."
- Lace has a "Recommended" badge.
- After approving, the dialog closes and the header shows a shortened `addr_test1…` address, your ADA balance (e.g. `50.00 ₳`) and a **Disconnect** button.
- Tabs now: **Market, History, Create offer, My loans**. A **Get test assets** button is visible below the content.
- Balance shown ≈ the balance in Lace.

**PASS** if connected with the correct address and balance. **FAIL** otherwise.
**Screenshots:** `KOL-QA-05a_connect_modal.png` (modal open), `KOL-QA-05b_connected.png` (after connecting).

### KOL-QA-06 — Get test assets (mint 1000 KOL + demo NFTs)
**Steps**
1. Scroll to the strip with the text "Preprod-only: faucet mints 1000 $KOL + missing KolatraDemoNft1–3 (API co-sign, 24h cooldown)." and the **Get test assets** button.
2. Click **Get test assets**. The button shows "Waiting for Lace…".
3. In the Lace popup review the transaction and **Sign** (enter your Lace spending password).
4. Wait for the green message "Minted: View on Cardanoscan". Wait up to 3 min, then open Lace → **Tokens** and **NFTs**.

**Expected**
- Lace signing prompt appears **once**.
- Green banner **Minted: View on Cardanoscan** with a link.
- In Lace within ~3 min: token **KOL** with balance **1000**, and NFTs **KolatraDemoNft1**, **KolatraDemoNft2**, **KolatraDemoNft3** (one each).
- ADA balance decreased only by a small fee/min-UTxO (≈ 2–4 ₳).

**PASS** if you received 1000 KOL and the 3 NFTs. **FAIL** if no prompt, an error banner, or assets missing after 5 min (write the error text).
**Screenshots:** `KOL-QA-06a_before_mint.png` (button visible), `KOL-QA-06b_mint_result.png` (green banner), `KOL-QA-06c_lace_tokens.png` (Lace showing KOL 1000 and NFTs).

### KOL-QA-07 — Second Get test assets is refused without a signing prompt
**Steps**
1. Right after KOL-QA-06 (still connected), look at the **Get test assets** button and the red/grey message near it.
2. Try to click the button.
3. Reload the page, reconnect Lace (KOL-QA-05 steps 2–4) and look again.

**Expected**
- A message like **"Faucet cooldown: try again in ~24h."** (or "Wallet already holds 1000 KOL (cap 1000). Spend or wait before requesting more.") is shown.
- The **Get test assets** button is disabled (greyed) — or, if clickable, shows the refusal message and **Lace does not open a signing popup**.
- No new transaction.

**PASS** if refused with a clear message and **no Lace signing prompt ever opened**. **FAIL** if Lace asks to sign a second mint, or no message.
**Screenshot:** `KOL-QA-07_second_mint_refused.png`.

### KOL-QA-08 — Market inputs and validation messages (wallet connected)
**Steps** (on the **Market** tab, connected)
1. Find the KOL row with Duration **3d**. In its input **Pledge KOL** type `abc`, click **Borrow**. Read the red banner at the top of the panel.
2. Clear the field, type `1`, click **Borrow**. Read the banner.
3. Clear the field and leave it empty for now.

**Expected**
- Step 1 banner: **"Enter a whole-number KOL pledge"**.
- Step 2 banner: **"Pledge too small for min fill (1.00 ₳) or remaining principal"**.
- No signing prompt, no transaction.

**PASS** if both messages appear. **FAIL** if the app crashes, shows a blank page, a raw technical error, or opens Lace.
**Screenshot:** `KOL-QA-08_validation.png` (one of the banners visible).

### KOL-QA-09 — Partial borrow: 523 KOL on the 3-day offer
**Steps**
1. Market tab. Note the 3-day row: its **Remaining** (e.g. `492.15 ₳`) and **Lock for full** (e.g. `65621 KOL`). Note your Lace ADA balance **(A0)** and KOL balance (should be 1000).
2. In that row's **Pledge KOL** field type `523`, click **Borrow**.
3. In the "Review before signing" box read the lines. Compute the expected amount: `523 × Remaining ÷ Lock for full` (with the example numbers 523 × 492.15 ÷ 65621 = 3.9225 ₳).
4. Click **Sign in wallet** and approve in Lace.
5. Wait for the banner "Borrow submitted: View on Cardanoscan". Wait up to 3 min, then compare your Lace balance **(A1)** with A0 and check Lace Tokens.

**Expected**
- Review box: "Borrow **3.92 ₳** @ **10.00%** for **3d**." and "Lock **523 KOL** (+ ~1.46 ₳ min-UTxO). Deadline starts when the borrow is confirmed." The ADA amount equals your computed value truncated to 2 decimals (±0.01).
- Banner with a green/“Active” badge: "Borrow submitted: View on Cardanoscan".
- Lace after confirmation: KOL **477** (1000 − 523). ADA net change **A1 − A0 ≈ +2 ₳** (acceptable range **+1.0 to +2.8 ₳**: you receive ≈3.92 ₳, minus ≈1.46 ₳ min-UTxO travelling with the token, minus the fee).
- The 3-day offer's **Remaining** in Market (after Refresh) decreased by ≈ 3.92 ₳.

**PASS** if the review amount, KOL decrease and ADA increase match. **FAIL** otherwise (write the numbers you saw).
**Screenshots:** `KOL-QA-09a_review.png` (review box), `KOL-QA-09b_submitted.png` (banner), `KOL-QA-09c_lace_after.png` (Lace tokens/balance).

### KOL-QA-10 — My loans shows the borrow
**Steps**
1. Click the **My loans** tab, click **Refresh** (retry after 30 s if empty, up to 3 min).
2. Read the **As borrower** section.

**Expected**
- A row with badge **Active**, "**3.92 ₳** @ **10.00%**", a line "Owed now ≈ 3.92… ₳ (incl. 0.00… interest to validity upper bound)", "Interest at deadline ≈ 0.003… ₳ (full term)", a "Deadline" date about 3 days ahead, and a **Repay** button.
- Sections "As lender — active" and "As lender — open offers" show "No active loans as lender." / "No open offers yet…" (you made no offers).

**PASS** if your loan is listed with these values. **FAIL** if missing after 3 min or wrong numbers.
**Screenshot:** `KOL-QA-10_myloans.png`.

### KOL-QA-11 — Repay
**Steps**
1. In **My loans → As borrower** click **Repay**.
2. Read the "Review before signing" box, click **Sign in wallet**, approve in Lace.
3. Wait for the banner; after ≤ 3 min click **Refresh** and check Lace.

**Expected**
- Review box: "Repay principal 3.92 ₳ plus ≈ 0.00… interest (accrues to the validity upper bound)." and "Total ≈ 3.92… ₳ · Deadline …".
- Banner: "Repaid  Repay submitted: View on Cardanoscan".
- After confirmation the loan disappears from **As borrower**; Lace KOL returns to **1000**; ADA back to ≈ A0 minus fees and the tiny interest (within ≈ 1 ₳ of A0).

**PASS** if repaid, loan gone, KOL back to 1000. **FAIL** otherwise.
**Screenshots:** `KOL-QA-11a_repay_review.png`, `KOL-QA-11b_repaid.png`.

### KOL-QA-12 — History shows the events
**Steps**
1. Click **History**. If the table is empty or shows "Loading history…", wait 10 s and click **Refresh** (up to 3 times).
2. Find your two transactions by time (newest first) and click their short `xxxxxxxx…xxxxxx` tx links.

**Expected**
- Table columns: **Type, Principal, APR, Duration, Collateral, Time, Tx**.
- Newest rows include `repaid` and `borrowed` with Principal **3.92 ₳**, APR **10.00%**, Duration **3d**, and the correct local time.
- The **Collateral** column for those `borrowed` / `repaid` rows shows **`523 KOL`**. It must not show "0.00 ₳" or a bare number without the asset name.
- `offer` rows show the Collateral column as **`Min fill 1.00 ₳`**.
- Other recent rows (`claimed`, `borrowed` of the 2-minute offer) show amounts like `200 KOL`. Record exactly what each row shows.
- Note: earlier `cancelled` rows in the table may show a large value such as `1000000 KOL`. Write it in the notes if you see it; it does not fail this case.
- Each tx link opens `https://preprod.cardanoscan.io/transaction/<64-hex hash>` in a new tab.

**PASS** if both events appear with correct principal/APR/duration and working links. Mark **FAIL** if events are missing after 3 refreshes, if an error banner appears in History, **or** if the Collateral column of your `borrowed`/`repaid` rows does not read `523 KOL` (state what it shows).
**Screenshot:** `KOL-QA-12_history.png`.

### KOL-QA-13 — 2-minute offer: borrow, see it expire, see it claimed automatically
**Steps**
1. **Market** tab. Find the row with Duration **2m** (Remaining ≈ 100 ₳). Note Remaining and Lock for full.
2. In **Pledge KOL** type `200`, click **Borrow**.
3. The "Review before signing" box should read approximately "Borrow **1.50 ₳** @ 10.00% for **2m**. Lock **200 KOL**" (amount = 200 × Remaining ÷ Lock for full; e.g. 200 × 100 ÷ 13334 = 1.50). Click **Sign in wallet**, approve in Lace. Note the time.
4. Open **My loans**. Wait until the loan appears (≤ 3 min) and note its **Deadline**.
5. Wait until 2 minutes after the borrow was confirmed, then click **Refresh** every ~30 s for up to 5 minutes and note the state badge.
6. Keep waiting and checking **My loans** and **History** (click **Refresh**) every 3–5 minutes, for up to **25 minutes** after the borrow.

**Expected**
- Banner "Borrow submitted: View on Cardanoscan".
- The loan appears under **As borrower** with state **Active** and a deadline about 2 minutes after confirmation.
- After the deadline passes, the state becomes **Overdue**.
- **Automatic claim:** within about **10–20 minutes** after the deadline (allow up to 25 min), the operator's automatic keeper claims the expired loan. You do nothing. The loan then disappears from **My loans**, and the **History** tab shows a new row **`claimed`** with Principal ≈ **1.50 ₳**, APR 10.00%, Duration **2m**, Collateral **`200 KOL`**, at a time after your borrow.
- Do **not** try to take any other action on this loan.

**PASS** if the borrow works, the loan becomes **Overdue** after the deadline, and a `claimed` row for it appears in History within 25 min of the borrow. **FAIL** if it stays **Active** > 5 min after the deadline, the borrow fails, or no `claimed` row appears in History after 25 min (report how long you waited).
**Screenshots:** `KOL-QA-13a_2m_review.png`, `KOL-QA-13b_active.png` (before deadline), `KOL-QA-13c_overdue.png` (after deadline, before claim), `KOL-QA-13d_history_claimed.png` (History showing the claimed row).

### KOL-QA-14 — Borrow with a demo NFT
**Steps**
1. **Market** tab. Find a row whose Collateral is `1 KolatraDemoNft1` (10 ₳). If that row is absent, use `…Nft2` (11 ₳) or `…Nft3` (12 ₳) and wait 10 min if all are absent (they are re-published every ~10 min).
2. Leave the **Amount ₳** field empty (it borrows the whole offer), click **Borrow**.
3. Review box should read "Borrow **10.00 ₳** @ **10.00%** for **24h**" and "Lock **1 KolatraDemoNft1** (+ ~1.46 ₳ min-UTxO)". Click **Sign in wallet**, approve in Lace.
4. After confirmation open **My loans** → **As borrower**, and check Lace NFTs.
5. Then **Repay** it (as in KOL-QA-11) so the NFT returns.

**Expected**
- Borrow banner, NFT leaves your Lace NFT list, loan listed as Active with **10.00 ₳ @ 10.00%**; ADA net change ≈ +8.5 ₳ (range +7.5 … +9.3).
- After repay the NFT is back in Lace (within 3 min) and the loan is gone.
- The offer row disappears from Market after you borrow it (single-fill NFT offer).

**PASS** if borrow and repay both work and the NFT is returned. **FAIL** otherwise.
**Screenshots:** `KOL-QA-14a_nft_review.png`, `KOL-QA-14b_nft_loan.png`, `KOL-QA-14c_nft_returned.png` (Lace NFTs after repay).

### KOL-QA-15 — Error: insufficient KOL
**Steps**
1. Market tab, 3-day row. Type `5000` in **Pledge KOL** (you hold at most 1000), click **Borrow**.
2. Review box appears. Click **Sign in wallet**.
3. If Lace opens, **Reject**/close it. Read any red banner.

**Expected**
- The transaction is **not** submitted: no "Borrow submitted" banner, no new transaction in Lace activity, KOL and ADA balances unchanged.
- A **readable red error banner** appears (record the exact text; if it talks only about ADA while the real problem is missing KOL, note "misleading message").
- The app stays usable (you can press **Back** / **Refresh**).

**PASS** if nothing was submitted and a readable error is shown. **FAIL** if a transaction was submitted, the page froze/blank, or a raw stack trace/JSON is shown.
**Screenshot:** `KOL-QA-15_insufficient_kol.png`.

### KOL-QA-16 — Error: cancel the signature in Lace
**Steps**
1. Market tab, 3-day row, **Pledge KOL** `150`, click **Borrow**, then **Sign in wallet**.
2. In the Lace popup click **Cancel / Reject** (or close the popup).

**Expected**
- Red banner: **"You rejected the request in the wallet. Nothing was submitted."**
- No transaction submitted; balances unchanged; the Borrow button is usable again.

**PASS** if that message (or equivalent clear text) appears and nothing is submitted. **FAIL** if a tx goes through, the button stays stuck on "Submitting…", or the page breaks.
**Screenshot:** `KOL-QA-16_rejected.png`.

### KOL-QA-17 — Explorer links
**Steps**
1. From the banners/history of earlier cases, click: "View on Cardanoscan" (mint, KOL-QA-06), "View on Cardanoscan" (borrow, KOL-QA-09) and one tx link in **History**.

**Expected**
- Each opens `https://preprod.cardanoscan.io/transaction/<hash>` (host must contain **preprod**), showing that transaction (Cardanoscan may show a "verify you are human" check first; complete it).
- The links open in a new tab and the app tab stays loaded.

**PASS** if all 3 open the correct preprod transaction. **FAIL** if any goes to mainnet (`cardanoscan.io` without `preprod.`), 404 or the wrong hash.
**Screenshot:** `KOL-QA-17_explorer.png`.

### KOL-QA-18 — Mobile viewport
**Steps**
1. In Chrome DevTools (F12) toggle the **Device toolbar** (Ctrl+Shift+M), choose **iPhone 12 Pro** (390×844) or set 390×844, reload.
2. Open https://kolatra.com and scroll; then https://app.kolatra.com (**Market**, then **History**).
3. Try to use **Borrow** controls of the first row and scroll horizontally.

**Expected**
- Landing: text readable, no horizontal page scroll, buttons tappable.
- App header (logo, **Preprod** pill, **Connect wallet**) visible; **Market** and **History** tabs visible.
- The **whole page must not scroll sideways** (try swiping left/right): wide tables scroll **inside** their own box, and every row's **Pledge KOL** / **Amount ₳** input and **Borrow** button must be reachable by scrolling the table. Text must not be cut off at the right edge of the screen. The columns are State, APR, Remaining, Duration, Price, Lock for full, Borrow, so side-scrolling the table is normal.

**PASS** if no content is cut off and every control is reachable. **FAIL** if the page scrolls sideways, content is clipped on the right, or controls are unreachable (describe which).
**Screenshots:** `KOL-QA-18a_mobile_landing.png`, `KOL-QA-18b_mobile_market.png`, `KOL-QA-18c_mobile_history.png`.

### KOL-QA-19 — Mainnet wallet is blocked (run last)
**Steps**
1. In the app click **Disconnect**.
2. In Lace switch the network to **Mainnet** (do **not** send or receive anything on Mainnet; the new wallet is empty).
3. Reload https://app.kolatra.com, click **Connect wallet**, click **Lace**, approve.
4. Read the message in the dialog. Check the header.
5. Switch Lace back to **Preprod**.

**Expected**
- A red message in the dialog: **"This wallet is on Mainnet. Switch it to Preprod and connect again."**
- You stay **not connected**: header still shows **Connect wallet**; tabs *Create offer* / *My loans* and the transaction buttons stay disabled/hidden.
- Optionally try **Get test assets**: it must stay disabled.

**PASS** if mainnet is refused with that clear message. **FAIL** if the app connects on Mainnet or shows no message.
**Screenshot:** `KOL-QA-19_mainnet_blocked.png`.

### KOL-QA-20 — NFT default: unpaid 2-minute NFT loan is claimed by the keeper
**Steps**
1. Reload https://app.kolatra.com with Ctrl+F5 and open the **Market** tab.
2. Find the **single-fill** offer whose collateral is `1 KolatraDemoNft2` (or `KolatraDemoNft2`) and whose Duration is **2m** (typically **10.00 ₳** @ **10.00%**). Do **not** use a 24h NFT row. If the 2m NFT row is not listed yet, click **Refresh** every 5 minutes for up to 30 minutes; if it never appears, mark **BLOCKED** and say so.
3. Borrow against that 2m NFT offer and sign in Lace. Screenshots: `KOL-QA-20a_nft2m_review.png` (review box), `KOL-QA-20b_active.png` (My loans).
4. Do **not** repay the loan. Wait until it becomes **Overdue** (screenshot `KOL-QA-20c_overdue.png`), then wait about 10 more minutes.
5. Check **My loans**, **History** and the Lace token list.

**Expected**
- After the deadline the loan becomes **Overdue** and the keeper claims it automatically.
- The loan disappears from **My loans**.
- **History** shows the loan as `claimed`, with its Cardanoscan link.
- `KolatraDemoNft2` is no longer in the borrower wallet.

**PASS** if, after the deadline, the keeper claims the loan, the loan leaves My loans, History shows `claimed`, and the NFT is no longer in the borrower wallet. **FAIL** if 20 minutes after the deadline the loan is still in My loans or the NFT is still in the borrower wallet. Record the borrow and claim transaction hashes.
**Screenshots:** `KOL-QA-20a_nft2m_review.png`, `KOL-QA-20b_active.png`, `KOL-QA-20c_overdue.png`, `KOL-QA-20d_history_claimed.png`, `KOL-QA-20e_lace_nfts.png`.

### KOL-QA-21 — Create offer (lender, v3)
**Steps**
1. Still connected on Preprod with enough tADA (after KOL-QA-06 or with ≥ 10 tADA free). Open the **Create offer** tab.
2. Leave defaults for a KOL offer, or set: Principal **5**, APR **10**, Duration (hours) **24**, Min fill **5**, Collateral asset **$KOL (curated test token)**.
3. Click **Review offer**. Read the "Review before signing" box.
4. Click **Sign in wallet**, approve in Lace.
5. Wait for the banner, then open **My loans → As lender — open offers** and click **Refresh** (up to 3 min). Also check **Market** after Refresh.

**Expected**
- Review box: "Lock **5.00 ₳** at **10.00%** for **24h**. Min fill **5.00 ₳**." (or the values you typed).
- Banner with an Open badge: "Offer submitted: View on Cardanoscan".
- **My loans → As lender — open offers** shows your row: **5.00 ₳** @ **10.00%**, Duration **24h**, a **Cancel** button.
- After Refresh, **Market** shows a matching Open row that you created (Remaining **5.00 ₳**, Duration **24h**, APR **10.00%**).

**PASS** if the offer is submitted and listed under your open offers and in Market. **FAIL** otherwise (write the error text).
**Screenshots:** `KOL-QA-21a_review.png`, `KOL-QA-21b_submitted.png`, `KOL-QA-21c_myloans_offer.png`.

### KOL-QA-22 — Cancel open offer
**Steps**
1. Immediately after KOL-QA-21, stay on **My loans → As lender — open offers**.
2. On the **5.00 ₳** offer you created, click **Cancel**.
3. Read the "Review before signing" box, click **Sign in wallet**, approve in Lace.
4. Wait for the banner; after ≤ 3 min click **Refresh** on My loans and Market. Check **History**.

**Expected**
- Review box: "Cancel open offer and withdraw **5.00 ₳** principal."
- Banner: "Cancel submitted: View on Cardanoscan" (or the same wording with a Cancelled/Open badge).
- The offer disappears from **As lender — open offers** and from **Market**.
- ADA returns to your wallet minus fees (within ≈ 1 ₳ of the pre-offer balance after reclaiming the 5 ₳).
- **History** shows a `cancelled` (or Cancelled) row for that offer; Collateral / detail may read **`Min fill 5.00 ₳`**.

**PASS** if cancel submits, the offer is gone from My loans and Market, and History shows the cancel. **FAIL** otherwise.
**Screenshots:** `KOL-QA-22a_cancel_review.png`, `KOL-QA-22b_cancelled.png`, `KOL-QA-22c_history.png`.

### KOL-QA-23 — Retired v2 offers do not appear
**Steps**
1. Open https://kolatra.com and scroll to **Preprod references**. Note the **Loan script (v3)** address.
2. Open https://app.kolatra.com **Market** (wallet optional). Click **Refresh**. Count the Open rows and compare them to the seed table in KOL-QA-03 (plus any offer you still have open from this run — after KOL-QA-22 you should have none of your own).
3. For every Market row, check Duration / Price / Lock for full against that table (Remaining may differ after partial borrows).

**Expected**
- Landing **Loan script (v3)** is `addr_test1wp63r2…5zfq` (not retired v2 `addr_test1wpz6rt…3fcy`, not v1 `addr_test1wz6az…`).
- Market Open rows match the current v3 seed set from KOL-QA-03 (**8** rows when fully seeded: 4 KOL + 4 NFT, including the 2-minute KOL and the 2-minute single-fill NFT). The count can be lower by offers the tester filled or cancelled during this run. There are **no** unexplained extra Open offers that look like leftover retired-v2 market rows.
- You never see a Market state that still points testers at the old v2 script address.

**PASS** if landing shows the v3 script and Market only shows the current v3 offers (seed table ± known borrows). **FAIL** if the landing still shows a v2/v1 loan address, or Market is flooded with offers that cannot be matched to the v3 seed table.
**Screenshots:** `KOL-QA-23a_landing_v3.png`, `KOL-QA-23b_market_v3_only.png`.

---

## 2. Results table (fill in and return together with the screenshots)

| Case | Title | Result (PASS / FAIL / BLOCKED) | Screenshot file(s) | Notes (exact error text, numbers seen, console errors) |
|------|-------|---|---|---|
| KOL-QA-01 | Landing loads, links to app | | | |
| KOL-QA-02 | Landing references current + History deep link | | | |
| KOL-QA-03 | App loads, Market shows offers | | | |
| KOL-QA-04 | Only Preprod selectable | | | |
| KOL-QA-05 | Connect Lace | | | |
| KOL-QA-06 | Get test assets (mint) | | | |
| KOL-QA-07 | Second mint refused, no prompt | | | |
| KOL-QA-08 | Market validation messages | | | |
| KOL-QA-09 | Partial borrow 523 KOL | | | |
| KOL-QA-10 | My loans shows borrow | | | |
| KOL-QA-11 | Repay | | | |
| KOL-QA-12 | History shows events | | | |
| KOL-QA-13 | 2-minute offer expires and is auto-claimed | | | |
| KOL-QA-14 | NFT borrow + repay | | | |
| KOL-QA-15 | Error: insufficient KOL | | | |
| KOL-QA-16 | Error: rejected signature | | | |
| KOL-QA-17 | Explorer links | | | |
| KOL-QA-18 | Mobile viewport | | | |
| KOL-QA-19 | Mainnet blocked | | | |
| KOL-QA-20 | NFT default: unpaid 2m NFT loan claimed by keeper | | | |
| KOL-QA-21 | Create offer (lender, v3) | | | |
| KOL-QA-22 | Cancel open offer | | | |
| KOL-QA-23 | Retired v2 offers do not appear | | | |

**Tester:** ____________  **Date/time (with timezone):** ____________  **Chrome version:** ____________  **Lace version:** ____________

**Overall verdict:** PASS only if every case is PASS. List all FAIL/BLOCKED cases with one line each below, plus any other problem you noticed (typos, confusing wording, slow screens, console errors):

1. …
