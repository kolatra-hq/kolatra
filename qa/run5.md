# QA run 5 — 2026-12-12, 19:53–21:05 CET

Full blind suite KOL-QA-01 to KOL-QA-23 against loan **v3** (main @ 3929b2c), with a fresh Lace wallet (QA-Preprod-v3, Lace 2.5.2, Chrome 157). See [QA.md](QA.md).

**Verdict: PASS (23/23)**

| Case | Title | Result | Details | Transactions |
|---|---|---|---|---|
| KOL-QA-01 | Landing loads, links to app | PASS | Title, sections and BUSL-1.1 footer correct; no console errors; Launch app opens app.kolatra.com. | — |
| KOL-QA-02 | Landing references + History deep link | PASS | 9 Preprod rows; loan v3 address and lifecycle offer open on Cardanoscan; History links open at #history. | — |
| KOL-QA-03 | App loads, Market shows offers | PASS | 8 Open rows (4 KOL + 4 NFT) in under 10 s; no console errors. | — |
| KOL-QA-04 | Only Preprod selectable | PASS | Cardano Preprod (active) and Cardano Mainnet (Coming soon, disabled) only. | — |
| KOL-QA-05 | Connect Lace | PASS | Modal copy and Recommended badge exact; wallet connected with 4 tabs. | — |
| KOL-QA-06 | Get test assets (mint) | PASS | 1000 KOL + KolatraDemoNft1–3 received (block 5521552). | [227088de](https://preprod.cardanoscan.io/transaction/227088de8257fe033003b699b597f831e58009a52ef792f9fe104819fb884b15) |
| KOL-QA-07 | Second mint refused, no prompt | PASS | Button disabled (cooldown), and after reload (cap 1000); no Lace popup. | — |
| KOL-QA-08 | Market validation messages | PASS | "abc" and "1" show the expected validation messages. | — |
| KOL-QA-09 | Partial borrow 523 KOL | PASS | Borrow 3.92 ₳ @ 10.00% for 3d, 523 KOL locked; remaining 500.00 → 496.07 ₳. | [ac10f4dd](https://preprod.cardanoscan.io/transaction/ac10f4dd858f8178f6d2b8dcefc3b80e4ec9b2dccaa03a58a28edc74378f1917) |
| KOL-QA-10 | My loans shows borrow | PASS | Active 3.92 ₳, 523 KOL, Repay visible. | — |
| KOL-QA-11 | Repay | PASS | Total ≈ 3.922503 ₳; loan removed, KOL returned. | [1b166c7a](https://preprod.cardanoscan.io/transaction/1b166c7a39afb16582ae67858f8a508065f31a8e2c3dd219b24beb03894110ea) |
| KOL-QA-12 | History shows events | PASS | borrowed and repaid rows with valid Preprod links. | — |
| KOL-QA-13 | 2-minute offer expires, auto-claimed | PASS | 1.50 ₳ / 200 KOL: Active → Overdue (20:25) → claimed by keeper (20:31). | Borrow [241e1e26](https://preprod.cardanoscan.io/transaction/241e1e268f3ee5ef3499c0dce9c144f5e040dd4862f04719528c8cc225b42f5f); claim [4c98dd13](https://preprod.cardanoscan.io/transaction/4c98dd13acf689adcedbc4d077ffaffca81d7abb3bf82f40a0ec5fc1b38f46ab) |
| KOL-QA-14 | NFT borrow + repay | PASS | 10.00 ₳ against KolatraDemoNft1 (24h); offer left Market; NFT back in Lace after repay. | Borrow [55a115b4](https://preprod.cardanoscan.io/transaction/55a115b4483dd291d9d98cb50e39e81921065233263ebed00fb476643da51491); repay [70990385](https://preprod.cardanoscan.io/transaction/70990385a4423dca03908c686fc14eb5ce878c5726474a7a09ed99b08c4834c2) |
| KOL-QA-15 | Error: insufficient KOL | PASS | Blocked before Lace opens with the exact message. | — |
| KOL-QA-16 | Error: rejected signature | PASS | Exact message; nothing submitted; buttons still work. | — |
| KOL-QA-17 | Explorer links | PASS | mint, borrow and repay links open preprod.cardanoscan.io in a new tab. | — |
| KOL-QA-18 | Mobile viewport | PASS | 390×844: no global horizontal scroll; tables scroll internally. | — |
| KOL-QA-19 | Mainnet blocked | PASS | Exact message; stays disconnected. | — |
| KOL-QA-20 | NFT default, claimed by keeper | PASS | 2m loan with KolatraDemoNft2: Active → Overdue (20:52) → claimed (21:01); NFT no longer in Lace. | Borrow [3b820ba2](https://preprod.cardanoscan.io/transaction/3b820ba22962d23ab23738c42a3ad9cdb7af349e040e642e89103070db24cf74); claim [a9943611](https://preprod.cardanoscan.io/transaction/a9943611179aa89c53aa3eed367b0a11ef4e6f29af621f3eb59c0ddcd53759d4) |
| KOL-QA-21 | Create offer (lender, v3) | PASS | 5.00 ₳ @ 10.00%, 24h, min fill 5.00 ₳; listed in My loans and Market. | [91cd4579](https://preprod.cardanoscan.io/transaction/91cd45797a54a7cb1da8e8a8b728dd257055167ec79f0af2c055ab20ce3a00a6) |
| KOL-QA-22 | Cancel open offer | PASS | Offer removed from My loans and Market; funds returned; cancelled row in History. | [81025199](https://preprod.cardanoscan.io/transaction/81025199ae1c2f30873743d5f8e69b1c50fba77fa73f6ba1026484866d185ebe) |
| KOL-QA-23 | Retired v2 offers do not appear | PASS | Landing points only to v3; Market shows exactly the 8 v3 seed offers. | — |

All times are CET (UTC+1). All transactions above are confirmed on Preprod.

## Observations (non-blocking)

- After back-to-back transactions, the wallet's CIP-30 UTxO view can take 1–5 minutes to refresh, which may show a transient "Not enough ..." or "Your previous transaction is still settling" notice until it catches up or the page is reloaded.
- While a just-submitted tx confirms, the browser console shows expected 404s on the tx lookup, and 429s if Refresh in My loans is clicked too quickly.
- In History, single-fill NFT offers show Min fill equal to their principal (10.00 / 11.00 / 12.00 ₳), while KOL offers show Min fill 1.00 ₳ (by design).
