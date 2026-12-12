# QA run 4 — 2026-12-12, about 13:30–13:44 CET

Case KOL-QA-20 (NFT default with KolatraDemoNft2 on a 2-minute offer), same wallet QA-Preprod. See [QA.md](QA.md).

**Verdict: PASS**

KOL-QA-20: PASS. The 2m loan with KolatraDemoNft2 became Overdue and was auto-claimed about 8–9 minutes after the deadline, disappearing from My loans and from Lace.

| Case | Result | Details | Transactions |
|---|---|---|---|
| KOL-QA-20 | PASS | Borrow 10.00 ₳ @ 10.00% (2m) with 1 KolatraDemoNft2 (~13:31:55) went Active (13:32:30, Deadline 13:32), then Overdue (~13:33:05), then claimed in History (13:41) and disappeared from My loans. In Lace (Tokens tab) only KolatraDemoNft1 and KolatraDemoNft3 remain; KolatraDemoNft2 is no longer there. Screenshot: KOL-QA-20a_nft2m_review.png, KOL-QA-20b_active.png, KOL-QA-20c_overdue.png, KOL-QA-20d_history_claimed.png, KOL-QA-20e_lace_nfts.png | Borrow: [ef31dc36](https://preprod.cardanoscan.io/transaction/ef31dc365587c4e3a7ef0a9fa133f58494d484f44c4c5797948923efad9e0497); claim: [c9187cd3](https://preprod.cardanoscan.io/transaction/c9187cd30023d665f1638d11a19ac1299f1f7da8dfe453f8d309e1291e53ec6d) |

All times are CET (UTC+1).

## UX observation (non-blocking)

- Opening History right after the claim showed "No loan history yet" (although /api/history returned 200 with the claimed event), and it stayed empty after 4 clicks on Refresh until a Ctrl+F5, which then loaded all rows.
