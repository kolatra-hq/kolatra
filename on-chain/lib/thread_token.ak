//// Thread NFTs that authenticate Offer / Active UTxOs under the loan policy.
//// Policy id == parameterized loan script hash (mint + spend share one script).

use aiken/builtin
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{blake2b_224}
use aiken/primitive/bytearray
use cardano/address.{Script}
use cardano/assets.{
  AssetName, Assets, PolicyId, add, from_lovelace, quantity_of, tokens,
}
use cardano/transaction.{OutputReference, Transaction}

/// ASCII 'O' — Offer thread token name prefix.
pub const offer_prefix: ByteArray = #"4f"

/// ASCII 'L' — Loan (Active) thread token name prefix.
pub const loan_prefix: ByteArray = #"4c"

/// Offer token name from the one-shot seed input spent at MintOffer.
pub fn offer_token_name(seed: OutputReference) -> AssetName {
  bytearray.concat(offer_prefix, blake2b_224(builtin.serialise_data(seed)))
}

/// Loan token name from the spent Offer ref alone (each Offer UTxO is spent at
/// most once, so the name is unique without embedding the Active output index).
pub fn loan_token_name(offer_ref: OutputReference) -> AssetName {
  bytearray.concat(loan_prefix, blake2b_224(builtin.serialise_data(offer_ref)))
}

pub fn is_offer_token(name: AssetName) -> Bool {
  bytearray.take(name, 1) == offer_prefix
}

pub fn is_loan_token(name: AssetName) -> Bool {
  bytearray.take(name, 1) == loan_prefix
}

/// Exactly one qty-1 token under `policy`; returns its name.
pub fn unique_token_name(value: Assets, policy: PolicyId) -> AssetName {
  expect [Pair(name, 1)] = value
    |> tokens(policy)
    |> dict.to_pairs()
  name
}

pub fn has_unique_offer_token(value: Assets, policy: PolicyId) -> Bool {
  when
    value
      |> tokens(policy)
      |> dict.to_pairs()
  is {
    [Pair(name, 1)] -> is_offer_token(name)
    _ -> False
  }
}

pub fn has_unique_loan_token(value: Assets, policy: PolicyId) -> Bool {
  when
    value
      |> tokens(policy)
      |> dict.to_pairs()
  is {
    [Pair(name, 1)] -> is_loan_token(name)
    _ -> False
  }
}

/// No thread tokens may leave the script address (except via burn in `mint`).
pub fn no_thread_tokens_off_script(
  tx: Transaction,
  policy: PolicyId,
  script_hash: ByteArray,
) -> Bool {
  list.all(
    tx.outputs,
    fn(output) {
      when output.address.payment_credential is {
        Script(hash) ->
          if hash == script_hash {
            True
          } else {
            output.value
              |> tokens(policy)
              |> dict.is_empty
          }
        _ ->
          output.value
            |> tokens(policy)
            |> dict.is_empty
      }
    },
  )
}

/// Mint map under `policy` as (name, qty) pairs.
pub fn policy_mint_pairs(
  mint: Assets,
  policy: PolicyId,
) -> List<Pair<AssetName, Int>> {
  mint
    |> tokens(policy)
    |> dict.to_pairs()
}

pub fn mint_qty(mint: Assets, policy: PolicyId, name: AssetName) -> Int {
  quantity_of(mint, policy, name)
}

/// True when every mint entry under `policy` is a burn (qty < 0). Relies on
/// spend paths (Cancel / Repay / Claim) pinning the mint map to the exact
/// thread token being unlocked — this helper alone does not name-check.
pub fn only_burns(mint: Assets, policy: PolicyId) -> Bool {
  let pairs = policy_mint_pairs(mint, policy)
  and {
    list.length(pairs) > 0,
    list.all(pairs, fn(pair) { pair.2nd < 0 }),
  }
}

pub fn burns_exactly(mint: Assets, policy: PolicyId, name: AssetName) -> Bool {
  when policy_mint_pairs(mint, policy) is {
    [Pair(n, qty)] -> n == name && qty == -1
    _ -> False
  }
}

/// Lovelace plus exactly one thread NFT.
pub fn with_thread(lovelace: Int, policy: PolicyId, name: AssetName) -> Assets {
  from_lovelace(lovelace) |> add(policy, name, 1)
}
