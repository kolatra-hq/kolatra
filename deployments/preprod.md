# Preprod deployment

Public identifiers for Cardano **preprod**. Safe to commit.

| Field | Value |
|-------|-------|
| Network | `preprod` |
| Settings policy id | `7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0` |
| Settings token name | `73657474696e6773` |
| Settings script address | `addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es` |
| Loan script hash | `b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936` |
| Loan script address | `addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0` |
| Settings NFT UTxO | `3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536#0` |
| Auth payment key hash | `8966589af168a533bbd5b66814afd67315f1884ee41c968331298aa6` |
| Apply delay (ms) | `0` |
| Seed UTxO | `d1144113a745a18b6c9f7f639e84c922fe556a5e404f923cf1d65fd3c65a1dc0#0` |
| Settings launch tx | [`3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536`](https://preprod.cardanoscan.io/transaction/3e320bbb94172556c70a7302ed7af35a5ec4d4572589d5861611f3eddd7c2536) |
| Recorded at (UTC) | 2026-12-10T22:55:20.693Z |

## Smoke

| Step | Tx |
|------|-----|
| Offer | [`330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b`](https://preprod.cardanoscan.io/transaction/330faa26b947ca4ba860721d3d36dc967da3feaf987c15acd17cf4b074d7565b) |
| Borrow | [`6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f`](https://preprod.cardanoscan.io/transaction/6655666ba6351349a5296e2eb44a1810bbd0880f961439fea192c7df28b2e08f) |
| Repay | [`b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b`](https://preprod.cardanoscan.io/transaction/b9320fc658204efc1e99dfe894d30a2230ce6321c5bb01ec6558c8056014674b) |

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
