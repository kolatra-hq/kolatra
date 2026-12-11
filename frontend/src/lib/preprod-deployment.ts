/**
 * Public preprod script refs — single source mirrored from
 * `deployments/preprod.json`. Unit test fails if these drift.
 * App reads **v2 only** (native-asset collateral).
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
  /**
   * Shared always-true minting policy for `$KOL` + `KolatraDemoNft*`.
   * Preprod/demo only — Get test assets and seed offers must use this id.
   */
  testAssets: {
    policyId: "def68337867cb4f1f95b6b811fedbfcdd7780d10a95cc072077088ea",
    kolAssetName: "KOL",
    demoNftNames: [
      "KolatraDemoNft1",
      "KolatraDemoNft2",
      "KolatraDemoNft3",
    ] as const,
  },
} as const;

/** @deprecated Use PREPROD_DEPLOYMENT.loan — kept for call-site clarity. */
export const PREPROD_LOAN_DEFAULTS = PREPROD_DEPLOYMENT.loan;
