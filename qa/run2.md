# QA run 2 — 2026-12-12, about 10:07–10:18 CET

Rerun from KOL-QA-06 with the same Preprod wallet, after the fix in [#68](https://github.com/kolatra-hq/kolatra/pull/68). The run covered KOL-QA-06, 07, 09, 10, 11 and 12 and stopped after KOL-QA-12 because of a blocking bug in KOL-QA-11 (Repay). KOL-QA-13, 14, 16 and 17 were not run.

**Verdict: FAIL** (3 PASS, 3 FAIL including 2 partial, 0 BLOCKED, 4 not run).

| Case | Result | Details | Transactions |
|---|---|---|---|
| KOL-QA-06 | PASS | POST /api/test-assets/cosign returned 200; 1000 KOL + KolatraDemoNft1–3 minted; fee 0.204617 ₳; balance 9,999.795383 ₳. No collateral prompt. | Mint: [30163faf](https://preprod.cardanoscan.io/transaction/30163fafeff3168a9b85a04876a977efa95665fc3b7f6c0b2e0c8b4307551efd) |
| KOL-QA-07 | PASS | Button disabled after the mint ("Faucet cooldown: try again in ~24h. (~24h left)") and after reload/reconnect ("Wallet already holds 1000 KOL (cap 1000). Spend or wait before requesting more."), with no Lace popup. | |
| KOL-QA-09 | FAIL (partial) | Transaction OK on-chain and in the app, Lace out of date. Borrow of 523 KOL for 3.92 ₳ @ 10.00% on the 3d row confirmed: +1.484694 ₳ net, -523 KOL, Remaining dropped from 492.15 ₳ to 488.23 ₳ and the Kolatra header rose to 10001.28 ₳. The only failure was that the Lace panel did not refresh its balances (it kept showing 1000 KOL and 9,999.795383 ₳). Maintainer note: wallet-side panel refresh, not a Kolatra defect; the on-chain result was correct. | Borrow: [90718b7b](https://preprod.cardanoscan.io/transaction/90718b7b6f5589e2d3476f1a509dbff0b10f46548c550d191ef2419098d297a8) |
| KOL-QA-10 | PASS | My loans shows the loan as Active (3.92 ₳ @ 10.00%, Owed now ≈ 3.922502 ₳, Interest at deadline ≈ 0.003224 ₳, Deadline Dec 15, 2026, 10:12 AM, Repay button) and the lender sections empty. | |
| KOL-QA-11 | **FAIL** | Bug in Repay. On clicking Sign in wallet in the Repay review (Total ≈ 3.922503 ₳), Lace does not open and a red banner appears: "That loan UTxO is no longer available (already spent). Refresh the list." (retried 8 times after Refresh; the loan is still Active on-chain). The console shows 404 errors on `GET /api/blockfrost/txs/90718b7b…d297a8:0` (that `/txs/<hash>:0` format returns 404, and the app appears to interpret it as an already spent UTxO). | |
| KOL-QA-12 | FAIL (partial) | The History table loads without error and shows our borrowed row (3.92 ₳, 10.00%, 3d, 523 KOL, Dec 12 10:13 AM, link 90718b7b…d297a8 working on Cardanoscan Preprod), but our repaid row is missing because of the KOL-QA-11 failure. | Borrow: [90718b7b](https://preprod.cardanoscan.io/transaction/90718b7b6f5589e2d3476f1a509dbff0b10f46548c550d191ef2419098d297a8) |
| KOL-QA-13 | Not run | Run stopped after KOL-QA-12. | |
| KOL-QA-14 | Not run | Run stopped after KOL-QA-12. | |
| KOL-QA-16 | Not run | Run stopped after KOL-QA-12. | |
| KOL-QA-17 | Not run | Run stopped after KOL-QA-12. | |

**Fix after this run:** [#69](https://github.com/kolatra-hq/kolatra/pull/69) (6b31b44), loan UTxO resolution without `txs/hash:index`.
