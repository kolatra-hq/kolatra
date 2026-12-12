/**
 * Public preprod script refs — single source mirrored from
 * `deployments/preprod.json`. Unit test fails if these drift.
 * App reads **v3 only** (Offer/Loan thread NFTs + native-asset collateral).
 */
export const PREPROD_DEPLOYMENT = {
  network: "preprod",
  settings: {
    policyId: "7c9c9d3f79dedd8d041ae6329fbfac0651bf9bb4b0acf2e8cdb5eee0",
    tokenName: "73657474696e6773",
    address: "addr_test1wp7fe8fl080dmrgyrtnr98al4sr9r0umkjc2euhgek67acqta84es",
  },
  /** Current v3 loan script (Offer/Loan thread NFTs, native-asset collateral). */
  loan: {
    scriptHash: "7511a991830498eacc05c0927a998f7c55ae7fb6678ebe7549534a68",
    address: "addr_test1wp63r2v3svzf36kvqhqfy75e3a79ttnlkenca0n4f9f556qht5zfq",
  },
  /**
   * Faucet-gated minting policy for `$KOL` + `KolatraDemoNft*`.
   * Native `sig(faucetKeyHash)` — Get test assets requires API co-sign.
   * Preprod/demo only.
   */
  testAssets: {
    policyId: "b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91",
    faucetKeyHash: "d9fd4b7d5ff0414c89c6ad38a37edbce95b053f51718f35aacf13bc1",
    kind: "native-sig" as const,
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
