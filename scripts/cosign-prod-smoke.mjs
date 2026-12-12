#!/usr/bin/env node
/**
 * Live cosign smoke: POST a well-formed body to the hosted faucet cosign API.
 * Fails on any HTTP 5xx (Wasm / misconfig / crash). 4xx and 503-unconfigured
 * style business responses are acceptable for this smoke (no faucet mint).
 *
 * Usage:
 *   node scripts/cosign-prod-smoke.mjs
 *   COSIGN_SMOKE_URL=https://app.kolatra.com/api/test-assets/cosign node scripts/cosign-prod-smoke.mjs
 */
const url =
  process.env.COSIGN_SMOKE_URL?.trim() ||
  "https://app.kolatra.com/api/test-assets/cosign";

/** Minimal Conway-shaped tx CBOR hex (not submitable; enough for handler parse). */
const UNSIGNED_TX =
  "84a3008001800200a0f5f6";

const body = {
  // Well-formed shape; may be rejected for eligibility / script / decode — not 5xx.
  address:
    "addr_test1qpgg9d8gftvaaqjflxlwpmgd076crf2z0tn0j8ykdxf9xy887228vtjvk04prg0rpumhg5j0d6ccnxxwwahfqdcqsa3l0yz",
  unsignedTx: UNSIGNED_TX,
};

const res = await fetch(url, {
  method: "POST",
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

const text = await res.text();
let preview = text.slice(0, 240).replace(/\s+/g, " ");
if (text.length > 240) preview += "…";

console.log(`cosign-prod-smoke status=${res.status} url=${url}`);
console.log(`body: ${preview}`);

if (res.status >= 500) {
  console.error(`cosign-prod-smoke FAILED: unexpected ${res.status}`);
  process.exit(1);
}

console.log("cosign-prod-smoke ok (no 5xx)");
