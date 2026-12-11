use cardano/assets.{PolicyId}
use cardano/transaction.{Transaction}

/// Preprod demo-only minting policy: always succeeds.
///
/// Anyone can mint or burn `$KOL` and the fixed `KolatraDemoNft*` assets.
/// This is intentional for Get test assets / market seeds so every wallet
/// shares one policy id. **Never deploy or use on mainnet.**
validator test_assets {
  mint(_redeemer: Data, _policy_id: PolicyId, _tx: Transaction) {
    True
  }

  else(_) {
    fail
  }
}
