/**
 * Cosign handler regression under a Workers-like embedder:
 * WebAssembly.compile / instantiate are forbidden (Cloudflare Pages Functions).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../_lib/faucet-chain", async () => {
  const actual = await vi.importActual<typeof import("../_lib/faucet-chain")>(
    "../_lib/faucet-chain",
  );
  return {
    ...actual,
    addressKeys: vi.fn(async () => ({
      paymentKeyHash: "ab".repeat(28),
      stakeKeyHash: null,
    })),
    fetchKolBalance: vi.fn(async () => 0n),
    fetchHeldDemoNfts: vi.fn(async () => [] as string[]),
  };
});

vi.mock("../_lib/faucet-store", () => ({
  getCfDefaultCache: () => undefined,
  readLastMintMs: vi.fn(async () => ({ payment: null, stake: null })),
  writeLastMintMs: vi.fn(async () => undefined),
}));

import { onRequestPost } from "./cosign";
import { paymentKeyFromMnemonic } from "../_lib/faucet-keys";
import {
  bytesToHex,
  encodeArray,
  encodeMap,
  encodeUint,
} from "../_lib/faucet-cbor";
import * as testAssetsPublic from "../_lib/test-assets-public";

const VECTOR_MNEMONIC =
  "eight country switch draw meat scout mystery blade tip drift useless good keep usage title";

function minimalTxHex() {
  const emptyArr = Uint8Array.of(0x80);
  const fee0 = Uint8Array.of(0x00);
  const body = encodeMap([
    [encodeUint(0), emptyArr],
    [encodeUint(1), emptyArr],
    [encodeUint(2), fee0],
  ]);
  return bytesToHex(
    encodeArray([
      body,
      encodeMap([]),
      Uint8Array.of(0xf5),
      Uint8Array.of(0xf6),
    ]),
  );
}

describe("cosign handler under Wasm-deny embedder", () => {
  const OriginalInstantiate = WebAssembly.instantiate;
  const OriginalCompile = WebAssembly.compile;
  let restoreFaucetHash: (() => void) | undefined;

  beforeEach(async () => {
    const deny = () => {
      throw new WebAssembly.CompileError(
        "Wasm code generation disallowed by embedder",
      );
    };
    // @ts-expect-error Workers simulation
    WebAssembly.instantiate = deny;
    // @ts-expect-error Workers simulation
    WebAssembly.compile = deny;

    const key = await paymentKeyFromMnemonic(VECTOR_MNEMONIC);
    const original = testAssetsPublic.TEST_ASSETS_PUBLIC.faucetKeyHash;
    Object.defineProperty(testAssetsPublic.TEST_ASSETS_PUBLIC, "faucetKeyHash", {
      configurable: true,
      value: key.keyHashHex,
    });
    restoreFaucetHash = () => {
      Object.defineProperty(testAssetsPublic.TEST_ASSETS_PUBLIC, "faucetKeyHash", {
        configurable: true,
        value: original,
      });
    };
  });

  afterEach(() => {
    WebAssembly.instantiate = OriginalInstantiate;
    WebAssembly.compile = OriginalCompile;
    restoreFaucetHash?.();
    vi.clearAllMocks();
  });

  it("returns 200 with signedTx without compiling WASM", async () => {
    const unsignedTx = minimalTxHex();
    const res = await onRequestPost({
      request: new Request("https://app.kolatra.com/api/test-assets/cosign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: "addr_test1qpgg9d8gftvaaqjflxlwpmgd076crf2z0tn0j8ykdxf9xy887228vtjvk04prg0rpumhg5j0d6ccnxxwwahfqdcqsa3l0yz",
          unsignedTx,
        }),
      }),
      env: { FAUCET_MNEMONIC: VECTOR_MNEMONIC },
      functionPath: "/api/test-assets/cosign",
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
      next: async () => new Response(),
      params: {},
      data: {},
    } as never);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok?: boolean;
      signedTx?: string;
      error?: string;
    };
    expect(body.error).toBeUndefined();
    expect(body.ok).toBe(true);
    expect(body.signedTx).toMatch(/^[0-9a-f]+$/i);
    expect(body.signedTx!.length).toBeGreaterThan(unsignedTx.length);
  });

  it("still returns 400 for script addresses before signing", async () => {
    const { addressKeys } = await import("../_lib/faucet-chain");
    vi.mocked(addressKeys).mockRejectedValueOnce(
      new (await import("../_lib/faucet-chain-errors")).InvalidFaucetAddressError(
        "Script address is not eligible for test assets",
      ),
    );

    const res = await onRequestPost({
      request: new Request("https://app.kolatra.com/api/test-assets/cosign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: "addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy",
          unsignedTx: minimalTxHex(),
        }),
      }),
      env: { FAUCET_MNEMONIC: VECTOR_MNEMONIC },
      functionPath: "/api/test-assets/cosign",
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
      next: async () => new Response(),
      params: {},
      data: {},
    } as never);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/script address/i);
  });
});
