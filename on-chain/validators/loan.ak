use aiken/collection/list
use aiken/fuzz
use aiken/interval.{Finite, after, between, is_entirely_after}
use aiken/math/rational
use cardano/address.{
  Address, Script, VerificationKey, from_script, from_verification_key,
  with_delegation_key,
}
use cardano/assets.{AssetName, PolicyId, from_lovelace, lovelace_of}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use helpers.{
  mock_output_reference, mock_settings_input, test_settings_policy,
  test_settings_token_name,
}
use protocol_settings

/// Milliseconds in a 365-day year: interest accrues against this base.
pub const ms_per_year: Int = 31_536_000_000

/// Basis-points denominator (10_000 bps = 100%).
pub const bps_denominator: Int = 10_000

/// Max width of the validity interval (ms) for Borrow and Repay.
/// Keeps `start_time` / accrued interest honest against a freely chosen range.
pub const max_validity_width_ms: Int = 3_600_000

/// A lender's open offer, or a live loan after a borrower accepts it.
pub type LoanDatum {
  Offer {
    lender: ByteArray,
    principal: Int,
    rate_bps: Int,
    duration_ms: Int,
    min_collateral: Int,
  }
  Active {
    lender: ByteArray,
    borrower: ByteArray,
    principal: Int,
    rate_bps: Int,
    start_time: Int,
    deadline: Int,
    collateral: Int,
  }
}

/// How an Offer or Active UTxO may be spent.
pub type Redeemer {
  Borrow
  Repay
  Claim
  Cancel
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
/// this script, regardless of stake credential. Full-address equality would
/// miss stake-variant UTxOs of the same script.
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

fn check_borrow(
  offer: LoanDatum,
  own_input: Input,
  script_hash: ByteArray,
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Bool {
  expect Offer { lender, principal, rate_bps, duration_ms, min_collateral } = offer
  let settings = protocol_settings.read(
    tx,
    settings_policy,
    settings_token_name,
  )
  // Match continuing outputs by payment credential (any stake), then require
  // the full address equals the spent Offer so staking delegation is preserved.
  expect [continuing] = continuing_to_script(tx, script_hash)
  expect  
      Some(Active {
        lender: out_lender,
        borrower,
        principal: out_principal,
        rate_bps: out_rate,
        start_time,
        deadline,
        collateral,
      })
    = inline_loan(continuing)
  let (lower, _upper) = bounded_validity(tx, max_validity_width_ms)
  and {
    !settings.pause_protocol,
    continuing.address == own_input.output.address,
    lovelace_of(own_input.output.value) >= principal,
    out_lender == lender,
    out_principal == principal,
    out_rate == rate_bps,
    start_time == lower,
    deadline == start_time + duration_ms,
    collateral >= min_collateral,
    lovelace_of(continuing.value) >= collateral,
    lovelace_to(tx, borrower) >= principal,
    signed_by(tx, borrower),
  }
}

fn check_repay(
  active: LoanDatum,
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
      }
    = active
  // Accrue to the Finite upper bound so the borrower cannot zero interest by
  // setting invalid_before == start_time while the tx lands much later.
  let (_lower, upper) = bounded_validity(tx, max_validity_width_ms)
  let owed = principal + interest(principal, rate_bps, upper - start_time)
  and {
    upper >= start_time,
    continuing_to_script(tx, script_hash) == [],
    lovelace_to(tx, lender) >= owed,
    lovelace_to(tx, borrower) >= collateral,
    signed_by(tx, borrower),
  }
}

fn check_claim(
  active: LoanDatum,
  script_hash: ByteArray,
  tx: Transaction,
) -> Bool {
  expect Active { lender, collateral, deadline, .. } = active
  and {
    is_entirely_after(tx.validity_range, deadline),
    continuing_to_script(tx, script_hash) == [],
    lovelace_to(tx, lender) >= collateral,
    signed_by(tx, lender),
  }
}

fn check_cancel(
  offer: LoanDatum,
  script_hash: ByteArray,
  tx: Transaction,
) -> Bool {
  expect Offer { lender, principal, .. } = offer
  and {
    continuing_to_script(tx, script_hash) == [],
    lovelace_to(tx, lender) >= principal,
    signed_by(tx, lender),
  }
}

/// Spending validator for Kolatra fixed-rate collateralised loans.
/// Parameterised by the Settings NFT that gates `Borrow` while paused.
/// Exactly one input whose payment credential is this script is allowed per
/// transaction (double-satisfaction guard; stake credential ignored).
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
        Borrow ->
          check_borrow(
            loan_datum,
            own_input,
            script_hash,
            tx,
            settings_policy,
            settings_token_name,
          )
        Repay -> check_repay(loan_datum, script_hash, tx)
        Claim -> check_claim(loan_datum, script_hash, tx)
        Cancel -> check_cancel(loan_datum, script_hash, tx)
      },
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

