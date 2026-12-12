use aiken/collection/list
use aiken/fuzz
use aiken/interval.{Finite, after, between, is_entirely_after}
use aiken/math/rational
use aiken/primitive/bytearray
use cardano/address.{
  Address, Script, VerificationKey, from_script, from_verification_key,
  with_delegation_key,
}
use cardano/assets.{
  AssetName, Assets, PolicyId, ada_policy_id, add, from_lovelace, has_nft,
  lovelace_of, quantity_of, zero,
}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use helpers.{
  mock_output_reference, mock_settings_input, test_settings_policy,
  test_settings_token_name,
}
use protocol_settings
use thread_token.{
  burns_exactly, has_unique_loan_token, has_unique_offer_token, loan_token_name,
  mint_qty, no_thread_tokens_off_script, offer_token_name, only_burns,
  policy_mint_pairs, unique_token_name, with_thread,
}

/// Milliseconds in a 365-day year: interest accrues against this base.
pub const ms_per_year: Int = 31_536_000_000

/// Basis-points denominator (10_000 bps = 100%).
pub const bps_denominator: Int = 10_000

/// Max width of the validity interval (ms) for Borrow and Repay.
/// Keeps `start_time` / accrued interest honest against a freely chosen range.
pub const max_validity_width_ms: Int = 3_600_000

/// Native asset accepted as loan collateral (never ADA).
pub type CollateralAsset {
  policy: PolicyId,
  name: AssetName,
}

/// A lender's open offer, or a live loan after a borrower accepts a fill.
pub type LoanDatum {
  Offer {
    lender: ByteArray,
    /// Lovelace still available to borrow.
    principal_total: Int,
    rate_bps: Int,
    duration_ms: Int,
    collateral: CollateralAsset,
    /// Collateral units per lovelace as an exact ratio `num/den` (no floats).
    price_num: Int,
    price_den: Int,
    /// Minimum fill size in lovelace (except when taking the whole remainder).
    min_fill: Int,
  }
  Active {
    lender: ByteArray,
    borrower: ByteArray,
    principal: Int,
    rate_bps: Int,
    start_time: Int,
    deadline: Int,
    collateral: CollateralAsset,
    /// Exact quantity of `collateral` locked (min-UTxO ADA is not collateral).
    collateral_qty: Int,
  }
}

/// How an Offer or Active UTxO may be spent.
pub type Redeemer {
  Borrow { amount: Int }
  Repay
  Claim
  Cancel
}

/// Mint / burn of Offer and Loan thread NFTs under the loan script policy.
pub type MintRedeemer {
  /// Create an Offer: spend `seed`, mint Offer token into output `out_ix`.
  MintOffer { seed: OutputReference, out_ix: Int }
  /// Borrow path: mint Loan token at `loan_out_ix`; burn Offer token on full fill.
  BorrowMint { loan_out_ix: Int }
  /// Authorize burns unlocked by Cancel / Repay / Claim spends.
  Burn
}

/// Simple interest in lovelace, rounded up:
/// `ceil(principal * rate_bps * elapsed_ms / (10_000 * ms_per_year))`.
pub fn interest(principal: Int, rate_bps: Int, elapsed_ms: Int) -> Int {
  if principal <= 0 || rate_bps <= 0 || elapsed_ms <= 0 {
    0
  } else {
    expect Some(r) = rational.new(
      principal * rate_bps * elapsed_ms,
      bps_denominator * ms_per_year,
    )
    rational.ceil(r)
  }
}

/// Required collateral units for a fill: `ceil(amount * price_num / price_den)`.
pub fn required_collateral(amount: Int, price_num: Int, price_den: Int) -> Int {
  expect price_num > 0
  expect price_den > 0
  expect amount > 0
  expect Some(r) = rational.new(amount * price_num, price_den)
  rational.ceil(r)
}

/// Whether `amount` is an allowed fill against remaining principal / min_fill.
pub fn allowed_fill(amount: Int, principal_total: Int, min_fill: Int) -> Bool {
  and {
    amount > 0,
    amount <= principal_total,
    or {
      amount >= min_fill,
      amount == principal_total,
    },
  }
}

/// True iff the named asset is a native token (not ADA).
pub fn is_native_collateral(asset: CollateralAsset) -> Bool {
  asset.policy != ada_policy_id
}

fn signed_by(tx: Transaction, vkh: ByteArray) -> Bool {
  list.has(tx.extra_signatories, vkh)
}

fn outputs_to(tx: Transaction, payment_vkh: ByteArray) -> List<Output> {
  list.filter(
    tx.outputs,
    fn(output) {
      when output.address.payment_credential is {
        VerificationKey(hash) -> hash == payment_vkh
        _ -> False
      }
    },
  )
}

fn lovelace_to(tx: Transaction, payment_vkh: ByteArray) -> Int {
  list.foldl(
    outputs_to(tx, payment_vkh),
    0,
    fn(output, total) { total + lovelace_of(output.value) },
  )
}

fn asset_to(
  tx: Transaction,
  payment_vkh: ByteArray,
  policy: PolicyId,
  name: AssetName,
) -> Int {
  list.foldl(
    outputs_to(tx, payment_vkh),
    0,
    fn(output, total) { total + quantity_of(output.value, policy, name) },
  )
}

fn pays_to_script(address: Address, script_hash: ByteArray) -> Bool {
  when address.payment_credential is {
    Script(hash) -> hash == script_hash
    _ -> False
  }
}

fn own_script_hash(own_input: Input) -> ByteArray {
  expect Script(hash) = own_input.output.address.payment_credential
  hash
}

/// Continuing outputs locked at this script's payment credential (any stake).
fn continuing_to_script(tx: Transaction, script_hash: ByteArray) -> List<Output> {
  list.filter(
    tx.outputs,
    fn(output) { pays_to_script(output.address, script_hash) },
  )
}

fn script_inputs_for(tx: Transaction, script_hash: ByteArray) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(input) { pays_to_script(input.output.address, script_hash) },
  )
}

/// Anti double-satisfaction: at most one input whose payment credential is
/// this script, regardless of stake credential.
fn sole_script_input(
  tx: Transaction,
  script_hash: ByteArray,
  own_ref: OutputReference,
) -> Bool {
  when script_inputs_for(tx, script_hash) is {
    [only] -> only.output_reference == own_ref
    _ -> False
  }
}

fn inline_loan(output: Output) -> Option<LoanDatum> {
  when output.datum is {
    InlineDatum(raw) -> {
      expect datum: LoanDatum = raw
      Some(datum)
    }
    _ -> None
  }
}

/// Finite `[lower, upper)` validity bounds with `0 < upper - lower <= max_width`.
fn bounded_validity(tx: Transaction, max_width: Int) -> (Int, Int) {
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  expect Finite(upper) = tx.validity_range.upper_bound.bound_type
  expect upper > lower
  expect upper - lower <= max_width
  (lower, upper)
}

fn same_offer_terms(
  before: LoanDatum,
  after: LoanDatum,
  new_principal: Int,
) -> Bool {
  expect  
      Offer {
        lender,
        principal_total: _,
        rate_bps,
        duration_ms,
        collateral,
        price_num,
        price_den,
        min_fill,
      }
    = before
  expect  
      Offer {
        lender: out_lender,
        principal_total: out_principal,
        rate_bps: out_rate,
        duration_ms: out_duration,
        collateral: out_collateral,
        price_num: out_num,
        price_den: out_den,
        min_fill: out_min_fill,
      }
    = after
  and {
    out_lender == lender,
    out_principal == new_principal,
    out_rate == rate_bps,
    out_duration == duration_ms,
    out_collateral == collateral,
    out_num == price_num,
    out_den == price_den,
    out_min_fill == min_fill,
  }
}

