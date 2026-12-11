use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{PolicyId}
use cardano/transaction.{Transaction}

/// Preprod demo-only minting policy: requires the faucet payment key.
///
/// Runtime minting uses the equivalent native script `sig(faucetKeyHash)`
/// (see `off-chain/src/test-assets.ts`). This Aiken validator documents the
/// same rule for blueprint/reviewers. **Never deploy or use on mainnet.**
validator test_assets(faucet: VerificationKeyHash) {
  mint(_redeemer: Data, _policy_id: PolicyId, tx: Transaction) {
    list.has(tx.extra_signatories, faucet)
  }

  else(_) {
    fail
  }
}