fn script_address() -> Address {
  from_script(script_hash)
}

fn script_address_staked(stake_vkh: ByteArray) -> Address {
  from_script(script_hash) |> with_delegation_key(stake_vkh)
}

fn vk_address(vkh: ByteArray) -> Address {
  from_verification_key(vkh)
}

fn offer_datum(
  principal: Int,
  rate_bps: Int,
  duration_ms: Int,
  min_collateral: Int,
) -> LoanDatum {
  Offer { lender: lender_vkh, principal, rate_bps, duration_ms, min_collateral }
}

fn active_datum(
  principal: Int,
  rate_bps: Int,
  start_time: Int,
  duration_ms: Int,
  collateral: Int,
) -> LoanDatum {
  Active {
    lender: lender_vkh,
    borrower: borrower_vkh,
    principal,
    rate_bps,
    start_time,
    deadline: start_time + duration_ms,
    collateral,
  }
}

fn loan_input_at(
  address: Address,
  ref: OutputReference,
  datum: LoanDatum,
  lovelace: Int,
) -> Input {
  Input {
    output_reference: ref,
    output: Output {
      address,
      value: from_lovelace(lovelace),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn loan_input(ref: OutputReference, datum: LoanDatum, lovelace: Int) -> Input {
  loan_input_at(script_address(), ref, datum, lovelace)
}

fn pay(vkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: vk_address(vkh),
    value: from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn lock(datum: LoanDatum, lovelace: Int) -> Output {
  Output {
    address: script_address(),
    value: from_lovelace(lovelace),
    datum: InlineDatum(datum),
    reference_script: None,
  }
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

// ----- interest ---------------------------------------------------------------

test interest_zero_when_no_time_passes() {
  interest(1_000_000, 1_000, 0) == 0
}

test interest_ceils_partial_year() {
  // 10 ADA at 10% for half a year → ceil(1_000_000) = 1_000_000 lovelace? 
  // principal=10_000_000, rate=1000 bps, elapsed=ms_per_year/2
  // = ceil(10_000_000 * 1000 * (ms/2) / (10000 * ms)) = ceil(10_000_000 * 0.05) = 500_000
  interest(10_000_000, 1_000, ms_per_year / 2) == 500_000
}

test interest_ceils_tiny_fraction_up() {
  // 1 lovelace * 1 bps * 1 ms / (10000 * year) is tiny → ceil to 1
  interest(1, 1, 1) == 1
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

// ----- Borrow -----------------------------------------------------------------

fn borrow_tx(
  offer: LoanDatum,
  active: LoanDatum,
  collateral: Int,
  principal: Int,
  lower: Int,
  upper: Int,
  paused: Bool,
) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, principal)],
    outputs: [lock(active, collateral), pay(borrower_vkh, principal)],
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
    reference_inputs: [mock_settings_input(paused)],
  }
}

test success_borrow_when_live() {
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  run_spend(
    offer,
    Borrow,
    borrow_tx(
      offer,
      active,
      8_000_000,
      5_000_000,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test fail_borrow_when_paused() fail {
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  run_spend(
    offer,
    Borrow,
    borrow_tx(
      offer,
      active,
      8_000_000,
      5_000_000,
      now,
      now + max_validity_width_ms,
      True,
    ),
  )
}

test fail_borrow_without_borrower_signature() fail {
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  let tx = borrow_tx(
    offer,
    active,
    8_000_000,
    5_000_000,
    now,
    now + max_validity_width_ms,
    False,
  )
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(offer, Borrow, tx)
}

test fail_borrow_with_short_collateral() fail {
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 7_000_000)
  run_spend(
    offer,
    Borrow,
    borrow_tx(
      offer,
      active,
      7_000_000,
      5_000_000,
      now,
      now + max_validity_width_ms,
      False,
    ),
  )
}

test fail_borrow_with_unbounded_validity() fail {
  // Without a Finite upper bound the borrower could backdate start_time via
  // invalid_before while the tx lands much later.
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, 5_000_000)],
    outputs: [lock(active, 8_000_000), pay(borrower_vkh, 5_000_000)],
    extra_signatories: [borrower_vkh],
    validity_range: after(now),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow, tx)
}

test fail_borrow_with_too_wide_validity() fail {
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  run_spend(
    offer,
    Borrow,
    borrow_tx(
      offer,
      active,
      8_000_000,
      5_000_000,
      now,
      now + max_validity_width_ms + 1,
      False,
    ),
  )
}

test fail_borrow_double_satisfaction_two_offers() fail {
  // Two identical Offers + one continuing Active + one principal payout would
  // previously satisfy both spends via aggregate lovelace_to / continuing_at.
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(mock_output_reference(0), offer, 5_000_000),
      loan_input(mock_output_reference(1), offer, 5_000_000),
    ],
    outputs: [lock(active, 8_000_000), pay(borrower_vkh, 5_000_000)],
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend_at(0, offer, Borrow, tx)
}

