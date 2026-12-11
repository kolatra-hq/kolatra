import { describe, expect, it } from "vitest";

import {
  CACHE_TTL_IMMUTABLE_SEC,
  CACHE_TTL_LIST_SEC,
  InMemoryLruTtlCache,
  cacheControlForGetPath,
  cacheTtlSecondsForGetPath,
} from "./blockfrost-cache";

describe("cacheTtlSecondsForGetPath", () => {
  it("uses long immutable TTL for txs/datum and short for address lists", () => {
    const tx =
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(cacheTtlSecondsForGetPath(`txs/${tx}/utxos`)).toBe(
      CACHE_TTL_IMMUTABLE_SEC,
    );
    expect(cacheTtlSecondsForGetPath(`scripts/datum/${"ab".repeat(28)}`)).toBe(
      CACHE_TTL_IMMUTABLE_SEC,
    );
    expect(
      cacheTtlSecondsForGetPath("addresses/addr_test1/transactions"),
    ).toBe(CACHE_TTL_LIST_SEC);
    expect(cacheTtlSecondsForGetPath("blocks/latest")).toBe(CACHE_TTL_LIST_SEC);
    expect(CACHE_TTL_LIST_SEC).toBeGreaterThanOrEqual(15);
    expect(CACHE_TTL_LIST_SEC).toBeLessThanOrEqual(20);
  });

  it("builds Cache-Control matching CF", () => {
    const tx =
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    expect(cacheControlForGetPath(`txs/${tx}`)).toContain("immutable");
    expect(cacheControlForGetPath(`txs/${tx}`)).toContain(
      `max-age=${CACHE_TTL_IMMUTABLE_SEC}`,
    );
    expect(cacheControlForGetPath("addresses/x/utxos")).toBe(
      `public, max-age=${CACHE_TTL_LIST_SEC}`,
    );
  });
});

describe("InMemoryLruTtlCache", () => {
  it("HIT within TTL and MISS after expiry", async () => {
    let now = 1_000_000;
    const cache = new InMemoryLruTtlCache({ nowMs: () => now, maxEntries: 10 });
    const req = new Request(
      "http://local/api/blockfrost/addresses/addr1/utxos",
    );
    await cache.put(
      req,
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const hit = await cache.match(req);
    expect(hit).toBeDefined();
    expect(await hit!.json()).toEqual({ ok: true });

    now += CACHE_TTL_LIST_SEC * 1000 + 1;
    expect(await cache.match(req)).toBeUndefined();
  });

  it("evicts least-recently used when over capacity", async () => {
    const cache = new InMemoryLruTtlCache({ maxEntries: 2 });
    for (const id of ["a", "b", "c"]) {
      const keyReq = new Request(
        `http://local/api/blockfrost/addresses/${id}/utxos`,
      );
      await cache.put(
        keyReq,
        new Response(`{"id":"${id}"}`, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    expect(cache.size).toBe(2);
    expect(
      await cache.match(
        new Request("http://local/api/blockfrost/addresses/a/utxos"),
      ),
    ).toBeUndefined();
    expect(
      await cache.match(
        new Request("http://local/api/blockfrost/addresses/c/utxos"),
      ),
    ).toBeDefined();
  });

  it("uses immutable TTL for tx paths", async () => {
    let now = 5_000_000;
    const cache = new InMemoryLruTtlCache({ nowMs: () => now });
    const tx =
      "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
    const req = new Request(`http://local/api/blockfrost/txs/${tx}/utxos`);
    await cache.put(
      req,
      new Response("{}", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    now += CACHE_TTL_LIST_SEC * 1000 + 5_000;
    expect(await cache.match(req)).toBeDefined();
    now += CACHE_TTL_IMMUTABLE_SEC * 1000;
    expect(await cache.match(req)).toBeUndefined();
  });
});
