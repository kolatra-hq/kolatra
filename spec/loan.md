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
| `start_time` | POSIX ms when borrowed (`invalid_before`). |
| `deadline` | `start_time + duration_ms`. |
| `collateral` | Lovelace locked as collateral. |

## Redeemers

| Redeemer | Input datum | Rules (summary) |
|----------|-------------|-----------------|
| `Borrow` | `Offer` | Protocol not paused; borrower signs; continuing `Active` at the script with matching terms, `start_time = invalid_before`, `collateral >= min_collateral`; borrower receives ≥ principal. |
| `Repay` | `Active` | Borrower signs; no continuing loan; lender receives ≥ principal + interest; borrower receives ≥ collateral. |
| `Claim` | `Active` | Validity range entirely after `deadline`; lender signs; lender receives ≥ collateral. |
| `Cancel` | `Offer` | Lender signs; lender receives ≥ principal; no continuing offer. |

## Interest

```
ceil(principal * rate_bps * elapsed_ms / (10_000 * 31_536_000_000))
```

`elapsed_ms` is `invalid_before - start_time`. The year base is
`31_536_000_000` ms (365 days).

## Settings

The `loan` validator is parameterised by the settings NFT
(`settings_policy`, `settings_token_name`). **Borrow** reads
`ProtocolSettings { pause_protocol }` from a reference input and requires
`pause_protocol == False`. Repay, Claim, and Cancel are not gated by pause.

## Out of scope

- Native-asset principal or collateral (lovelace only in this version).
- Partial repayments or rate changes after borrow.
- Off-chain Mesh bindings (separate PR).
