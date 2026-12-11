# Threat model — Kolatra loan validator

Scope: on-chain `loan` spending validator (Aiken) and how off-chain parties
should interpret UTxOs. Settings NFT pause behaviour is included for Borrow.
This is **not** an audit.

## Assets

| Asset | Why it matters |
|-------|----------------|
| Lender principal (Offer / repaid Active) | Locked ADA that must return to the lender or become collateral claim. |
| Borrower collateral (Active) | Locked ADA reclaimable on Repay; claimable by lender after deadline. |
| Protocol liveness | Pause must block new Borrow without trapping Repay / Claim / Cancel. |

## Trust boundaries

- **On-chain rules** enforce spend conditions only. They do not prove an Active
  UTxO was created by a legitimate Borrow (no thread / auth token — see
  [`loan.md`](loan.md) known limitations).
- **Off-chain wallets / indexers** must treat a loan as authentic only if they
  observed a successful Borrow that spent a prior Offer (preferably with a
  future thread NFT).
- **Settings** (IOG contracts-library) is a reference-input dependency for
  Borrow; script hashes may change on beta releases.

## Attack surface and mitigations

| Threat | Attack idea | Mitigation / test |
|--------|-------------|-------------------|
| Interest underpayment | Repay with principal only or short interest | Interest accrues to Finite **upper** bound; underpay rejected. Unit + `prop_repay_rejects_underpay`. |
| Validity games | Unbounded / very wide validity to backdate `start_time` or zero interest via lower bound | Borrow/Repay require `0 < width ≤ 1h`; Repay uses upper bound. Unit + `prop_*_rejects_overwide_validity`, `prop_repay_accepts_bounded_validity`. |
| Early Claim | Claim collateral before deadline | `is_entirely_after(deadline)`. Unit + `prop_claim_rejects_before_or_at_deadline`. |
| Unauthorized Cancel | Non-lender cancels Offer | Lender signature required. Unit + `prop_cancel_rejects_non_lender`. |
| Double satisfaction | Two script inputs share one payout / continuing output | Exactly one input with this script payment credential (stake ignored). Unit + `prop_repay_rejects_double_script_input`. |
| Malformed spend | Missing datum; Cancel on Active; Repay on Offer | `expect` on datum shape / redeemer. `prop_spend_rejects_missing_datum`, `prop_cancel_rejects_active_datum`, `prop_repay_rejects_offer_datum`. |
| Stake-variant DS | Same script, different stake credentials counted as distinct addresses | Count by payment credential. Unit `fail_repay_double_satisfaction_stake_variants`. |
| Pause bypass on Borrow | Borrow while `pause_protocol` | Settings ref input; Borrow gated. Unit `fail_borrow_when_paused`. |
| Fake Active UTxO | Lock arbitrary Active without Borrow | Known limitation — off-chain must not trust address-scan-only Actives. |

## Residual risks

- No thread token: forged Active/Offer UTxOs can exist; spending rules still apply.
- Lovelace-only principal/collateral.
- No partial repay or mid-loan rate change.
- Settings library unaudited; pause admin key compromise freezes new Borrow only.

## Property tests

See `on-chain/validators/loan.ak` (`aiken/fuzz` section). Run with
`just test-unit` / CI `unit` job.
