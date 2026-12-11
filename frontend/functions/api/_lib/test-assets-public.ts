/**
 * Public faucet-gated test-assets constants (mirrors off-chain compiled).
 * Safe to ship in the Pages Function bundle — no private keys.
 */
export const TEST_ASSETS_PUBLIC = {
  kind: "native-sig" as const,
  policyId: "b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91",
  faucetKeyHash: "d9fd4b7d5ff0414c89c6ad38a37edbce95b053f51718f35aacf13bc1",
  kolAssetName: "KOL",
  demoNftNames: [
    "KolatraDemoNft1",
    "KolatraDemoNft2",
    "KolatraDemoNft3",
  ] as const,
  kolQty: 1000n,
} as const;

export function kolUnit(): string {
  return `${TEST_ASSETS_PUBLIC.policyId}${utf8Hex(TEST_ASSETS_PUBLIC.kolAssetName)}`;
}

export function nftUnit(name: string): string {
  return `${TEST_ASSETS_PUBLIC.policyId}${utf8Hex(name)}`;
}

function utf8Hex(value: string): string {
  return Array.from(new TextEncoder().encode(value))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
