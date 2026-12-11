/**
 * AUTO-synced constants for the always-true `test_assets` minting policy.
 * `code` is Mesh double-CBOR (`applyCborEncoding` of Aiken compiledCode).
 * Rebuild on-chain + verify `test-assets.test.ts` if the blueprint changes.
 */
export const TEST_ASSETS_COMPILED = {
  policyId: "def68337867cb4f1f95b6b811fedbfcdd7780d10a95cc072077088ea",
  /** Mesh `mintingScript` hex (SingleCBOR-wrapped). */
  code: "5856585401010029800aba2aba1aab9eaab9dab9a4888896600264653001300600198031803800cc0180092225980099b8748000c01cdd500144c9289bae30093008375400516401830060013003375400d149a26cac8009",
  version: "V3" as const,
} as const;
