# QA run 3 — 2026-12-12

Blind black-box run of the test plan [QA.md](QA.md), cases KOL-QA-01 to KOL-QA-19, on Cardano Preprod, after the fix in [#69](https://github.com/kolatra-hq/kolatra/pull/69). Continued from KOL-QA-11 with the same Preprod wallet (QA-Preprod) that borrowed in run 2. Targets: https://kolatra.com and https://app.kolatra.com. Chrome 157.0.8103.78, Lace 2.5.2. Wallet address: addr_test1qpgq9d8gfvtaaqjflxlwpmgd076crf2z0ztn0j8ykdkf9xy887228vtljvk04prg0rpumhg5j0d6ccnxxxwwahfqdcqsa3l0yz.

**Verdict: PASS (19 / 19)**

| Case | Result | Details | Transactions |
|---|---|---|---|
| KOL-QA-01 | PASS | Landing loads cleanly without errors. Screenshot: KOL-QA-01_landing.png, KOL-QA-01_landing_full.png | |
| KOL-QA-02 | PASS | Loan script (v2) addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy, hash 45a1ad65…cf7e; History deep link works. Screenshot: KOL-QA-02_landing_refs.png, KOL-QA-02_history_deeplink.png | |
| KOL-QA-03 | PASS | 7 Open market rows match the expected prices without a wallet connected. Screenshot: KOL-QA-03_market_nowallet.png | |
| KOL-QA-04 | PASS | Only Cardano Preprod active; Cardano Mainnet disabled. Screenshot: KOL-QA-04_network_menu.png | |
| KOL-QA-05 | PASS | Lace QA-Preprod connects cleanly. Screenshot: KOL-QA-05a_connect_modal.png, KOL-QA-05b_connected.png | |
| KOL-QA-06 | PASS | Minted 1000 KOL + KolatraDemoNft1–3. Screenshot: KOL-QA-06a_before_mint.png, KOL-QA-06b_mint_result.png, KOL-QA-06c_lace_tokens.png | Mint: [30163faf](https://preprod.cardanoscan.io/transaction/30163fafeff3168a9b85a04876a977efa95665fc3b7f6c0b2e0c8b4307551efd) |
| KOL-QA-07 | PASS | Second mint blocked (button disabled, cooldown and cap shown, no Lace popup). Screenshot: KOL-QA-07_second_mint_refused.png | |
| KOL-QA-08 | PASS | Input validation banners exact for `abc` and `1`. Screenshot: KOL-QA-08_validation.png | |
| KOL-QA-09 | PASS | Borrow 523 KOL for 3.92 ₳ @ 10.00% (3d). Screenshot: KOL-QA-09a_review.png, KOL-QA-09b_submitted.png, KOL-QA-09c_lace_after.png | Borrow: [90718b7b](https://preprod.cardanoscan.io/transaction/90718b7b6f5589e2d3476f1a509dbff0b10f46548c550d191ef2419098d297a8) |
| KOL-QA-10 | PASS | Active loan 3.92 ₳ @ 10.00%, Deadline Dec 15, 2026 10:12 AM. Screenshot: KOL-QA-10_myloans.png | |
| KOL-QA-11 | PASS | Repaid the 3.92 ₳ loan (total ≈ 3.922559 ₳); loan cleared from My loans; header balance 9998.95 ₳ (0.84 ₳ below A0 9999.79 ₳). Note: KOL-QA-11a_repay_review.png is the review screenshot from run 2 on that same loan. Screenshot: KOL-QA-11a_repay_review.png, KOL-QA-11b_repaid.png | Repay: [0c776873](https://preprod.cardanoscan.io/transaction/0c7768738e480734ea82070a126e3ef98d608273c9bb2255dcc1e6025d47ced7) |
| KOL-QA-12 | PASS | History lists both borrowed (90718b7b…d297a8, 10:13 AM) and repaid (0c776873…47ced7, 11:31 AM) for 523 KOL / 3.92 ₳ / 10.00% / 3d; both Cardanoscan links load. Screenshot: KOL-QA-12_history.png | |
| KOL-QA-13 | PASS | 2m borrow of 200 KOL for 1.50 ₳ @ 10.00% went Active, then Overdue, then auto-claimed in about 3 min; removed from My loans; claimed row in History. Screenshot: KOL-QA-13a_2m_review.png, KOL-QA-13b_active.png, KOL-QA-13c_overdue.png, KOL-QA-13d_history_claimed.png | Borrow (2m): [6bbbf576](https://preprod.cardanoscan.io/transaction/6bbbf5764de0c3efa86bb43f4a1b48b5867bdfc19a0bcfec2174c96582b10b29); claim: [85a03caa](https://preprod.cardanoscan.io/transaction/85a03caa4bee448cb0c31d741be63a803778910b465726d5f91f0a7df405b5eb) |
| KOL-QA-14 | PASS | Borrowed 10.00 ₳ @ 10.00% (24h) locking 1 KolatraDemoNft1, then repaid; loan cleared and KolatraDemoNft1 ×1 returned to Lace. Screenshot: KOL-QA-14a_nft_review.png, KOL-QA-14b_nft_loan.png, KOL-QA-14c_nft_returned.png | NFT borrow: [ad474d0b](https://preprod.cardanoscan.io/transaction/ad474d0bac7d84b5290b3c7b9439417749c3eac8dbfcb1dfab97d558797d293b); NFT repay: [c4bca2f2](https://preprod.cardanoscan.io/transaction/c4bca2f23a7f5c9cceffaff324b8b8f193e27ccc40813e96c3914e85e41d1a56) |
| KOL-QA-15 | PASS | Blocked properly when the collateral exceeds the balance (UX note: displays the raw hex asset ID instead of KOL). Screenshot: KOL-QA-15_insufficient_kol.png | |
| KOL-QA-16 | PASS | Rejecting the Lace signature on 150 KOL (3d) shows the exact alert: "You rejected the request in the wallet. Nothing was submitted." Screenshot: KOL-QA-16_rejected.png | |
| KOL-QA-17 | PASS | All 3 Cardanoscan Preprod links verified: mint (block 5519941), borrow (block 5519951), History repay (block 5520158). Screenshot: KOL-QA-17_explorer.png | |
| KOL-QA-18 | PASS | Mobile 390×844 layout clean across landing, Market and History. Screenshot: KOL-QA-18a_mobile_landing.png, KOL-QA-18b_mobile_market.png, KOL-QA-18c_mobile_history.png | |
| KOL-QA-19 | PASS | Mainnet wallet blocked properly; Lace switched back to Preprod. Screenshot: KOL-QA-19_mainnet_blocked.png | |

## UX / minor observations (non-blocking)

1. KOL-QA-14, immediate repay: clicking Repay right after the borrow confirmation threw a temporary lovelace shortage ("11572391 lovelace are missing…"); retrying 1–2 min later succeeded once the UTxOs settled.
2. KOL-QA-14, loan card: the My loans card shows principal, APR and deadline, but does not display the locked NFT name/collateral on the card itself.
3. History initial load: after a full navigation, History occasionally opens empty or stale until Refresh is clicked.
4. Wallet persistence: full page reloads disconnect the wallet and require reconnecting Lace.
5. Rate limiting / polling: rapid refreshes on My loans triggered Cloudflare 429 (1015) on /api/blockfrost/*; normal spacing avoided it. Polling newly submitted transactions logs 404s on /api/blockfrost/txs/<hash> until they are indexed.
6. KOL-QA-15 label: the insufficient-balance banner prints the raw hex asset ID (b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c) instead of KOL. Maintainer note: this screenshot was carried over from run 1 and predates PR #68; the current build shows the asset name (KOL).

**Fix after this run:** [#70](https://github.com/kolatra-hq/kolatra/pull/70) (e5fe646), minor UX: settle message, NFT names in My loans, History refresh, 429 handling.