fn check_active_fill(
  offer: LoanDatum,
  active: LoanDatum,
  amount: Int,
  start_time: Int,
  required_qty: Int,
) -> Bool {
  expect Offer { lender, rate_bps, duration_ms, collateral, .. } = offer
  expect  
      Active {
        lender: out_lender,
        borrower,
        principal: out_principal,
        rate_bps: out_rate,
        start_time: out_start,
        deadline,
        collateral: out_collateral,
        collateral_qty,
      }
    = active
  and {
    out_lender == lender,
    out_principal == amount,
    out_rate == rate_bps,
    out_start == start_time,
    deadline == start_time + duration_ms,
    out_collateral == collateral,
    collateral_qty == required_qty,
    borrower != #"",
  }
}

fn check_borrow(
  offer: LoanDatum,
  own_input: Input,
  script_hash: ByteArray,
  amount: Int,
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Bool {
  expect  
      Offer {
        lender,
        principal_total,
        rate_bps: _,
        duration_ms: _,
        collateral,
        price_num,
        price_den,
        min_fill,
      }
    = offer
  let policy = script_hash
  let settings = protocol_settings.read(
    tx,
    settings_policy,
    settings_token_name,
  )
  let required_qty = required_collateral(amount, price_num, price_den)
  let remaining = principal_total - amount
  let (lower, _upper) = bounded_validity(tx, max_validity_width_ms)
  let continuing = continuing_to_script(tx, script_hash)
  let input_lovelace = lovelace_of(own_input.output.value)

  // Split continuing outputs into Active loan + optional reduced Offer.
  let (active_out, offer_out) = when continuing is {
    [only] -> {
      expect Some(active_datum) = inline_loan(only)
      expect Active { .. } = active_datum
      (only, None)
    }
    [a, b] -> {
      expect Some(da) = inline_loan(a)
      expect Some(db) = inline_loan(b)
      when (da, db) is {
        (Active { .. }, Offer { .. }) -> (a, Some(b))
        (Offer { .. }, Active { .. }) -> (b, Some(a))
        _ -> fail
      }
    }
    _ -> fail
  }

  expect Some(active_datum) = inline_loan(active_out)
  expect Active { borrower, collateral_qty, collateral: active_asset, .. } = active_datum

  // Offer input must carry its Offer thread NFT (Bool, not expect — forged
  // UTxOs without a token must reject cleanly for property tests).
  if !has_unique_offer_token(own_input.output.value, policy) {
    False
  } else {
    let offer_name = unique_token_name(own_input.output.value, policy)
    let expected_loan = loan_token_name(own_input.output_reference)

    and {
      !settings.pause_protocol,
      is_native_collateral(collateral),
      allowed_fill(amount, principal_total, min_fill),
      required_qty > 0,
      collateral_qty == required_qty,
      quantity_of(active_out.value, active_asset.policy, active_asset.name) == required_qty,
      input_lovelace >= principal_total,
      active_out.address == own_input.output.address,
      check_active_fill(offer, active_datum, amount, lower, required_qty),
      lovelace_to(tx, borrower) >= amount,
      signed_by(tx, borrower),
      // Active must hold the newly minted Loan thread NFT.
      has_nft(active_out.value, policy, expected_loan),
      mint_qty(tx.mint, policy, expected_loan) == 1,
      no_thread_tokens_off_script(tx, policy, script_hash),
      when offer_out is {
        None -> and {
            remaining == 0,
            // Full consume: burn the Offer thread NFT.
            mint_qty(tx.mint, policy, offer_name) == -1,
            when policy_mint_pairs(tx.mint, policy) is {
              [Pair(_, _), Pair(_, _)] -> True
              _ -> False
            },
            // Return leftover Offer lovelace (e.g. min-UTxO companion) to lender.
            lovelace_to(tx, lender) >= input_lovelace - principal_total,
          }
        Some(cont) -> {
          expect Some(cont_datum) = inline_loan(cont)
          and {
            remaining > 0,
            cont.address == own_input.output.address,
            same_offer_terms(offer, cont_datum, remaining),
            lovelace_of(cont.value) >= remaining,
            // Partial fill: Offer token continues; only Loan is minted.
            has_nft(cont.value, policy, offer_name),
            mint_qty(tx.mint, policy, offer_name) == 0,
            when policy_mint_pairs(tx.mint, policy) is {
              [Pair(n, 1)] -> n == expected_loan
              _ -> False
            },
          }
        }
      },
    }
  }
}

fn check_repay(
  active: LoanDatum,
  own_input: Input,
  script_hash: ByteArray,
  tx: Transaction,
) -> Bool {
  expect  
      Active {
        lender,
        borrower,
        principal,
        rate_bps,
        start_time,
        deadline: _,
        collateral,
        collateral_qty,
      }
    = active
  let policy = script_hash
  if !has_unique_loan_token(own_input.output.value, policy) {
    False
  } else {
    let loan_name = unique_token_name(own_input.output.value, policy)
    // Accrue to the Finite upper bound so the borrower cannot zero interest by
    // setting invalid_before == start_time while the tx lands much later.
    let (_lower, upper) = bounded_validity(tx, max_validity_width_ms)
    let owed = principal + interest(principal, rate_bps, upper - start_time)
    and {
      upper >= start_time,
      continuing_to_script(tx, script_hash) == [],
      lovelace_to(tx, lender) >= owed,
      asset_to(tx, borrower, collateral.policy, collateral.name) >= collateral_qty,
      signed_by(tx, borrower),
      burns_exactly(tx.mint, policy, loan_name),
      no_thread_tokens_off_script(tx, policy, script_hash),
    }
  }
}

fn check_claim(
  active: LoanDatum,
  own_input: Input,
  script_hash: ByteArray,
  tx: Transaction,
) -> Bool {
  expect Active { lender, collateral, collateral_qty, deadline, .. } = active
  let policy = script_hash
  if !has_unique_loan_token(own_input.output.value, policy) {
    False
  } else {
    let loan_name = unique_token_name(own_input.output.value, policy)
    and {
      is_entirely_after(tx.validity_range, deadline),
      continuing_to_script(tx, script_hash) == [],
      asset_to(tx, lender, collateral.policy, collateral.name) >= collateral_qty,
      signed_by(tx, lender),
      burns_exactly(tx.mint, policy, loan_name),
      no_thread_tokens_off_script(tx, policy, script_hash),
    }
  }
}

fn check_cancel(
  offer: LoanDatum,
  own_input: Input,
  script_hash: ByteArray,
  tx: Transaction,
) -> Bool {
  expect Offer { lender, principal_total, .. } = offer
  let policy = script_hash
  if !has_unique_offer_token(own_input.output.value, policy) {
    False
  } else {
    let offer_name = unique_token_name(own_input.output.value, policy)
    and {
      continuing_to_script(tx, script_hash) == [],
      lovelace_to(tx, lender) >= principal_total,
      signed_by(tx, lender),
      burns_exactly(tx.mint, policy, offer_name),
      no_thread_tokens_off_script(tx, policy, script_hash),
    }
  }
}

fn well_formed_offer(datum: LoanDatum) -> Bool {
  expect  
      Offer {
        lender,
        principal_total,
        rate_bps,
        duration_ms,
        collateral,
        price_num,
        price_den,
        min_fill,
      }
    = datum
  and {
    bytearray.length(lender) == 28,
    principal_total > 0,
    rate_bps >= 0,
    duration_ms > 0,
    is_native_collateral(collateral),
    price_num > 0,
    price_den > 0,
    min_fill > 0,
    min_fill <= principal_total,
  }
}

fn check_mint_offer(
  seed: OutputReference,
  out_ix: Int,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  when find_input(tx.inputs, seed) is {
    None -> False
    Some(_) ->
      when list.at(tx.outputs, out_ix) is {
        None -> False
        Some(offer_out) -> {
          let name = offer_token_name(seed)
          when inline_loan(offer_out) is {
            Some(Offer { lender, principal_total, .. } as raw) -> and {
                well_formed_offer(raw),
                pays_to_script(offer_out.address, own_policy),
                has_nft(offer_out.value, own_policy, name),
                lovelace_of(offer_out.value) >= principal_total,
                signed_by(tx, lender),
                when policy_mint_pairs(tx.mint, own_policy) is {
                  [Pair(n, 1)] -> n == name
                  _ -> False
                },
                no_thread_tokens_off_script(tx, own_policy, own_policy),
              }
            _ -> False
          }
        }
      }
  }
}

fn check_borrow_mint(
  loan_out_ix: Int,
  own_policy: PolicyId,
  tx: Transaction,
) -> Bool {
  // Exactly one script payment-credential input: the Offer being filled.
  when script_inputs_for(tx, own_policy) is {
    [offer_in] ->
      when inline_loan(offer_in.output) is {
        Some(Offer { .. }) ->
          if !has_unique_offer_token(offer_in.output.value, own_policy) {
            False
          } else {
            let offer_name = unique_token_name(
              offer_in.output.value,
              own_policy,
            )
            when list.at(tx.outputs, loan_out_ix) is {
              Some(active_out) ->
                when inline_loan(active_out) is {
                  Some(Active { .. }) -> {
                    let loan_name = loan_token_name(offer_in.output_reference)
                    and {
                      pays_to_script(active_out.address, own_policy),
                      has_nft(active_out.value, own_policy, loan_name),
                      mint_qty(tx.mint, own_policy, loan_name) == 1,
                      no_thread_tokens_off_script(tx, own_policy, own_policy),
                      when policy_mint_pairs(tx.mint, own_policy) is {
                        [Pair(n, 1)] -> n == loan_name
                        [Pair(a, qa), Pair(b, qb)] -> or {
                            and {
                              a == loan_name,
                              qa == 1,
                              b == offer_name,
                              qb == -1,
                            },
                            and {
                              b == loan_name,
                              qb == 1,
                              a == offer_name,
                              qa == -1,
                            },
                          }
                        _ -> False
                      },
                    }
                  }
                  _ -> False
                }
              None -> False
            }
          }
        _ -> False
      }
    _ -> False
  }
}

fn check_mint_burn(own_policy: PolicyId, tx: Transaction) -> Bool {
  only_burns(tx.mint, own_policy)
}

/// Loan v3: spending + minting validator for fixed-rate loans with native-asset
/// collateral and Offer/Loan thread NFTs. Parameterised by the Settings NFT that
/// gates `Borrow` while paused. Policy id of thread tokens equals this script's
/// hash. Exactly one input whose payment credential is this script is allowed
/// per spend (double-satisfaction guard; stake credential ignored).
validator loan(settings_policy: PolicyId, settings_token_name: AssetName) {
  spend(
    datum: Option<Data>,
    redeemer: Redeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(raw) = datum
    expect loan_datum: LoanDatum = raw
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    let script_hash = own_script_hash(own_input)
    and {
      sole_script_input(tx, script_hash, own_ref),
      when redeemer is {
        Borrow { amount } ->
          check_borrow(
            loan_datum,
            own_input,
            script_hash,
            amount,
            tx,
            settings_policy,
            settings_token_name,
          )
        Repay -> check_repay(loan_datum, own_input, script_hash, tx)
        Claim -> check_claim(loan_datum, own_input, script_hash, tx)
        Cancel -> check_cancel(loan_datum, own_input, script_hash, tx)
      },
    }
  }

  mint(redeemer: MintRedeemer, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      MintOffer { seed, out_ix } ->
        check_mint_offer(seed, out_ix, policy_id, tx)
      BorrowMint { loan_out_ix } ->
        check_borrow_mint(loan_out_ix, policy_id, tx)
      Burn -> check_mint_burn(policy_id, tx)
    }
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------

const lender_vkh = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const borrower_vkh = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const script_hash = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const test_collateral_policy =
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const test_collateral_name = #"4b4f4c"

const other_policy = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

/// Seed ref used when minting the sample Offer thread NFT in unit tests.
const test_offer_seed =
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 7,
  }

fn test_offer_name() -> AssetName {
  offer_token_name(test_offer_seed)
}

fn test_loan_name(offer_ref: OutputReference) -> AssetName {
  loan_token_name(offer_ref)
}

fn script_address() -> Address {
  from_script(script_hash)
}

fn script_address_staked(stake_vkh: ByteArray) -> Address {
  from_script(script_hash) |> with_delegation_key(stake_vkh)
}

fn vk_address(vkh: ByteArray) -> Address {
  from_verification_key(vkh)
}

fn kol_asset() -> CollateralAsset {
  CollateralAsset { policy: test_collateral_policy, name: test_collateral_name }
}

fn offer_datum(
  principal_total: Int,
  rate_bps: Int,
  duration_ms: Int,
  price_num: Int,
  price_den: Int,
  min_fill: Int,
) -> LoanDatum {
  Offer {
    lender: lender_vkh,
    principal_total,
    rate_bps,
    duration_ms,
    collateral: kol_asset(),
    price_num,
    price_den,
    min_fill,
  }
}

fn active_datum(
  principal: Int,
  rate_bps: Int,
  start_time: Int,
  duration_ms: Int,
  collateral_qty: Int,
) -> LoanDatum {
  Active {
    lender: lender_vkh,
    borrower: borrower_vkh,
    principal,
    rate_bps,
    start_time,
    deadline: start_time + duration_ms,
    collateral: kol_asset(),
    collateral_qty,
  }
}

fn with_tokens(lovelace: Int, policy: PolicyId, name: AssetName, qty: Int) {
  from_lovelace(lovelace) |> add(policy, name, qty)
}

fn offer_value(lovelace: Int) -> Assets {
  with_thread(lovelace, script_hash, test_offer_name())
}

fn active_value(
  lovelace: Int,
  collateral_qty: Int,
  offer_ref: OutputReference,
) -> Assets {
  with_tokens(
    lovelace,
    test_collateral_policy,
    test_collateral_name,
    collateral_qty,
  )
    |> add(script_hash, test_loan_name(offer_ref), 1)
}

fn burn_offer_mint() -> Assets {
  zero |> add(script_hash, test_offer_name(), -1)
}

fn burn_loan_mint(offer_ref: OutputReference) -> Assets {
  zero |> add(script_hash, test_loan_name(offer_ref), -1)
}

fn borrow_full_mint(offer_ref: OutputReference) -> Assets {
  zero
    |> add(script_hash, test_offer_name(), -1)
    |> add(script_hash, test_loan_name(offer_ref), 1)
}

fn borrow_partial_mint(offer_ref: OutputReference) -> Assets {
  zero |> add(script_hash, test_loan_name(offer_ref), 1)
}

fn loan_input_at(
  address: Address,
  ref: OutputReference,
  datum: LoanDatum,
  value,
) -> Input {
  Input {
    output_reference: ref,
    output: Output {
      address,
      value,
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn loan_input(ref: OutputReference, datum: LoanDatum, value) -> Input {
  loan_input_at(script_address(), ref, datum, value)
}

fn pay(vkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: vk_address(vkh),
    value: from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn pay_tokens(
  vkh: ByteArray,
  lovelace: Int,
  policy: PolicyId,
  name: AssetName,
  qty: Int,
) -> Output {
  Output {
    address: vk_address(vkh),
    value: with_tokens(lovelace, policy, name, qty),
    datum: NoDatum,
    reference_script: None,
  }
}

fn lock(datum: LoanDatum, value) -> Output {
  Output {
    address: script_address(),
    value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn lock_at(address: Address, datum: LoanDatum, value) -> Output {
  Output { address, value, datum: InlineDatum(datum), reference_script: None }
}

fn run_spend_at(
  own_index: Int,
  datum: LoanDatum,
  redeemer: Redeemer,
  tx: Transaction,
) -> Bool {
  let own_ref = mock_output_reference(own_index)
  let raw: Data = datum
  loan.spend(
    test_settings_policy,
    test_settings_token_name,
    Some(raw),
    redeemer,
    own_ref,
    tx,
  )
}

fn run_spend(datum: LoanDatum, redeemer: Redeemer, tx: Transaction) -> Bool {
  run_spend_at(0, datum, redeemer, tx)
}

fn run_mint(redeemer: MintRedeemer, tx: Transaction) -> Bool {
  loan.mint(
    test_settings_policy,
    test_settings_token_name,
    redeemer,
    script_hash,
    tx,
  )
}

// ----- interest / collateral math ---------------------------------------------

test interest_zero_when_no_time_passes() {
  interest(1_000_000, 1_000, 0) == 0
}

test interest_ceils_partial_year() {
  // principal=10_000_000, rate=1000 bps, elapsed=ms_per_year/2
  // = ceil(10_000_000 * 0.05) = 500_000
  interest(10_000_000, 1_000, ms_per_year / 2) == 500_000
}

test interest_ceils_tiny_fraction_up() {
  interest(1, 1, 1) == 1
}

test required_collateral_exact_ratio() {
  // 5 ADA * 2/1 = 10 units
  required_collateral(5_000_000, 2, 1_000_000) == 10
}

test required_collateral_ceils() {
  // ceil(1_000_001 * 1 / 1_000_000) = 2
  required_collateral(1_000_001, 1, 1_000_000) == 2
}

test allowed_fill_respects_min_fill() {
  and {
    allowed_fill(5_000_000, 10_000_000, 5_000_000),
    !allowed_fill(4_999_999, 10_000_000, 5_000_000),
    allowed_fill(3_000_000, 3_000_000, 5_000_000),
    !allowed_fill(2_000_000, 3_000_000, 5_000_000),
  }
}

test is_native_collateral_rejects_ada() {
  and {
    is_native_collateral(kol_asset()),
    !is_native_collateral(CollateralAsset { policy: ada_policy_id, name: #"" }),
  }
}

fn interest_inputs() -> Fuzzer<(Int, Int, Int)> {
  fuzz.map3(
    fuzz.int_between(0, 100_000_000),
    fuzz.int_between(0, 50_000),
    fuzz.int_between(0, ms_per_year),
    fn(principal, rate_bps, elapsed) { (principal, rate_bps, elapsed) },
  )
}

fn signed_interest_inputs() -> Fuzzer<(Int, Int, Int)> {
  fuzz.map3(
    fuzz.int_between(-1000, 1000),
    fuzz.int_between(-1000, 1000),
    fuzz.int_between(-1000, 1000),
    fn(principal, rate_bps, elapsed) { (principal, rate_bps, elapsed) },
  )
}

fn monotone_inputs() -> Fuzzer<(Int, Int, Int, Int)> {
  fuzz.map4(
    fuzz.int_between(1, 50_000_000),
    fuzz.int_between(1, 20_000),
    fuzz.int_between(0, ms_per_year),
    fuzz.int_between(0, ms_per_year),
    fn(principal, rate_bps, t1, t2) { (principal, rate_bps, t1, t2) },
  )
}

test prop_interest_non_negative(
  (principal, rate_bps, elapsed) via interest_inputs(),
) {
  interest(principal, rate_bps, elapsed) >= 0
}

test prop_interest_zero_without_positive_inputs(
  (principal, rate_bps, elapsed) via signed_interest_inputs(),
) {
  if principal <= 0 || rate_bps <= 0 || elapsed <= 0 {
    interest(principal, rate_bps, elapsed) == 0
  } else {
    True
  }
}

test prop_interest_monotone_in_elapsed(
  (principal, rate_bps, t1, t2) via monotone_inputs(),
) {
  let lo = if t1 <= t2 {
    t1
  } else {
    t2
  }
  let hi = if t1 <= t2 {
    t2
  } else {
    t1
  }
  interest(principal, rate_bps, lo) <= interest(principal, rate_bps, hi)
}

fn required_collateral_inputs() -> Fuzzer<(Int, Int, Int)> {
  fuzz.map3(
    fuzz.int_between(1, 20_000_000),
    fuzz.int_between(1, 1_000),
    fuzz.int_between(1, 1_000_000),
    fn(amount, num, den) { (amount, num, den) },
  )
}

test prop_required_collateral_positive(
  (amount, num, den) via required_collateral_inputs(),
) {
  required_collateral(amount, num, den) >= 1
}

test prop_required_collateral_ceils(
  (amount, num, den) via required_collateral_inputs(),
) {
  let got = required_collateral(amount, num, den)
  and {
    got * den >= amount * num,
    ( got - 1 ) * den < amount * num,
  }
}

// ----- Borrow helpers ---------------------------------------------------------

fn borrow_full_tx(
  offer: LoanDatum,
  active: LoanDatum,
  amount: Int,
  collateral_qty: Int,
  lower: Int,
  upper: Int,
  paused: Bool,
) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount))],
    outputs: [
      lock(active, active_value(2_000_000, collateral_qty, own_ref)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
    reference_inputs: [mock_settings_input(paused)],
  }
}

fn borrow_partial_tx(
  offer: LoanDatum,
  active: LoanDatum,
  continuing_offer: LoanDatum,
  amount: Int,
  remaining: Int,
  collateral_qty: Int,
  lower: Int,
  upper: Int,
  paused: Bool,
) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount + remaining))],
    outputs: [
      lock(active, active_value(2_000_000, collateral_qty, own_ref)),
      lock(continuing_offer, offer_value(remaining)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_partial_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
    reference_inputs: [mock_settings_input(paused)],
  }
}

// price: 2 units per ADA ⇒ num=2, den=1_000_000
fn sample_offer(principal_total: Int, min_fill: Int) -> LoanDatum {
  offer_datum(principal_total, 1_000, 86_400_000, 2, 1_000_000, min_fill)
}

test success_borrow_full_fill() {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount },
    borrow_full_tx(
      offer,
      active,
      amount,
      qty,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test success_borrow_partial_fill_continues_offer() {
  let principal_total = 20_000_000
  let amount = 5_000_000
  let remaining = 15_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  expect Offer { .. } = offer
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    5_000_000,
  )
  run_spend(
    offer,
    Borrow { amount },
    borrow_partial_tx(
      offer,
      active,
      continuing,
      amount,
      remaining,
      qty,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test success_borrow_remainder_below_min_fill() {
  let principal_total = 3_000_000
  let amount = 3_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount },
    borrow_full_tx(
      offer,
      active,
      amount,
      qty,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test fail_borrow_when_paused() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount },
    borrow_full_tx(
      offer,
      active,
      amount,
      qty,
      now,
      now + max_validity_width_ms,
      True,
    ),
  )
}

test fail_borrow_without_borrower_signature() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let tx = borrow_full_tx(
    offer,
    active,
    amount,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_below_min_fill() fail {
  let amount = 4_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(10_000_000, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount },
    borrow_partial_tx(
      offer,
      active,
      offer_datum(6_000_000, 1_000, 86_400_000, 2, 1_000_000, 5_000_000),
      amount,
      6_000_000,
      qty,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test fail_borrow_with_short_collateral() fail {
  let amount = 5_000_000
  let needed = required_collateral(amount, 2, 1_000_000)
  let short = needed - 1
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, short)
  run_spend(
    offer,
    Borrow { amount },
    borrow_full_tx(
      offer,
      active,
      amount,
      short,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test fail_borrow_with_wrong_asset() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, from_lovelace(amount))],
    outputs: [
      lock(
        active,
        with_tokens(2_000_000, other_policy, test_collateral_name, qty),
      ),
      pay(borrower_vkh, amount),
    ],
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_lovelace_only_collateral() fail {
  let amount = 5_000_000
  // Offer wrongly names ADA as collateral asset.
  let offer = Offer {
    lender: lender_vkh,
    principal_total: amount,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: CollateralAsset { policy: ada_policy_id, name: #"" },
    price_num: 2,
    price_den: 1,
    min_fill: amount,
  }
  let now = 1_700_000_000_000
  let qty = 10_000_000
  let active = Active {
    lender: lender_vkh,
    borrower: borrower_vkh,
    principal: amount,
    rate_bps: 1_000,
    start_time: now,
    deadline: now + 86_400_000,
    collateral: CollateralAsset { policy: ada_policy_id, name: #"" },
    collateral_qty: qty,
  }
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, from_lovelace(amount))],
    outputs: [lock(active, from_lovelace(qty)), pay(borrower_vkh, amount)],
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_with_unbounded_validity() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, from_lovelace(amount))],
    outputs: [
      lock(
        active,
        with_tokens(
          2_000_000,
          test_collateral_policy,
          test_collateral_name,
          qty,
        ),
      ),
      pay(borrower_vkh, amount),
    ],
    extra_signatories: [borrower_vkh],
    validity_range: after(now),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_with_too_wide_validity() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount },
    borrow_full_tx(
      offer,
      active,
      amount,
      qty,
      now,
      now + max_validity_width_ms + 1,
      False,
    ),
  )
}

test fail_borrow_double_satisfaction_two_offers() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(own_ref, offer, offer_value(amount)),
      loan_input(mock_output_reference(1), offer, offer_value(amount)),
    ],
    outputs: [
      lock(active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend_at(0, offer, Borrow { amount }, tx)
}

test fail_borrow_continuing_changes_stake() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let stake = #"11111111111111111111111111111111111111111111111111111111"
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input_at(
        script_address_staked(stake),
        own_ref,
        offer,
        offer_value(amount),
      ),
    ],
    outputs: [
      // Same script payment credential, different (no) stake → rejected.
      lock(active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test success_borrow_preserves_stake_on_continuing() {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let stake = #"11111111111111111111111111111111111111111111111111111111"
  let addr = script_address_staked(stake)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input_at(addr, own_ref, offer, offer_value(amount))],
    outputs: [
      lock_at(addr, active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

// ----- Repay ------------------------------------------------------------------

fn repay_tx(
  active: LoanDatum,
  collateral_qty: Int,
  owed: Int,
  lower: Int,
  upper: Int,
) -> Transaction {
  // Active was created from offer ref 0 at output index 0 in borrow helpers.
  let offer_ref = mock_output_reference(0)
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [
      loan_input(
        own_ref,
        active,
        active_value(2_000_000, collateral_qty, offer_ref),
      ),
    ],
    outputs: [
      pay(lender_vkh, owed),
      pay_tokens(
        borrower_vkh,
        2_000_000,
        test_collateral_policy,
        test_collateral_name,
        collateral_qty,
      ),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
}

test success_repay_with_accrued_interest() {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, duration, qty)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, qty, owed, lower, upper))
}

test fail_repay_underpaying_lender() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, qty, owed - 1, lower, upper))
}

test fail_repay_without_returning_collateral() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed = principal + interest(principal, rate, upper - start)
  let offer_ref = mock_output_reference(0)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(own_ref, active, active_value(2_000_000, qty, offer_ref)),
    ],
    outputs: [
      pay(lender_vkh, owed),
      // Borrower gets ADA only — missing collateral tokens.
      pay(borrower_vkh, 2_000_000),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend(active, Repay, tx)
}

