use cardano/transaction.{OutputReference}
use thread_token.{loan_token_name, offer_token_name}

const seed =
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 7,
  }

test fixture_offer_token_name() {
  offer_token_name(seed) == #"4f4dfde3f64f7824bc7b0e32f547571220400a2dc9c7ee9dcee820d9a2"
}

const offer_ref =
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: 0,
  }

test fixture_loan_token_name() {
  loan_token_name(offer_ref) == #"4cc8e6190438a19f746cd5f54280afe11004c93806d2b87792201eb680"
}
