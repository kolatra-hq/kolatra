import {
  MeshTxBuilder,
  stringToHex,
  type BlockfrostProvider,
  type BrowserWallet,
} from "@meshsdk/core";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsForgeScript,
  testAssetsFaucetKeyHash,
  type TestDemoNftName,
} from "kolatra-off-chain";

import type { CardanoNetwork } from "../config";
import {
  assertCip25MetadataStrings,
  cip25Text,
} from "./cip25-metadata";
import { PREPROD_DEPLOYMENT } from "./preprod-deployment";

export { TEST_KOL_ASSET_NAME, TEST_DEMO_NFT_NAMES };
export type { TestDemoNftName };

/** @deprecated Prefer TEST_DEMO_NFT_NAMES — kept for older call sites. */
export const TEST_NFT_PREFIX = "KolatraDemoNft";

export const TEST_KOL_QTY = 1000n;

export const ERR_MINT_MAINNET =
  "Get test assets is preprod-only. Refusing to mint on mainnet.";

/** Short CIP-25 copy (each field ≤64 UTF-8 bytes after {@link cip25Text}). */
export const TEST_KOL_DESCRIPTION =
  "Preprod-only Kolatra $KOL test token for loan collateral.";
export const TEST_NFT_DESCRIPTION =
  "Preprod-only Kolatra demo NFT for seeded market offers.";

/** UI + CLI: only when the app/network is preprod. */
export function isTestAssetsAvailable(network: CardanoNetwork): boolean {
  return network === "preprod";
}

export function assertPreprodOnly(network: CardanoNetwork): void {
  if (!isTestAssetsAvailable(network)) {
    throw new Error(ERR_MINT_MAINNET);
  }
}

/** Shared faucet-gated preprod test-assets policy id. */
export function sharedTestAssetsPolicyId(): string {
  return PREPROD_DEPLOYMENT.testAssets.policyId;
}

/** Deterministic policy — alias for curated Create offer / Get test assets. */
export function testAssetsPolicyIdForNetwork(network: CardanoNetwork): string {
  assertPreprodOnly(network);
  return sharedTestAssetsPolicyId();
}

/** Build label-721 metadata with CIP-25 ≤64-byte string guard. */
export function buildTestAssetsMetadata(
  policyId: string,
  kolAssetName: string,
  nftAssetNames: readonly string[],
): Record<
  string,
  Record<string, { name: string | string[]; description: string | string[] }>
> {
  const assets: Record<
    string,
    { name: string | string[]; description: string | string[] }
  > = {
    [kolAssetName]: {
      name: cip25Text("$KOL"),
      description: cip25Text(TEST_KOL_DESCRIPTION),
    },
  };
  for (const nftName of nftAssetNames) {
    assets[nftName] = {
      name: cip25Text(nftName),
      description: cip25Text(TEST_NFT_DESCRIPTION),
    };
  }
  const metadata = { [policyId]: assets };
  assertCip25MetadataStrings(metadata);
  return metadata;
}

export type MintTestAssetsResult = {
  txHash: string;
  policyId: string;
  kolAssetName: string;
  nftAssetNames: string[];
  kolQty: bigint;
};

export type FaucetEligibilityResponse = {
  eligible: boolean;
  reason?: "cooldown" | "kol_cap" | null;
  message?: string;
  retryAfterMs?: number | null;
  kolBalance?: string;
  policyId?: string;
  error?: string;
};

type MintDeps = {
  wallet: Pick<
    BrowserWallet,
    "getChangeAddress" | "getUtxos" | "signTx" | "submitTx"
  >;
  provider: BlockfrostProvider;
  network: CardanoNetwork;
  /** Optional: units already held (skip minting those NFTs). */
  heldNftNames?: readonly string[];
  fetchImpl?: typeof fetch;
};