test fail_repay_without_borrower_signature() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let lower = start + 1
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, 1_000, start, 86_400_000, qty)
  let owed = principal + interest(principal, 1_000, upper - start)
  let tx = repay_tx(active, qty, owed, lower, upper)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(active, Repay, tx)
}

test fail_repay_zeroing_interest_via_lower_bound() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start
  let upper = start + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed_if_lower_only = principal + interest(principal, rate, lower - start)
  expect owed_if_lower_only == principal
  run_spend(
    active,
    Repay,
    repay_tx(active, qty, owed_if_lower_only, lower, upper),
  )
}

test success_repay_pays_interest_to_upper_bound() {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start
  let upper = start + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed = principal + interest(principal, rate, upper - start)
  expect owed > principal
  run_spend(active, Repay, repay_tx(active, qty, owed, lower, upper))
}

test fail_repay_double_satisfaction_two_actives() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed_one = principal + interest(principal, rate, upper - start)
  let offer_ref = mock_output_reference(0)
  let valued = active_value(2_000_000, qty, offer_ref)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(mock_output_reference(0), active, valued),
      loan_input(mock_output_reference(1), active, valued),
    ],
    outputs: [
      pay(lender_vkh, owed_one),
      pay_tokens(
        borrower_vkh,
        4_000_000,
        test_collateral_policy,
        test_collateral_name,
        qty * 2,
      ),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend_at(0, active, Repay, tx)
}

