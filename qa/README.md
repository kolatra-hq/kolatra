# Kolatra QA

This folder documents the end-user QA of Kolatra, a fixed-term, fixed-rate lending dApp on Cardano, running on the Preprod test network. Landing: https://kolatra.com. App: https://app.kolatra.com.

## Process

The QA is blind, black-box testing from an end user's point of view. The tester works only from the test plan in [QA.md](QA.md), with no access to the source code. The plan is executed in Google Chrome with the Lace wallet on Preprod and test ADA only. Each case has exact steps, expected results, PASS/FAIL criteria and named screenshots; the tester reports PASS, FAIL or BLOCKED for every case and takes a screenshot for both PASS and FAIL. The screenshot files are not stored in this repository; their names are kept in the run reports as references.

Each run is followed by a fix for the problems it found, and the next run re-checks the affected cases.

| File | Content |
|---|---|
| [QA.md](QA.md) | Current blind plan for **v3** rerun (cases KOL-QA-01 to KOL-QA-23; build `3929b2c`) |
| [run1.md](run1.md) | Run 1 results (history) |
| [run2.md](run2.md) | Run 2 results (history) |
| [run3.md](run3.md) | Run 3 results (history) |
| [run4.md](run4.md) | Run 4 results (KOL-QA-20, NFT default; history) |

## Summary

| Run | Date and time (CET) | Scope | PASS | FAIL | BLOCKED | Verdict | Fix afterwards |
|---|---|---|---|---|---|---|---|
| [1](run1.md) | 2026-12-12, 00:25–00:42 | KOL-QA-01 to 19 | 9 | 1 | 9 | FAIL. KOL-QA-06 (test-asset mint) failed with HTTP 500 from the faucet cosign endpoint, which blocked 9 cases. | [#68](https://github.com/kolatra-hq/kolatra/pull/68) (5a90fee): pure-JavaScript Workers cosign for the test-asset faucet; asset name in balance errors |
| [2](run2.md) | 2026-12-12, about 10:07–10:18 | Rerun from KOL-QA-06, same wallet; stopped after KOL-QA-12 | 3 | 3 | 0 | FAIL. KOL-QA-11 (repay) failed with a 404 on `txs/hash:index`. KOL-QA-09 and KOL-QA-12 were partial failures. 4 cases not run. | [#69](https://github.com/kolatra-hq/kolatra/pull/69) (6b31b44): loan UTxO resolution without `txs/hash:index` |
| [3](run3.md) | 2026-12-12 | KOL-QA-01 to 19, continued from KOL-QA-11 with the same wallet | 19 | 0 | 0 | PASS, 19/19 | [#70](https://github.com/kolatra-hq/kolatra/pull/70) (e5fe646): minor UX: settle message, NFT names in My loans, History refresh, 429 handling |
| [4](run4.md) | 2026-12-12, about 13:30–13:44 | KOL-QA-20 | 1 | 0 | 0 | PASS | [#72](https://github.com/kolatra-hq/kolatra/pull/72) (1e54a8b): History stale-empty cache + recrop How step |

**Final status:** run 3: 19/19 PASS; run 4: KOL-QA-20 PASS.

## On-chain evidence (Cardano Preprod)

| Transaction | Case | Run | Link |
|---|---|---|---|
| Preprod faucet funding of the QA wallet (10,000 tADA) | Setup | 1 | [e905c777467ec7f4ed756161a96a1f7c23f78e4f1d55128a98ea2e4d6d5d4eab](https://preprod.cardanoscan.io/transaction/e905c777467ec7f4ed756161a96a1f7c23f78e4f1d55128a98ea2e4d6d5d4eab) |
| Earlier keeper claim, opened from a History link | KOL-QA-17 | 1 | [a45a7318e5f47840841456e306a5d54ae680052dd3a02d42beafcc18bd12edb3](https://preprod.cardanoscan.io/transaction/a45a7318e5f47840841456e306a5d54ae680052dd3a02d42beafcc18bd12edb3) |
| Test-asset mint (1000 KOL + KolatraDemoNft1–3) | KOL-QA-06 | 2, 3 | [30163fafeff3168a9b85a04876a977efa95665fc3b7f6c0b2e0c8b4307551efd](https://preprod.cardanoscan.io/transaction/30163fafeff3168a9b85a04876a977efa95665fc3b7f6c0b2e0c8b4307551efd) |
| Borrow 523 KOL for 3.92 ₳ @ 10.00% (3d) | KOL-QA-09 | 2, 3 | [90718b7b6f5589e2d3476f1a509dbff0b10f46548c550d191ef2419098d297a8](https://preprod.cardanoscan.io/transaction/90718b7b6f5589e2d3476f1a509dbff0b10f46548c550d191ef2419098d297a8) |
| Repay of the 3.92 ₳ loan | KOL-QA-11 | 3 | [0c7768738e480734ea82070a126e3ef98d608273c9bb2255dcc1e6025d47ced7](https://preprod.cardanoscan.io/transaction/0c7768738e480734ea82070a126e3ef98d608273c9bb2255dcc1e6025d47ced7) |
| Borrow 200 KOL for 1.50 ₳ (2m) | KOL-QA-13 | 3 | [6bbbf5764de0c3efa86bb43f4a1b48b5867bdfc19a0bcfec2174c96582b10b29](https://preprod.cardanoscan.io/transaction/6bbbf5764de0c3efa86bb43f4a1b48b5867bdfc19a0bcfec2174c96582b10b29) |
| Keeper claim of the expired 2m loan | KOL-QA-13 | 3 | [85a03caa4bee448cb0c31d741be63a803778910b465726d5f91f0a7df405b5eb](https://preprod.cardanoscan.io/transaction/85a03caa4bee448cb0c31d741be63a803778910b465726d5f91f0a7df405b5eb) |
| NFT borrow 10.00 ₳ @ 10.00% (24h) with KolatraDemoNft1 | KOL-QA-14 | 3 | [ad474d0bac7d84b5290b3c7b9439417749c3eac8dbfcb1dfab97d558797d293b](https://preprod.cardanoscan.io/transaction/ad474d0bac7d84b5290b3c7b9439417749c3eac8dbfcb1dfab97d558797d293b) |
| NFT repay, KolatraDemoNft1 returned | KOL-QA-14 | 3 | [c4bca2f23a7f5c9cceffaff324b8b8f193e27ccc40813e96c3914e85e41d1a56](https://preprod.cardanoscan.io/transaction/c4bca2f23a7f5c9cceffaff324b8b8f193e27ccc40813e96c3914e85e41d1a56) |
| NFT default borrow 10.00 ₳ @ 10.00% (2m) with KolatraDemoNft2 | KOL-QA-20 | 4 | [ef31dc365587c4e3a7ef0a9fa133f58494d484f44c4c5797948923efad9e0497](https://preprod.cardanoscan.io/transaction/ef31dc365587c4e3a7ef0a9fa133f58494d484f44c4c5797948923efad9e0497) |
| Keeper claim of the defaulted NFT loan | KOL-QA-20 | 4 | [c9187cd30023d665f1638d11a19ac1299f1f7da8dfe453f8d309e1291e53ec6d](https://preprod.cardanoscan.io/transaction/c9187cd30023d665f1638d11a19ac1299f1f7da8dfe453f8d309e1291e53ec6d) |