// ----- Repay ------------------------------------------------------------------

fn repay_tx(
  active: LoanDatum,
  collateral: Int,
  owed: Int,
  lower: Int,
  upper: Int,
) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, active, collateral)],
    outputs: [pay(lender_vkh, owed), pay(borrower_vkh, collateral)],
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
  let active = active_datum(principal, rate, start, duration, 15_000_000)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, 15_000_000, owed, lower, upper))
}

test fail_repay_underpaying_lender() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let active = active_datum(principal, rate, start, 86_400_000, 15_000_000)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, 15_000_000, owed - 1, lower, upper))
}

test fail_repay_without_borrower_signature() fail {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let lower = start + 1
  let upper = lower + max_validity_width_ms
  let active = active_datum(principal, 1_000, start, 86_400_000, 15_000_000)
  let owed = principal + interest(principal, 1_000, upper - start)
  let tx = repay_tx(active, 15_000_000, owed, lower, upper)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(active, Repay, tx)
}

test fail_repay_zeroing_interest_via_lower_bound() fail {
  // Borrower sets invalid_before = start_time but a late upper bound: interest
  // must still accrue to the upper bound, so paying only principal fails.
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start
  let upper = start + max_validity_width_ms
  let active = active_datum(principal, rate, start, 86_400_000, 15_000_000)
  let owed_if_lower_only = principal + interest(principal, rate, lower - start)
  expect owed_if_lower_only == principal
  run_spend(
    active,
    Repay,
    repay_tx(active, 15_000_000, owed_if_lower_only, lower, upper),
  )
}

test success_repay_pays_interest_to_upper_bound() {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start
  let upper = start + max_validity_width_ms
  let active = active_datum(principal, rate, start, 86_400_000, 15_000_000)
  let owed = principal + interest(principal, rate, upper - start)
  expect owed > principal
  run_spend(active, Repay, repay_tx(active, 15_000_000, owed, lower, upper))
}

test fail_repay_double_satisfaction_two_actives() fail {
  // Two Active loans to the same lender + one combined payout would previously
  // satisfy both Repay spends via aggregate lovelace_to.
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let active = active_datum(principal, rate, start, 86_400_000, 15_000_000)
  let owed_one = principal + interest(principal, rate, upper - start)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(mock_output_reference(0), active, 15_000_000),
      loan_input(mock_output_reference(1), active, 15_000_000),
    ],
    outputs: [pay(lender_vkh, owed_one), pay(borrower_vkh, 30_000_000)],
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend_at(0, active, Repay, tx)
}

test fail_repay_double_satisfaction_stake_variants() fail {
  // Same script payment credential, different stake credentials → different
  // full addresses. Full-address sole-input would miss the second; payment
  // credential counting must reject this.
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let active = active_datum(principal, rate, start, 86_400_000, 15_000_000)
  let owed_one = principal + interest(principal, rate, upper - start)
  let stake_a = #"11111111111111111111111111111111111111111111111111111111"
  let stake_b = #"22222222222222222222222222222222222222222222222222222222"
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input_at(
        script_address_staked(stake_a),
        mock_output_reference(0),
        active,
        15_000_000,
      ),
      loan_input_at(
        script_address_staked(stake_b),
        mock_output_reference(1),
        active,
        15_000_000,
      ),
    ],
    outputs: [pay(lender_vkh, owed_one), pay(borrower_vkh, 30_000_000)],
    extra_signatories: [borrower_vkh],
    validity_range: between(lower, upper),
  }
  run_spend_at(0, active, Repay, tx)
}