test fail_repay_double_satisfaction_stake_variants() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed_one = principal + interest(principal, rate, upper - start)
  let stake_a = #"11111111111111111111111111111111111111111111111111111111"
  let stake_b = #"22222222222222222222222222222222222222222222222222222222"
  let offer_ref = mock_output_reference(0)
  let valued = active_value(2_000_000, qty, offer_ref)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input_at(
        script_address_staked(stake_a),
        mock_output_reference(0),
        active,
        valued,
      ),
      loan_input_at(
        script_address_staked(stake_b),
        mock_output_reference(1),
        active,
        valued,
      ),
    ],
    outputs: [
      pay(lender_vkh, owed_one),
      pay_tokens(
        borrower_vkh,
        4_000_000,
        test_collateral_policy,
        test_collateral_name,
        qty * 2,
      ),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend_at(0, active, Repay, tx)
}

// ----- Claim ------------------------------------------------------------------

fn claim_tx(
  active: LoanDatum,
  collateral_qty: Int,
  after_deadline: Int,
) -> Transaction {
  let offer_ref = mock_output_reference(0)
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [
      loan_input(
        own_ref,
        active,
        active_value(2_000_000, collateral_qty, offer_ref),
      ),
    ],
    outputs: [
      pay_tokens(
        lender_vkh,
        2_000_000,
        test_collateral_policy,
        test_collateral_name,
        collateral_qty,
      ),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [lender_vkh],
    validity_range: after(after_deadline),
  }
}

