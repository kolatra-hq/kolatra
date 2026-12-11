/**
 * Public preprod script refs — single source mirrored from
 * `deployments/preprod.json`. Unit test fails if these drift.
 */
export const PREPROD_DEPLOYMENT = {
  network: "preprod",
  settings: {
    policyId: "7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0",
    tokenName: "73657474696e6773",
    address: "addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es",
  },
  /** Current v2 loan script (native-asset collateral, partial fills). */
  loan: {
    scriptHash: "45a1ad6569f67da669d11abc14cd7499b74defd43d6b8b43b45ccf7e",
    address: "addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy",
  },
  /** Legacy v1 loan script (ADA collateral) — repay/claim + history only. */
  legacyLoan: {
    scriptHash: "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936",
    address: "addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0",
  },
} as const;

/** @deprecated Use PREPROD_DEPLOYMENT.loan — kept for call-site clarity. */
export const PREPROD_LOAN_DEFAULTS = PREPROD_DEPLOYMENT.loan;

export const PREPROD_LEGACY_LOAN_DEFAULTS = PREPROD_DEPLOYMENT.legacyLoan;