test fail_borrow_continuing_changes_stake() fail {
  // Continuing Active must keep the Offer's full address (staking preserved).
  let offer = offer_datum(5_000_000, 1_000, 86_400_000, 8_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, now, 86_400_000, 8_000_000)
  let stake = #"11111111111111111111111111111111111111111111111111111111"
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input_at(script_address_staked(stake), own_ref, offer, 5_000_000),
    ],
    outputs: [
      // Same script payment credential, different (no) stake → rejected.
      lock(active, 8_000_000),
      pay(borrower_vkh, 5_000_000),
    ],
    extra_signatories: [borrower_vkh],
    validity_range: between(now, now + max_validity_width_ms),
    reference_inputs: [mock_settings_input(False)],
  }
  run_spend(offer, Borrow, tx)
}

// ----- Claim ------------------------------------------------------------------

fn claim_tx(
  active: LoanDatum,
  collateral: Int,
  after_deadline: Int,
) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, active, collateral)],
    outputs: [pay(lender_vkh, collateral)],
    extra_signatories: [lender_vkh],
    validity_range: after(after_deadline),
  }
}

test success_claim_after_deadline() {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let active = active_datum(5_000_000, 1_000, start, duration, 8_000_000)
  // is_entirely_after requires lower bound strictly after deadline
  run_spend(active, Claim, claim_tx(active, 8_000_000, start + duration + 1))
}

test fail_claim_before_deadline() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let active = active_datum(5_000_000, 1_000, start, duration, 8_000_000)
  run_spend(active, Claim, claim_tx(active, 8_000_000, start + duration))
}

test fail_claim_without_lender_signature() fail {
  let start = 1_700_000_000_000
  let duration = 86_400_000
  let active = active_datum(5_000_000, 1_000, start, duration, 8_000_000)
  let tx = claim_tx(active, 8_000_000, start + duration + 1)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(active, Claim, tx)
}

// ----- Cancel -----------------------------------------------------------------

fn cancel_tx(offer: LoanDatum, principal: Int) -> Transaction {
  let own_ref = mock_output_reference(0)
  Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, principal)],
    outputs: [pay(lender_vkh, principal)],
    extra_signatories: [lender_vkh],
  }
}

test success_cancel_offer() {
  let offer = offer_datum(5_000_000, 500, 86_400_000, 8_000_000)
  run_spend(offer, Cancel, cancel_tx(offer, 5_000_000))
}

test fail_cancel_without_lender_signature() fail {
  let offer = offer_datum(5_000_000, 500, 86_400_000, 8_000_000)
  let tx = cancel_tx(offer, 5_000_000)
    |> fn(t) { Transaction { ..t, extra_signatories: [] } }
  run_spend(offer, Cancel, tx)
}

test fail_cancel_underpaying_lender() fail {
  let offer = offer_datum(5_000_000, 500, 86_400_000, 8_000_000)
  let own_ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [loan_input(own_ref, offer, 5_000_000)],
    outputs: [pay(lender_vkh, 4_999_999)],
    extra_signatories: [lender_vkh],
  }
  run_spend(offer, Cancel, tx)
}

test fail_cancel_by_non_lender() fail {
  let offer = offer_datum(5_000_000, 500, 86_400_000, 8_000_000)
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

/// Underpaying the lender on Repay must be rejected for any positive shortfall.
test prop_repay_rejects_underpay(
  (principal, rate_bps, width, shortfall) via repay_underpay_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 1_000
  let upper = lower + width
  let collateral = principal + 5_000_000
  let active = active_datum(principal, rate_bps, start, 86_400_000, collateral)
  let owed = principal + interest(principal, rate_bps, upper - start)
  let paid = if owed > shortfall {
    owed - shortfall
  } else {
    0
  }
  !run_spend(active, Repay, repay_tx(active, collateral, paid, lower, upper))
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

/// Claim validity must be entirely after the deadline (at-or-before lower bound fails).
test prop_claim_rejects_before_or_at_deadline(
  (duration_ms, offset) via claim_before_inputs(),
) {
  let start = 1_700_000_000_000
  let active = active_datum(5_000_000, 1_000, start, duration_ms, 8_000_000)
  !run_spend(active, Claim, claim_tx(active, 8_000_000, start + offset))
}

fn cancel_non_lender_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 20_000_000),
    fuzz.int_between(0, 10_000),
    fn(principal, rate_bps) { (principal, rate_bps) },
  )
}