test success_claim_after_deadline() {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration, qty)
  run_spend(active, Claim, claim_tx(active, qty, start + duration + 1))
}

test fail_claim_before_deadline() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration, qty)
  run_spend(active, Claim, claim_tx(active, qty, start + duration))
}

test fail_claim_without_lender_signature() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration, qty)
  let tx = claim_tx(active, qty, start + duration + 1)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(active, Claim, tx)
}

test fail_claim_without_collateral_asset() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration, qty)
  let offer_ref = mock_output_reference(0)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(own_ref, active, active_value(2_000_000, qty, offer_ref)),
    ],
    outputs: [pay(lender_vkh, 2_000_000)],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [lender_vkh],
    validity_range: after(start + duration + 1),
  }
  run_spend(active, Claim, tx)
}

// ----- Cancel -----------------------------------------------------------------

fn cancel_tx(offer: LoanDatum, principal: Int) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(principal))],
    outputs: [pay(lender_vkh, principal)],
    mint: burn_offer_mint(),
    extra_signatories: [lender_vkh],
  }
}

test success_cancel_offer() {
  let offer = sample_offer(5_000_000, 5_000_000)
  run_spend(offer, Cancel, cancel_tx(offer, 5_000_000))
}

test fail_cancel_without_lender_signature() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let tx = cancel_tx(offer, 5_000_000)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(offer, Cancel, tx)
}

