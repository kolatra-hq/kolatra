# Threat model — Kolatra loan validator

Scope: on-chain `loan` spending + minting validator (Aiken, **v3**) and how
off-chain parties should interpret UTxOs. Settings NFT pause behaviour is
included for Borrow. An external review flagged the v2 missing-state-token /
forged-UTxO authenticity gap; v3 Offer/Loan thread NFTs address that finding.

## Assets

| Asset | Why it matters |
|-------|----------------|
| Lender principal (Offer / repaid Active) | Locked ADA that must return to the lender or become collateral claim. |
| Borrower collateral (Active) | Locked native asset reclaimable on Repay; claimable by lender after deadline. |
| Offer / Loan thread NFTs | Prove on-chain authenticity of protocol UTxOs under the loan policy. |
| Protocol liveness | Pause must block new Borrow without trapping Repay / Claim / Cancel. |

## Trust boundaries

- **On-chain rules** enforce spend conditions and thread-NFT mint/burn. An
  Offer/Active UTxO without the matching Offer/Loan NFT under the loan policy
  cannot be spent successfully; indexers may treat token presence as authenticity.
- **Off-chain wallets / indexers** should filter loan UTxOs by the known policy
  id (= loan script hash) rather than address-scan alone.
- **Settings** (IOG contracts-library) is a reference-input dependency for
  Borrow; script hashes may change on beta releases.

## Attack surface and mitigations

| Threat | Attack idea | Mitigation / test |
|--------|-------------|-------------------|
| Forged Offer / Active | Lock arbitrary datum at script without mint | Spend requires Offer/Loan thread NFT; mint only via `MintOffer` / `BorrowMint`. Unit + `prop_*_rejects_forged_*_without_token`. |
| Thread NFT theft | Move Offer/Loan token to a wallet | `no_thread_tokens_off_script`; full fill burns Offer NFT. Unit `fail_borrow_theft_offer_token_to_wallet`. |
| Double mint | Mint two Offer tokens from one seed / wrong qty | `MintOffer` requires exactly qty 1 with name from seed. Unit `fail_mint_offer_double_mint`. |
| Missing burn | Cancel/Repay/Claim without burning thread NFT | Spend requires `burns_exactly`. Unit `fail_*_missing_burn`. |
| Interest underpayment | Repay with principal only or short interest | Interest accrues to Finite **upper** bound; underpay rejected. Unit + `prop_repay_rejects_underpay`. |
| Validity games | Unbounded / very wide validity to backdate `start_time` or zero interest via lower bound | Borrow/Repay require `0 < width ≤ 1h`; Repay uses upper bound. Unit + `prop_*_rejects_overwide_validity`, `prop_repay_accepts_bounded_validity`. |
| Early Claim | Claim collateral before deadline | `is_entirely_after(deadline)`. Unit + `prop_claim_rejects_before_or_at_deadline`. |
| Unauthorized Cancel | Non-lender cancels Offer | Lender signature required. Unit + `prop_cancel_rejects_non_lender`. |
| Double satisfaction | Two script inputs share one payout / continuing output | Exactly one input with this script payment credential (stake ignored). Unit + `prop_repay_rejects_double_script_input`. |
| Malformed spend | Missing datum; Cancel on Active; Repay on Offer | `expect` on datum shape / redeemer. `prop_spend_rejects_missing_datum`, `prop_cancel_rejects_active_datum`, `prop_repay_rejects_offer_datum`. |
| Stake-variant DS | Same script, different stake credentials counted as distinct addresses | Count by payment credential. Unit `fail_repay_double_satisfaction_stake_variants`. |
| Pause bypass on Borrow | Borrow while `pause_protocol` | Settings ref input; Borrow gated. Unit `fail_borrow_when_paused`. |

## Residual risks

- Lovelace-only principal; single native-asset collateral.
- No partial repay or mid-loan rate change.
- Settings library has no independent security review; pause admin key compromise freezes new Borrow only.

## Property tests

See `on-chain/validators/loan.ak` (`aiken/fuzz` section). Run with
`just test` / CI `unit` job.