/// Cancel signed by anyone other than the Offer lender must fail.
test prop_cancel_rejects_non_lender(
  (principal, rate_bps) via cancel_non_lender_inputs(),
) {
  let offer = offer_datum(principal, rate_bps, 86_400_000, principal + 1)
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

/// Two script inputs + one lender payout must not satisfy Repay (double satisfaction).
test prop_repay_rejects_double_script_input(
  (principal, rate_bps) via double_satisfaction_inputs(),
) {
  let start = 1_700_000_000_000
  let lower = start + 1_000
  let upper = lower + max_validity_width_ms
  let collateral = principal + 5_000_000
  let active = active_datum(principal, rate_bps, start, 86_400_000, collateral)
  let owed_one = principal + interest(principal, rate_bps, upper - start)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      loan_input(mock_output_reference(0), active, collateral),
      loan_input(mock_output_reference(1), active, collateral),
    ],
    outputs: [pay(lender_vkh, owed_one), pay(borrower_vkh, collateral * 2)],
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

/// Borrow with a validity window wider than 1h must abort (expect in bounded_validity).
test prop_borrow_rejects_overwide_validity(
  (principal, width) via validity_width_inputs(),
) fail {
  let offer = offer_datum(principal, 1_000, 86_400_000, principal + 1_000_000)
  let now = 1_700_000_000_000
  let active = active_datum(
    principal,
    1_000,
    now,
    86_400_000,
    principal + 1_000_000,
  )
  run_spend(
    offer,
    Borrow,
    borrow_tx(
      offer,
      active,
      principal + 1_000_000,
      principal,
      now,
      now + width,
      False,
    ),
  )
}

/// Repay with a validity window wider than 1h must abort.
test prop_repay_rejects_overwide_validity(
  (principal, width) via validity_width_inputs(),
) fail {
  let start = 1_700_000_000_000
  let lower = start + 1
  let upper = lower + width
  let collateral = principal + 5_000_000
  let active = active_datum(principal, 1_000, start, 86_400_000, collateral)
  let owed = principal + interest(principal, 1_000, upper - start)
  run_spend(active, Repay, repay_tx(active, collateral, owed, lower, upper))
}

fn allowed_width_inputs() -> Fuzzer<Int> {
  fuzz.int_between(1, max_validity_width_ms)
}

/// Within the 1h cap, Repay that pays interest to the upper bound must succeed.
test prop_repay_accepts_bounded_validity(width via allowed_width_inputs()) {
  let start = 1_700_000_000_000
  let principal = 10_000_000
  let rate = 1_000
  let lower = start + 1_000
  let upper = lower + width
  let collateral = 15_000_000
  let active = active_datum(principal, rate, start, 86_400_000, collateral)
  let owed = principal + interest(principal, rate, upper - start)
  run_spend(active, Repay, repay_tx(active, collateral, owed, lower, upper))
}

fn malformed_redeemer_inputs() -> Fuzzer<(Int, Int)> {
  fuzz.map2(
    fuzz.int_between(1_000_000, 10_000_000),
    fuzz.int_between(0, 5_000),
    fn(principal, rate_bps) { (principal, rate_bps) },
  )
}

/// Cancel must not spend an Active datum (wrong shape → expect abort).
test prop_cancel_rejects_active_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let start = 1_700_000_000_000
  let active = active_datum(
    principal,
    rate_bps,
    start,
    86_400_000,
    principal + 1,
  )
  run_spend(active, Cancel, cancel_tx(active, principal))
}

/// Repay must not spend an Offer datum (wrong shape → expect abort).
test prop_repay_rejects_offer_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let offer = offer_datum(principal, rate_bps, 86_400_000, principal + 1)
  let lower = 1_700_000_000_000
  let upper = lower + max_validity_width_ms
  run_spend(
    offer,
    Repay,
    repay_tx(offer, principal + 1, principal, lower, upper),
  )
}

/// Missing inline datum must abort (malformed spend).
test prop_spend_rejects_missing_datum(
  (principal, rate_bps) via malformed_redeemer_inputs(),
) fail {
  let offer = offer_datum(principal, rate_bps, 86_400_000, principal + 1)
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

/// Interest paid on Repay equals ceil formula against the Finite upper bound.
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
