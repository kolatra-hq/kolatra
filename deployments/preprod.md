# Preprod deployment

Public identifiers for Cardano **preprod**. Safe to commit.

| Field | Value |
|-------|-------|
| Network | `preprod` |
| Protocol | v3 (Offer/Loan thread NFTs, native-asset collateral, partial fills) |
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `7511a991830498eacc05c0927a998f7c55ae7fb6678ebe7549534a68` |
| Loan script address | `addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Auth payment key hash | `8966589af168a533bbd5b66814afd67315f1884ee41c968331298aa6` |
| Apply delay (ms) | `0` |
| Seed UTxO | `d1144113a745a18b6c9f7f639e84c922fe556a5e404f923cf1d65fd3c65a1dc0#0` |
| Settings launch tx | [`3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536`](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| Recorded at (UTC) | 2026-12-12T18:10:20.511Z |

## Smoke

| Step | Tx |
|------|-----|
| Offer | [`a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434`](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| Borrow | [`6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9`](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| Repay | [`4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190`](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |

## Lifecycle (v3)

| Step | Tx |
|------|-----|
| Offer (partial) | [`a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434`](https://preprod.cardanoscan.io/transaction/a0a290df5cca3c957bf5dedac26dcf7155209ebc3941e01108c8665aac7e7434) |
| Borrow fill 1 | [`6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9`](https://preprod.cardanoscan.io/transaction/6e38bba993ca03120aaa091e3e3e196a703fed5f2e625e4a4809311de40b53f9) |
| Borrow fill 2 | [`427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5`](https://preprod.cardanoscan.io/transaction/427a0d89395949ff3c0638f41ea7813114699974013b86e62b8e17aec27f28b5) |
| Repay | [`4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190`](https://preprod.cardanoscan.io/transaction/4c7b76f1731433eb66eb59a6a03a61ead6c74e8eb3cb8ea2cb38899eb6f14190) |
| Claim | [`78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789`](https://preprod.cardanoscan.io/transaction/78f96c874177d81e086b1aa005c368d60a0730622e26e4b206c7a22119a17789) |
| Cancel remainder | [`a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde`](https://preprod.cardanoscan.io/transaction/a70b83f87ed8357f7a51e7a0471f16bf09a06057581d841d89675cc0bc7b1bde) |

Machine-readable copy: [`preprod.json`](./preprod.json).  
Off-chain persistence: [`../off-chain/settings.json`](../off-chain/settings.json).  
Summary + Pages settings: [`README.md`](./README.md).

Frontend public env (build-time):

```bash
VITE_CARDANO_NETWORK=preprod
VITE_BLOCKFROST_API_URL=/api/blockfrost
VITE_SETTINGS_POLICY_ID=7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0
VITE_SETTINGS_TOKEN_NAME=73657474696e6773
VITE_SETTINGS_ADDRESS=addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es
```
