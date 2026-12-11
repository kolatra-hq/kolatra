# Loan protocol

Fixed-rate collateralised lending for Kolatra (**v2**). A lender locks an
**Offer**; borrowers take **partial fills** into independent **Active** loans;
each Active may **Repay** (borrower) or **Claim** (lender after deadline); the
lender may **Cancel** an unlent Offer remainder. Settings `pause_protocol`
gates **Borrow** only.

Principal is always ADA (lovelace). **Collateral is never ADA** — it is one
native asset (`policy_id` + `asset_name`) chosen by the lender. Min-UTxO ADA
(~1.46 ₳) that travels with the token is not collateral: it returns with the
asset on Repay / to the lender on Claim.

## Actors

| Actor    | Role |
|----------|------|
| Lender   | Creates offers, cancels remainders, claims collateral after default. |
| Borrower | Fills offers (partial or full), repays principal + interest. |
| Admin    | Owns the Settings instance (`pause_protocol`). |

## Datum

`LoanDatum` is a sum type:

### `Offer`

| Field | Meaning |
|-------|---------|
| `lender` | Lender payment key hash. |
| `principal_total` | Lovelace still available to borrow. |
| `rate_bps` | Annual rate in basis points (10_000 = 100%). |
| `duration_ms` | Loan term once a fill becomes Active. |
| `collateral` | `CollateralAsset { policy, name }` — native asset only. |
| `price_num` / `price_den` | Exact ratio: collateral units per lovelace. |
| `min_fill` | Minimum fill size (except when taking the whole remainder). |

Required collateral for a fill:
`ceil(amount * price_num / price_den)`.

### `Active`

| Field | Meaning |
|-------|---------|
| `lender` / `borrower` | Party key hashes. |
| `principal` / `rate_bps` | Copied from the fill. |
| `start_time` | POSIX ms when borrowed (validity lower bound). |
| `deadline` | `start_time + duration_ms`. |
| `collateral` | Same native asset as the Offer. |
| `collateral_qty` | Exact asset quantity locked. |

## Redeemers

| Redeemer | Input datum | Rules (summary) |
|----------|-------------|-----------------|
| `Borrow { amount }` | `Offer` | Protocol not paused; borrower signs; **exactly one** script payment-credential input; `amount` ≥ `min_fill` (or whole remainder); locks exact required collateral qty (reject lovelace-only / wrong asset / short qty); Active continuing output + optional continuing Offer with reduced `principal_total`; borrower receives ≥ amount; Finite validity upper bound with width ≤ 1 h. |
| `Repay` | `Active` | Borrower signs; exactly one script payment-credential input; no continuing at that payment credential; lender receives ≥ principal + interest accrued to the Finite **upper** bound; borrower receives ≥ collateral qty (+ companion ADA); validity width ≤ 1 h. |
| `Claim` | `Active` | Validity range entirely after `deadline`; lender signs; exactly one script payment-credential input; no continuing; lender receives ≥ collateral qty (+ companion ADA). |
| `Cancel` | `Offer` | Lender signs; exactly one script payment-credential input; lender receives ≥ `principal_total`; no continuing at that payment credential. |

## Interest

```
ceil(principal * rate_bps * elapsed_ms / (10_000 * 31_536_000_000))
```

`elapsed_ms` is `invalid_hereafter - start_time` (the Finite upper bound of the
validity range). Using the upper bound prevents a borrower from zeroing interest
by setting `invalid_before == start_time` while the transaction lands much later.
The year base is `31_536_000_000` ms (365 days). Borrow and Repay also require
`0 < upper - lower ≤ 3_600_000` ms.

## Double satisfaction

Every spend requires **exactly one input** whose `payment_credential` is this
script (`Script(own_script_hash)`), **regardless of stake credential**. Comparing
full addresses would miss stake-variant UTxOs of the same script and allow two
Repays to share one lender payment. Continuing outputs are likewise matched by
payment credential; on **Borrow**, Active (and continuing Offer) must also equal
the spent Offer's full address so staking delegation is preserved.

## Settings

The `loan` validator is parameterised by the settings NFT
(`settings_policy`, `settings_token_name`). **Borrow** reads
`ProtocolSettings { pause_protocol }` from a reference input and requires
`pause_protocol == False`. Repay, Claim, and Cancel are not gated by pause.

## Known limitations

- **No state / auth token.** Anyone can lock an arbitrary `Active` (or `Offer`)
  datum at the script address. The on-chain rules only constrain *spending*
  those UTxOs. Off-chain wallets and indexers must treat a loan as authentic
  only if it was created by a successful **Borrow** that spent a prior valid
  **Offer** (and, for production, preferably mint a unique thread NFT in that
  Borrow — deferred). Do not trust a lone Active UTxO found by address scan.
- ADA principal only; collateral is a single native asset (no multi-asset
  baskets).
- Partial repayments or rate changes after borrow are not supported.
- **Same-block eUTxO contention:** two borrowers racing the same Offer UTxO in
  one block — the second tx fails; the dApp refreshes and retries against the
  continuing Offer. Same-block atomic multi-fill is future work.

## Legacy v1 (retired)

v1 used ADA collateral and full-fill Borrow only. The preprod v1 loan script
address is **retired**; the dApp and `/api/market` / `/api/history` read **v2
only**. Any remaining v1 UTxOs are abandoned (no app support). See
`deployments/preprod.json` `legacyLoan` for the historical address.

## Threat model

See [`threat-model.md`](threat-model.md) for attack surface, mitigations, and
property-test coverage.
