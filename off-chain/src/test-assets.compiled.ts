/**
 * Public constants for the faucet-gated preprod test-assets minting policy.
 * Native script `sig(faucetKeyHash)` — policy id is the script hash.
 * The faucet private key lives only in env (`FAUCET_MNEMONIC`); never commit it.
 */
export const TEST_ASSETS_COMPILED = {
  kind: "native-sig" as const,
  policyId: "b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91",
  /** Payment key hash required to mint (public). */
  faucetKeyHash: "d9fd4b7d5ff0414c89c6ad38a37edbce95b053f51718f35aacf13bc1",
} as const;
