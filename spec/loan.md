# Loan protocol

Fixed-rate collateralised lending for Kolatra. A lender locks an **Offer**; a
borrower accepts it into an **Active** loan; the borrower may **Repay** with
simple interest, the lender may **Claim** after the deadline, or the lender may
**Cancel** an unborrowed offer. Settings `pause_protocol` gates **Borrow** only.

## Actors

| Actor    | Role |
|----------|------|
| Lender   | Creates offers, cancels them, claims collateral after default. |
| Borrower | Borrows against collateral, repays principal + interest. |
| Admin    | Owns the Settings instance (`pause_protocol`). |

## Datum

`LoanDatum` is a sum type:

### `Offer`

| Field | Meaning |
|-------|---------|
| `lender` | Lender payment key hash. |
| `principal` | Lovelace offered. |
| `rate_bps` | Annual rate in basis points (10_000 = 100%). |
| `duration_ms` | Loan term once borrowed. |
| `min_collateral` | Minimum lovelace collateral the borrower must lock. |

### `Active`

| Field | Meaning |
|-------|---------|
| `lender` / `borrower` | Party key hashes. |
| `principal` / `rate_bps` | Copied from the offer. |
| `start_time` | POSIX ms when borrowed (validity lower bound). |
| `deadline` | `start_time + duration_ms`. |
| `collateral` | Lovelace locked as collateral. |

## Redeemers

| Redeemer | Input datum | Rules (summary) |
|----------|-------------|-----------------|
| `Borrow` | `Offer` | Protocol not paused; borrower signs; **exactly one** input whose payment credential is this script (stake ignored); exactly one continuing output at that payment credential with **full address equal to the spent Offer** (staking preserved); matching `Active` terms; `start_time = invalid_before`; borrower receives ≥ principal; Finite validity upper bound with width ≤ 1 h. |
| `Repay` | `Active` | Borrower signs; exactly one script payment-credential input; no continuing output at that payment credential; lender receives ≥ principal + interest accrued to the Finite **upper** bound; borrower receives ≥ collateral; validity width ≤ 1 h. |
| `Claim` | `Active` | Validity range entirely after `deadline`; lender signs; exactly one script payment-credential input; no continuing at that payment credential; lender receives ≥ collateral. |
| `Cancel` | `Offer` | Lender signs; exactly one script payment-credential input; lender receives ≥ principal; no continuing at that payment credential. |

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
payment credential; on **Borrow**, the continuing Active must also equal the
spent Offer's full address so staking delegation is preserved.

## Settings

The `loan` validator is parameterised by the settings NFT
(`settings_policy`, `settings_token_name`). **Borrow** reads
`ProtocolSettings { pause_protocol }` from a reference input and requires
`pause_protocol == False`. Repay, Claim, and Cancel are not gated by pause.

## Known limitations

- **No state / auth token.** Anyone can lock an arbitrary `Active` (or `Offer`)
  datum at the script address with any lovelace. The on-chain rules only
  constrain *spending* those UTxOs. Off-chain wallets and indexers must treat a
  loan as authentic only if it was created by a successful **Borrow** that spent
  a prior valid **Offer** (and, for production, preferably mint a unique thread
  NFT in that Borrow — deferred). Do not trust a lone Active UTxO found by
  address scan.
- Native-asset principal or collateral (lovelace only in this version).
- Partial repayments or rate changes after borrow.

## Threat model

See [`threat-model.md`](threat-model.md) for attack surface, mitigations, and
property-test coverage.