test fail_cancel_underpaying_lender() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(5_000_000))],
    outputs: [pay(lender_vkh, 4_999_999)],
    mint: burn_offer_mint(),
    extra_signatories: [lender_vkh],
  }
  run_spend(offer, Cancel, tx)
}

test fail_cancel_by_non_lender() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let tx = cancel_tx(offer, 5_000_000)
    |> fn(t) { Transaction { ..t, extra_signatories: [borrower_vkh] } }
  run_spend(offer, Cancel, tx)
}

// ----- Property-based security tests (aiken/fuzz) -----------------------------

fn repay_underpay_inputs() -> Fuzzer<(Int, Int, Int, Int)> {
  fuzz.map4(
    fuzz.int_between(1_000_000, 20_000_000),
    fuzz.int_between(1, 5_000),
    fuzz.int_between(1, max_validity_width_ms),
    fuzz.int_between(1, 5_000_000),
    fn(principal, rate_bps, width, shortfall) {
      (principal, rate_bps, width, shortfall)
    },
  )
}

test prop_repay_rejects_underpay(
  (principal, rate_bps, width, shortfall) via repay_underpay_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 1_000
  let upper = lower + width
  let qty = 20
  let active = active_datum(principal, rate_bps, start, 86_400_000, qty)
  let owed = principal + interest(principal, rate_bps, upper - start)
  let paid = if owed > shortfall {
    owed - shortfall
  } else {
    0
  }
  !run_spend(active, Repay, repay_tx(active, qty, paid, lower, upper))
}

fn claim_before_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000, 86_400_000),
    fuzz.int_between(0, 86_400_000),
    fn(duration_ms, offset) {
      let clamped = if offset <= duration_ms {
        offset
      } else {
        duration_ms
      }
      (duration_ms, clamped)
    },
  )
}

test prop_claim_rejects_before_or_at_deadline(
  (duration_ms, offset) via claim_before_inputs(),
) {
  let start = 1_700_000_000_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration_ms, qty)
  !run_spend(active, Claim, claim_tx(active, qty, start + offset))
}

fn cancel_non_lender_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 20_000_000),
    fuzz.int_between(0, 10_000),
    fn(principal, rate_bps) { (principal, rate_bps) },
  )
}

test prop_cancel_rejects_non_lender(
  (principal, rate_bps) via cancel_non_lender_inputs(),
) {
  let offer = offer_datum(
    principal,
    rate_bps,
    86_400_000,
    2,
    1_000_000,
    principal,
  )
  let tx = cancel_tx(offer, principal)
    |> fn(t) { Transaction { ..t, extra_signatories: [borrower_vkh] } }
  !run_spend(offer, Cancel, tx)
}

fn double_satisfaction_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 15_000_000),
    fuzz.int_between(1, 2_000),
    fn(principal, rate_bps) { (principal, rate_bps) },
  )
}

test prop_repay_rejects_double_script_input(
  (principal, rate_bps) via double_satisfaction_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, rate_bps, start, 86_400_000, qty)
  let owed_one = principal + interest(principal, rate_bps, upper - start)
  let offer_ref = mock_output_reference(0)
  let valued = active_value(2_000_000, qty, offer_ref)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(mock_output_reference(0), active, valued),
      loan_input(mock_output_reference(1), active, valued),
    ],
    outputs: [
      pay(lender_vkh, owed_one),
      pay_tokens(
        borrower_vkh,
        4_000_000,
        test_collateral_policy,
        test_collateral_name,
        qty * 2,
      ),
    ],
    mint: burn_loan_mint(offer_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  !run_spend_at(0, active, Repay, tx)
}

fn validity_width_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 10_000_000),
    fuzz.int_between(max_validity_width_ms + 1, max_validity_width_ms * 2),
    fn(principal, width) { (principal, width) },
  )
}

test prop_borrow_rejects_overwide_validity(
  (principal, width) via validity_width_inputs(),
) fail {
  let qty = required_collateral(principal, 2, 1_000_000)
  let offer = sample_offer(principal, principal)
  let now = 1_700_000_000_000
  let active = active_datum(principal, 1_000, now, 86_400_000, qty)
  run_spend(
    offer,
    Borrow { amount: principal },
    borrow_full_tx(offer, active, principal, qty, now, now + width, False),
  )
}

test prop_repay_rejects_overwide_validity(
  (principal, width) via validity_width_inputs(),
) fail {
  let start = 1_700_000_000_000
  let lower = start + 1
  let upper = lower + width
  let qty = 20
  let active = active_datum(principal, 1_000, start, 86_400_000, qty)
  let owed = principal + interest(principal, 1_000, upper - start)
  run_spend(active, Repay, repay_tx(active, qty, owed, lower, upper))
}

fn allowed_width_inputs() -> Fuzzer<Int> {
  fuzz.int_between(1, max_validity_width_ms)
}

test prop_repay_accepts_bounded_validity(width via allowed_width_inputs()) {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + width
  let qty = 20
  let active = active_datum(principal, rate, start, 86_400_000, qty)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, qty, owed, lower, upper))
}

fn malformed_redeemer_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 10_000_000),
    fuzz.int_between(0, 5_000),
    fn(principal, rate_bps) { (principal, rate_bps) },
  )
}

test prop_cancel_rejects_active_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let start = 1_700_000_000_000
  let active = active_datum(principal, rate_bps, start, 86_400_000, 10)
  run_spend(active, Cancel, cancel_tx(active, principal))
}

