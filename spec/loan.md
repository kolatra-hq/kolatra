# Loan protocol

Fixed-rate collateralised lending for Kolatra (**v3**). A lender locks an
**Offer**; borrowers take **partial fills** into independent **Active** loans;
each Active may **Repay** (borrower) or **Claim** (lender after deadline); the
lender may **Cancel** an unlent Offer remainder. Settings `pause_protocol`
gates **Borrow** only.

Principal is always ADA (lovelace). **Collateral is never ADA** — it is one
native asset (`policy_id` + `asset_name`) chosen by the lender. Min-UTxO ADA
(~1.46 ₳) that travels with the token is not collateral: it returns with the
asset on Repay / to the lender on Claim.

## Thread NFTs (authenticity)

An external review flagged that v2 allowed forged Offer/Active datums at the
script address (spend rules alone do not prove provenance). **v3** mints
**Offer** and **Loan** thread NFTs under the loan script's own minting policy
(policy id = parameterized loan script hash; Plutus V3 mint handler on the
same validator).

| Token | When minted | Name | Lifecycle |
|-------|-------------|------|-----------|
| Offer | `MintOffer` at Offer create | `'O' \|\| blake2b_224(serialise(seed))` from the consumed seed input ref | Carried through partial fills; burned on Cancel and on full Offer consume |
| Loan | `BorrowMint` on each Borrow into Active | `'L' \|\| blake2b_224(serialise(offer_ref))` (Offer UTxO spent once ⇒ unique) | Burned on Repay and Claim. `loan_out_ix` in the mint redeemer locates the Active output only. |

Spend paths require the matching thread token on the spent UTxO and the
expected mint/burn. Thread tokens never leave the script address except via
burn. Off-chain indexers may treat a UTxO as authentic iff it holds the
expected Offer/Loan NFT under the known policy — no dApp tx-history filter
required.

Mint redeemers: `MintOffer { seed, out_ix }`, `BorrowMint { loan_out_ix }`,
`Burn` (Cancel / Repay / Claim burns only).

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
| `Borrow { amount }` | `Offer` | Protocol not paused; borrower signs; **exactly one** script payment-credential input; Offer thread NFT present; `amount` ≥ `min_fill` (or whole remainder); locks exact required collateral qty; Active continuing output holds newly minted Loan NFT; optional continuing Offer carries Offer NFT with reduced `principal_total` (or Offer NFT burned on full consume); borrower receives ≥ amount; Finite validity upper bound with width ≤ 1 h. |
| `Repay` | `Active` | Borrower signs; Loan NFT present and burned; exactly one script payment-credential input; no continuing at that payment credential; lender receives ≥ principal + interest accrued to the Finite **upper** bound; borrower receives ≥ collateral qty (+ companion ADA); validity width ≤ 1 h. |
| `Claim` | `Active` | Validity range entirely after `deadline`; lender signs; Loan NFT present and burned; exactly one script payment-credential input; no continuing; lender receives ≥ collateral qty (+ companion ADA). |
| `Cancel` | `Offer` | Lender signs; Offer NFT present and burned; exactly one script payment-credential input; lender receives ≥ `principal_total`; no continuing at that payment credential. |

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

- ADA principal only; collateral is a single native asset (no multi-asset
  baskets).
- **NFT / qty-1 collateral:** a single non-fungible (or otherwise qty-1) asset
  cannot be split across partial fills. Off-chain sets
  `min_fill == principal_total` so Borrow must take the whole Offer.
- Partial repayments or rate changes after borrow are not supported.
- **Same-block eUTxO contention:** two borrowers racing the same Offer UTxO in
  one block — the second tx fails; the dApp refreshes and retries against the
  continuing Offer. Same-block atomic multi-fill is future work.

## Legacy v2 / v1 (retired)

v2 lacked thread NFTs; forged Offer/Active UTxOs at the script address were
indistinguishable without tx-history filtering. The preprod v2 loan script is
**retired** after the v3 cutover (address/hash kept in `deployments/preprod.json`
`legacyLoanV2` / README retired section). v1 (ADA collateral, full-fill only) remains
retired as `legacyLoan`. The dApp reads **v3 only**.

## Threat model

See [`threat-model.md`](threat-model.md) for attack surface, mitigations, and
property-test coverage.
