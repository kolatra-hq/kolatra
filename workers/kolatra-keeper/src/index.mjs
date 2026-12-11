/**
 * Cloudflare Worker Cron (every 10 minutes): schedule heartbeat for the
 * faucet-gated demo market keeper.
 *
 * Mesh/Cardano tx building needs dynamic WebAssembly, which the Workers
 * runtime rejects ("Wasm code generation disallowed"). Heavy top-up therefore
 * runs on Node via `just keeper-preprod` / GitHub Actions
 * `.github/workflows/keeper-preprod.yml`. This Worker:
 *   1) POSTs `https://app.kolatra.com/api/keeper` (Pages ack + shared secret)
 *   2) Exposes `POST /run` for manual ticks
 *
 * Secrets: KEEPER_CRON_SECRET (and optional KEEPER_ACK_URL).
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function tick(env) {
  const secret = (env.KEEPER_CRON_SECRET ?? "").trim();
  if (!secret) throw new Error("KEEPER_CRON_SECRET not configured");
  const url = (
    env.KEEPER_ACK_URL ?? "https://app.kolatra.com/api/keeper"
  ).trim();
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    body: "{}",
  });
  const body = await res.text();
  console.log(
    `keeper_ack status=${res.status} body=${body.slice(0, 200)} schedule=*/10 * * * *`,
  );
  if (!res.ok) throw new Error(`ack failed status=${res.status}`);
  return { ok: true, status: res.status, body: body.slice(0, 200) };
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      tick(env).catch((err) => {
        console.error(
          `keeper_error=${String(err?.message || err).slice(0, 200)}`,
        );
      }),
    );
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") {
      return json({
        ok: true,
        service: "kolatra-keeper",
        schedule: "*/10 * * * *",
        mode: "ack",
        docs: "docs/keeper.md",
      });
    }
    if (request.method === "POST" && url.pathname === "/run") {
      const expected = (env.KEEPER_CRON_SECRET ?? "").trim();
      const auth = request.headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (!expected || token !== expected) {
        return json({ ok: false, error: "Unauthorized" }, 401);
      }
      try {
        const result = await tick(env);
        return json(result);
      } catch (err) {
        return json(
          { ok: false, error: String(err?.message || err).slice(0, 200) },
          500,
        );
      }
    }
    return json({ ok: false, error: "Not found" }, 404);
  },
};