test prop_repay_rejects_offer_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let offer = offer_datum(
    principal,
    rate_bps,
    86_400_000,
    2,
    1_000_000,
    principal,
  )
  let lower = 1_700_000_000_000
  let upper = lower + max_validity_width_ms
  run_spend(offer, Repay, repay_tx(offer, 10, principal, lower, upper))
}

test prop_spend_rejects_missing_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let offer = offer_datum(
    principal,
    rate_bps,
    86_400_000,
    2,
    1_000_000,
    principal,
  )
  let own_ref = mock_output_reference(0)
  let tx = cancel_tx(offer, principal)
  loan.spend(
    test_settings_policy,
    test_settings_token_name,
    None,
    Cancel,
    own_ref,
    tx,
  )
}

test prop_repay_interest_matches_upper_bound(
  (principal, rate_bps, width, _) via repay_underpay_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 500
  let upper = lower + width
  let elapsed = upper - start
  let expected = interest(principal, rate_bps, elapsed)
  let floor_num = principal * rate_bps * elapsed
  let denom = bps_denominator * ms_per_year
  and {
    expected >= 0,
    if floor_num == 0 {
      expected == 0
    } else {
      expected * denom >= floor_num && ( expected - 1 ) * denom < floor_num
    },
  }
}

fn min_fill_inputs() -> Fuzzer<(Int, Int, Int)> {
  fuzz.map3(
    fuzz.int_between(6_000_000, 30_000_000),
    fuzz.int_between(5_000_000, 5_000_000),
    fuzz.int_between(1, 4_999_999),
    fn(principal_total, min_fill, amount) {
      (principal_total, min_fill, amount)
    },
  )
}

test prop_borrow_rejects_below_min_fill(
  (principal_total, min_fill, amount) via min_fill_inputs(),
) {
  expect amount < min_fill
  expect amount < principal_total
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, min_fill)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let remaining = principal_total - amount
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    min_fill,
  )
  !run_spend(
    offer,
    Borrow { amount },
    borrow_partial_tx(
      offer,
      active,
      continuing,
      amount,
      remaining,
      qty,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

// ----- Thread NFT authenticity ------------------------------------------------

fn mint_offer_tx(offer: LoanDatum, principal: Int, _out_ix: Int) -> Transaction {
  let seed_in = Input {
    output_reference: test_offer_seed,
    output: Output {
      address: vk_address(lender_vkh),
      value: from_lovelace(principal + 2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
  Transaction {
    ..placeholder,
    inputs: [seed_in],
    outputs: [lock(offer, offer_value(principal))],
    mint: zero |> add(script_hash, test_offer_name(), 1),
    extra_signatories: [lender_vkh],
  }
}

test success_mint_offer() {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, principal, 0),
  )
}

test fail_mint_offer_without_lender_signature() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let tx = mint_offer_tx(offer, principal, 0)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_mint_offer_double_mint() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let tx = mint_offer_tx(offer, principal, 0)
    |> fn(t) {
        Transaction {
          ..t,
          mint: zero |> add(script_hash, test_offer_name(), 2),
        }
      }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_spend_forged_offer_without_token() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, from_lovelace(5_000_000))],
    outputs: [pay(lender_vkh, 5_000_000)],
    mint: burn_offer_mint(),
    extra_signatories: [lender_vkh],
  }
  run_spend(offer, Cancel, tx)
}

test fail_spend_forged_active_without_token() fail {
  let start = 1_700_000_000_000
  let principal = 5_000_000
  let qty = 10
  let active = active_datum(principal, 1_000, start, 86_400_000, qty)
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let owed = principal + interest(principal, 1_000, upper - start)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(
        own_ref,
        active,
        with_tokens(
          2_000_000,
          test_collateral_policy,
          test_collateral_name,
          qty,
        ),
      ),
    ],
    outputs: [
      pay(lender_vkh, owed),
      pay_tokens(
        borrower_vkh,
        2_000_000,
        test_collateral_policy,
        test_collateral_name,
        qty,
      ),
    ],
    mint: burn_loan_mint(mock_output_reference(0)),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend(active, Repay, tx)
}

test fail_cancel_missing_burn() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let tx = cancel_tx(offer, 5_000_000)
    |> fn(t) { Transaction { ..t, mint: zero } }
  run_spend(offer, Cancel, tx)
}

test fail_repay_missing_burn() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let qty = 20
  let active = active_datum(principal, 1_000, start, 86_400_000, qty)
  let owed = principal + interest(principal, 1_000, upper - start)
  let tx = repay_tx(active, qty, owed, lower, upper)
    |> fn(t) { Transaction { ..t, mint: zero } }
  run_spend(active, Repay, tx)
}

test fail_borrow_theft_offer_token_to_wallet() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount))],
    outputs: [
      lock(active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
      // Steal the Offer thread NFT to a wallet (should be burned on full fill).
      Output {
        address: vk_address(borrower_vkh),
        value: with_thread(2_000_000, script_hash, test_offer_name()),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    mint: borrow_partial_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test success_borrow_mint_full_fill() {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let tx = borrow_full_tx(
    offer,
    active,
    amount,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
  run_mint(BorrowMint { loan_out_ix: 0 }, tx)
}

test success_burn_on_cancel() {
  let offer = sample_offer(5_000_000, 5_000_000)
  run_mint(Burn, cancel_tx(offer, 5_000_000))
}

test fail_burn_redeemer_with_mint() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  run_mint(Burn, mint_offer_tx(offer, principal, 0))
}

fn forged_offer_inputs() -> Fuzzer<Int> {
  fuzz.int_between(1_000_000, 20_000_000)
}

test prop_cancel_rejects_forged_offer_without_token(
  principal via forged_offer_inputs(),
) {
  let offer = sample_offer(principal, principal)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, from_lovelace(principal))],
    outputs: [pay(lender_vkh, principal)],
    mint: burn_offer_mint(),
    extra_signatories: [lender_vkh],
  }
  !run_spend(offer, Cancel, tx)
}

fn forged_active_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.tuple(fuzz.int_between(1_000_000, 20_000_000), fuzz.int_between(1, 100))
}

test prop_repay_rejects_forged_active_without_token(
  (principal, qty) via forged_active_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let active = active_datum(principal, 1_000, start, 86_400_000, qty)
  let owed = principal + interest(principal, 1_000, upper - start)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(
        own_ref,
        active,
        with_tokens(
          2_000_000,
          test_collateral_policy,
          test_collateral_name,
          qty,
        ),
      ),
    ],
    outputs: [
      pay(lender_vkh, owed),
      pay_tokens(
        borrower_vkh,
        2_000_000,
        test_collateral_policy,
        test_collateral_name,
        qty,
      ),
    ],
    mint: burn_loan_mint(mock_output_reference(0)),
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  !run_spend(active, Repay, tx)
}

// ----- Review follow-ups: MintOffer / BorrowMint / leftover / well_formed -----

