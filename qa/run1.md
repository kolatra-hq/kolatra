# QA run 1 — 2026-12-12, 00:25–00:42 CET

Blind black-box run of the test plan [QA.md](QA.md), cases KOL-QA-01 to KOL-QA-19, on Cardano Preprod. Chrome 157.0.8103.78, Lace 2.5.2. New Lace wallet on Preprod, funded with 10,000 tADA from the Preprod faucet. Lace did not ask to set collateral at any step.

**Overall verdict: FAIL** (9 PASS, 1 FAIL, 9 BLOCKED by the failure of KOL-QA-06).

The blocker was in the backend of the test-asset faucet (`POST https://app.kolatra.com/api/test-assets/cosign`), which returned HTTP 500 with `Aborted(CompileError: WebAssembly.instantiate(): Wasm code generation disallowed by embedder)`. Because 1000 KOL and the 3 demo NFTs could not be minted, the cases that need those assets were blocked. Everything else was executed and validated.

| Case | Title | Result | Details |
|---|---|---|---|
| KOL-QA-01 | Landing loads, links to app | PASS | Title, H1, sections and BUSL-1.1 footer exact; analytics banner declined (Decline); Launch app opens https://app.kolatra.com/; 0 console errors. Screenshot: KOL-QA-01_landing.png, KOL-QA-01_landing_full.png |
| KOL-QA-02 | Landing references current + History deep link | PASS | The 9 rows are exact; Loan script (v2) addr_test1wpz6rt…3fcy (addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy), hash 45a1ad65…cf7e; Cardanoscan preprod links open OK (no 404); History links point to #history and open the app directly on the History tab. Screenshot: KOL-QA-02_landing_refs.png, KOL-QA-02_history_deeplink.png |
| KOL-QA-03 | App loads, Market shows offers | PASS | Header, tabs (Market, History), texts and footer exact; 7 Open offers with matching prices (order slightly different from the plan); 0 console errors. Screenshot: KOL-QA-03_market_nowallet.png |
| KOL-QA-04 | Only Preprod selectable | PASS | Only Cardano Preprod (selected) and Cardano Mainnet (disabled, "Coming soon"); no Midnight entries; Esc closes the menu. Screenshot: KOL-QA-04_network_menu.png |
| KOL-QA-05 | Connect Lace | PASS | Modal text exact, Recommended badge on Lace; connected as addr_test1…qsa3l0yz with 10000.00 ₳, Disconnect, 4 tabs and Get test assets; 0 console errors. Screenshot: KOL-QA-05a_connect_modal.png, KOL-QA-05b_connected.png |
| KOL-QA-06 | Get test assets (mint) | **FAIL** | On clicking Get test assets, POST /api/test-assets/cosign returns 500 and a red banner: Aborted(CompileError: WebAssembly.instantiate(): Wasm code generation disallowed by embedder). No Lace popup opens; no KOL or NFTs are minted (retried about 10 times after reloads and reconnections). There is no 06c because nothing was minted. Screenshot: KOL-QA-06a_before_mint.png, KOL-QA-06b_mint_result.png |
| KOL-QA-07 | Second mint refused, no prompt | BLOCKED | Blocked by KOL-QA-06: without a first mint, the 24h cooldown and the 1000 KOL cap do not trigger; after reload/reconnect the button is still enabled and returns the same Wasm 500. Screenshot: KOL-QA-07_second_mint_refused.png |
| KOL-QA-08 | Market validation messages | PASS | 3d row: abc gives "Enter a whole-number KOL pledge"; 1 gives "Pledge too small for min fill (1.00 ₳) or remaining principal". No Lace popup and no transaction. Screenshot: KOL-QA-08_validation.png |
| KOL-QA-09 | Partial borrow 523 KOL | BLOCKED | Blocked by KOL-QA-06 (wallet holds 0 KOL). |
| KOL-QA-10 | My loans shows borrow | BLOCKED | Blocked by KOL-QA-09. |
| KOL-QA-11 | Repay | BLOCKED | Blocked by KOL-QA-09. |
| KOL-QA-12 | History shows events | BLOCKED | Partial check OK: the table loads without error, columns exact, offer/cancelled rows show Min fill 1.00 ₳, earlier claimed/borrowed/repaid rows show 200 KOL / 523 KOL / 10 KOL (no 0.00 ₳, no bare numbers, no 1000000 KOL). Marked BLOCKED because our KOL-QA-09/11 transactions do not exist. Screenshot: KOL-QA-12_history.png |
| KOL-QA-13 | 2-minute offer expires and is auto-claimed | BLOCKED | Blocked by KOL-QA-06 (requires 200 KOL). |
| KOL-QA-14 | NFT borrow + repay | BLOCKED | Blocked by KOL-QA-06 (requires KolatraDemoNft1–3). |
| KOL-QA-15 | Error: insufficient KOL | PASS | 3d row with 5000 KOL (Borrow 37.50 ₳ @ 10.00% for 3d): on clicking Sign in wallet a readable red banner appears: "5000 of b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c are missing: the transaction takes 5000, and 0 are available." No transaction is sent; the app stays usable. (See the UX note below.) Screenshot: KOL-QA-15_insufficient_kol.png |
| KOL-QA-16 | Error: rejected signature | BLOCKED | Blocked by KOL-QA-06: with 150 KOL it fails before Lace opens, with "150 of b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c are missing: the transaction takes 150, and 0 are available." Screenshot: KOL-QA-16_rejected.png |
| KOL-QA-17 | Explorer links | BLOCKED | Partial check OK: the History link opens [a45a7318…12edb3](https://preprod.cardanoscan.io/transaction/a45a7318e5f47840841456e306a5d54ae680052dd3a02d42beafcc18bd12edb3) in a new tab (host preprod., 64 hex, confirmed). Marked BLOCKED because the mint (06) and borrow (09) banners are missing. Screenshot: KOL-QA-17_explorer.png |
| KOL-QA-18 | Mobile viewport | PASS | Tested at 390×844: no horizontal page scroll (html 390 px); the Market (779 px) and History (623 px) tables scroll inside their 333 px container; Borrow button reachable. Screenshot: KOL-QA-18a_mobile_landing.png, KOL-QA-18b_mobile_market.png, KOL-QA-18c_mobile_history.png |
| KOL-QA-19 | Mainnet blocked | PASS | On Mainnet the exact red banner "This wallet is on Mainnet. Switch it to Preprod and connect again." is shown; the app stays disconnected (Connect wallet, no Create offer/My loans). Lace switched back to Preprod (10,000 tADA intact). Screenshot: KOL-QA-19_mainnet_blocked.png |

## Failures, blocks and improvements found

1. FAIL KOL-QA-06 (critical): `POST https://app.kolatra.com/api/test-assets/cosign` returns HTTP 500 because of `CompileError: WebAssembly.instantiate(): Wasm code generation disallowed by embedder`.
2. BLOCKED KOL-QA-07, 09, 10, 11, 12 (partial), 13, 14, 16, 17 (partial): all blocked by the missing KOL and KolatraDemoNft1–3 from KOL-QA-06.
3. Minor UX (KOL-QA-15 / 16): the insufficient-balance error shows the full hexadecimal asset ID (b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c) instead of KOL.

**Fix after this run:** [#68](https://github.com/kolatra-hq/kolatra/pull/68) (5a90fee), pure-JavaScript Workers cosign for the test-asset faucet, and the asset name in balance errors.