export async function fetchFaucetEligibility(
  address: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FaucetEligibilityResponse> {
  const res = await fetchImpl(
    `/api/test-assets/eligibility?address=${encodeURIComponent(address)}`,
  );
  const body = (await res.json()) as FaucetEligibilityResponse;
  if (!res.ok) {
    return {
      eligible: false,
      message: body.error ?? body.message ?? `Eligibility failed (${res.status})`,
      error: body.error,
    };
  }
  return body;
}

async function cosignMintTx(
  address: string,
  unsignedTx: string,
  fetchImpl: typeof fetch,
): Promise<{ signedTx: string; mintNfts: string[] }> {
  const res = await fetchImpl("/api/test-assets/cosign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, unsignedTx }),
  });
  const body = (await res.json()) as {
    ok?: boolean;
    signedTx?: string;
    mintNfts?: string[];
    error?: string;
    message?: string;
    reason?: string;
    retryAfterMs?: number | null;
  };
  if (!res.ok || !body.signedTx) {
    const err = new Error(
      body.error ?? body.message ?? `Faucet cosign refused (${res.status})`,
    ) as Error & { reason?: string; retryAfterMs?: number | null };
    err.reason = body.reason;
    err.retryAfterMs = body.retryAfterMs ?? null;
    throw err;
  }
  return {
    signedTx: body.signedTx,
    mintNfts: body.mintNfts ?? [...TEST_DEMO_NFT_NAMES],
  };
}

/**
 * Build + faucet-cosign + wallet-sign mint of 1000 `$KOL` + missing demo NFTs
 * under the shared faucet-gated policy. Preprod only.
 */
export async function mintTestAssets(
  deps: MintDeps,
): Promise<MintTestAssetsResult> {
  assertPreprodOnly(deps.network);
  const fetchImpl = deps.fetchImpl ?? fetch;

  const changeAddress = await deps.wallet.getChangeAddress();
  const eligibility = await fetchFaucetEligibility(changeAddress, fetchImpl);
  if (!eligibility.eligible) {
    throw new Error(
      eligibility.message ??
        eligibility.error ??
        "Not eligible for Get test assets",
    );
  }

  const utxos = await deps.wallet.getUtxos();
  if (!utxos.length) {
    throw new Error("No UTxOs in wallet — fund preprod tADA first.");
  }

  const forgeScript = testAssetsForgeScript();
  const policyId = sharedTestAssetsPolicyId();
  if (testAssetsFaucetKeyHash() !== PREPROD_DEPLOYMENT.testAssets.faucetKeyHash) {
    throw new Error("Faucet key hash drift vs preprod deployment");
  }
  if (forgeScript.length === 0) {
    throw new Error("Shared test-assets minting script missing");
  }

  const kolName = TEST_KOL_ASSET_NAME;
  const kolHex = stringToHex(kolName);
  const held = new Set(deps.heldNftNames ?? []);
  const nftNames = TEST_DEMO_NFT_NAMES.filter((n) => !held.has(n));
  const kolUnit = `${policyId}${kolHex}`;
  const nftUnits = nftNames.map((name) => `${policyId}${stringToHex(name)}`);

  const metadata = buildTestAssetsMetadata(policyId, kolName, nftNames);

  let builder = new MeshTxBuilder({
    fetcher: deps.provider,
    submitter: deps.provider,
  })
    .setNetwork(deps.network)
    .mint(TEST_KOL_QTY.toString(), policyId, kolHex)
    .mintingScript(forgeScript);

  for (const name of nftNames) {
    const nftHex = stringToHex(name);
    builder = builder.mint("1", policyId, nftHex).mintingScript(forgeScript);
  }

  const unsignedTx = await builder
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: TEST_KOL_QTY.toString() },
      ...nftUnits.map((unit) => ({ unit, quantity: "1" })),
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const { signedTx: faucetSigned, mintNfts } = await cosignMintTx(
    changeAddress,
    unsignedTx,
    fetchImpl,
  );

  // partialSign=true: unsigned body already includes the faucet witness
  const signedTx = await deps.wallet.signTx(faucetSigned, true);
  const txHash = await deps.wallet.submitTx(signedTx);
  return {
    txHash,
    policyId,
    kolAssetName: kolName,
    nftAssetNames: mintNfts.length ? mintNfts : nftNames,
    kolQty: TEST_KOL_QTY,
  };
}