test success_borrow_full_fill_returns_leftover_to_lender() {
  let amount = 5_000_000
  let leftover = 2_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount + leftover))],
    outputs: [
      lock(active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
      pay(lender_vkh, leftover),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_full_fill_keeps_leftover() fail {
  let amount = 5_000_000
  let leftover = 2_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount + leftover))],
    outputs: [
      lock(active, active_value(2_000_000, qty, own_ref)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_full_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_mint_offer_seed_not_spent() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let tx = mint_offer_tx(offer, principal, 0)
    |> fn(t) { Transaction { ..t, inputs: [] } }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_mint_offer_to_wallet() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let name = test_offer_name()
  let seed_in = Input {
    output_reference: test_offer_seed,
    output: Output {
      address: vk_address(lender_vkh),
      value: from_lovelace(principal + 2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [seed_in],
    outputs: [
      Output {
        address: vk_address(lender_vkh),
        value: with_thread(principal, script_hash, name),
        datum: InlineDatum(offer),
        reference_script: None,
      },
    ],
    mint: zero |> add(script_hash, name, 1),
    extra_signatories: [lender_vkh],
  }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_mint_offer_active_datum() fail {
  let principal = 5_000_000
  let now = 1_700_000_000_000
  let active = active_datum(principal, 1_000, now, 86_400_000, 10)
  let name = test_offer_name()
  let seed_in = Input {
    output_reference: test_offer_seed,
    output: Output {
      address: vk_address(lender_vkh),
      value: from_lovelace(principal + 2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [seed_in],
    outputs: [lock(active, with_thread(principal, script_hash, name))],
    mint: zero |> add(script_hash, name, 1),
    extra_signatories: [lender_vkh],
  }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_mint_offer_zero_principal() fail {
  let offer = Offer {
    lender: lender_vkh,
    principal_total: 0,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: kol_asset(),
    price_num: 2,
    price_den: 1_000_000,
    min_fill: 1,
  }
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, 1_000_000, 0),
  )
}

test fail_mint_offer_ada_collateral() fail {
  let offer = Offer {
    lender: lender_vkh,
    principal_total: 5_000_000,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: CollateralAsset { policy: ada_policy_id, name: #"" },
    price_num: 2,
    price_den: 1,
    min_fill: 5_000_000,
  }
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, 5_000_000, 0),
  )
}

test fail_mint_offer_zero_price() fail {
  let offer = Offer {
    lender: lender_vkh,
    principal_total: 5_000_000,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: kol_asset(),
    price_num: 0,
    price_den: 1_000_000,
    min_fill: 5_000_000,
  }
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, 5_000_000, 0),
  )
}

test fail_mint_offer_min_fill_above_principal() fail {
  let offer = Offer {
    lender: lender_vkh,
    principal_total: 5_000_000,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: kol_asset(),
    price_num: 2,
    price_den: 1_000_000,
    min_fill: 6_000_000,
  }
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, 5_000_000, 0),
  )
}

test fail_mint_offer_short_lender() fail {
  let offer = Offer {
    lender: #"aa",
    principal_total: 5_000_000,
    rate_bps: 1_000,
    duration_ms: 86_400_000,
    collateral: kol_asset(),
    price_num: 2,
    price_den: 1_000_000,
    min_fill: 5_000_000,
  }
  run_mint(
    MintOffer { seed: test_offer_seed, out_ix: 0 },
    mint_offer_tx(offer, 5_000_000, 0),
  )
}

test fail_mint_offer_wrong_token_name() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let wrong = #"4f00000000000000000000000000000000000000000000000000000000"
  let tx = mint_offer_tx(offer, principal, 0)
    |> fn(t) {
        Transaction {
          ..t,
          mint: zero |> add(script_hash, wrong, 1),
          outputs: [lock(offer, with_thread(principal, script_hash, wrong))],
        }
      }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_mint_offer_extra_name_minted() fail {
  let principal = 5_000_000
  let offer = sample_offer(principal, principal)
  let extra = #"4fcccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
  let tx = mint_offer_tx(offer, principal, 0)
    |> fn(t) { Transaction { ..t, mint: t.mint |> add(script_hash, extra, 1) } }
  run_mint(MintOffer { seed: test_offer_seed, out_ix: 0 }, tx)
}

test fail_partial_burns_offer_token() fail {
  let principal_total = 20_000_000
  let amount = 5_000_000
  let remaining = 15_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    5_000_000,
  )
  let own_ref = mock_output_reference(0)
  let tx = borrow_partial_tx(
    offer,
    active,
    continuing,
    amount,
    remaining,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
    |> fn(t) { Transaction { ..t, mint: borrow_full_mint(own_ref) } }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_partial_offer_token_into_active() fail {
  let principal_total = 20_000_000
  let amount = 5_000_000
  let remaining = 15_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    5_000_000,
  )
  let own_ref = mock_output_reference(0)
  let loan_name = test_loan_name(own_ref)
  let bad_active = with_tokens(
    2_000_000,
    test_collateral_policy,
    test_collateral_name,
    qty,
  )
    |> add(script_hash, loan_name, 1)
    |> add(script_hash, test_offer_name(), 1)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount + remaining))],
    outputs: [
      lock(active, bad_active),
      lock(continuing, from_lovelace(remaining)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_partial_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_partial_continuing_without_offer_token() fail {
  let principal_total = 20_000_000
  let amount = 5_000_000
  let remaining = 15_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    5_000_000,
  )
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, offer_value(amount + remaining))],
    outputs: [
      lock(active, active_value(2_000_000, qty, own_ref)),
      lock(continuing, from_lovelace(remaining)),
      pay(borrower_vkh, amount),
    ],
    mint: borrow_partial_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_partial_extra_token_minted() fail {
  let principal_total = 20_000_000
  let amount = 5_000_000
  let remaining = 15_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(principal_total, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let continuing = offer_datum(
    remaining,
    1_000,
    86_400_000,
    2,
    1_000_000,
    5_000_000,
  )
  let extra = #"4cffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
  let tx = borrow_partial_tx(
    offer,
    active,
    continuing,
    amount,
    remaining,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
    |> fn(t) { Transaction { ..t, mint: t.mint |> add(script_hash, extra, 1) } }
  run_spend(offer, Borrow { amount }, tx)
}

test fail_borrow_mint_no_script_input() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let tx = borrow_full_tx(
    offer,
    active,
    amount,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
    |> fn(t) { Transaction { ..t, inputs: [] } }
  run_mint(BorrowMint { loan_out_ix: 0 }, tx)
}

test fail_borrow_mint_active_input() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, active, active_value(2_000_000, qty, own_ref))],
    outputs: [lock(active, active_value(2_000_000, qty, own_ref))],
    mint: borrow_partial_mint(own_ref),
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_mint(BorrowMint { loan_out_ix: 0 }, tx)
}

test fail_borrow_mint_wrong_loan_out_ix() fail {
  let amount = 5_000_000
  let qty = required_collateral(amount, 2, 1_000_000)
  let offer = sample_offer(amount, 5_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(amount, 1_000, now, 86_400_000, qty)
  let tx = borrow_full_tx(
    offer,
    active,
    amount,
    qty,
    now,
    now + max_validity_width_ms,
    False,
  )
  run_mint(BorrowMint { loan_out_ix: 1 }, tx)
}

test fail_claim_missing_burn() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let qty = 10
  let active = active_datum(5_000_000, 1_000, start, duration, qty)
  let tx = claim_tx(active, qty, start + duration + 1)
    |> fn(t) { Transaction { ..t, mint: zero } }
  run_spend(active, Claim, tx)
}

test fail_burn_qty_two() fail {
  let offer = sample_offer(5_000_000, 5_000_000)
  let tx = cancel_tx(offer, 5_000_000)
    |> fn(t) {
        Transaction {
          ..t,
          mint: zero |> add(script_hash, test_offer_name(), -2),
        }
      }
  run_spend(offer, Cancel, tx)
}
