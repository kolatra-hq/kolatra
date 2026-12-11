/**
 * Cloudflare Worker Cron (every 10 minutes): keep the faucet-gated demo market
 * liquid by dispatching GitHub Actions Mesh top-up.
 *
 * Mesh/Cardano tx building needs dynamic WebAssembly, which the Workers
 * runtime rejects ("Wasm code generation disallowed"). Heavy top-up therefore
 * runs on Node via GitHub Actions `.github/workflows/keeper-preprod.yml`.
 *
 * This Worker on each cron tick:
 *   1) POSTs workflow_dispatch to that Actions workflow (requires
 *      `KEEPER_GITHUB_TOKEN` fine-grained PAT with Actions:write)
 *   2) POSTs `https://app.kolatra.com/api/keeper` (Pages ack + shared secret)
 *   3) Exposes `POST /run` for manual ticks
 *
 * Secrets: KEEPER_CRON_SECRET, KEEPER_GITHUB_TOKEN
 * Optional: KEEPER_ACK_URL, GITHUB_OWNER, GITHUB_REPO, KEEPER_WORKFLOW, GITHUB_REF
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function dispatchWorkflow(env) {
  const token = (env.KEEPER_GITHUB_TOKEN ?? "").trim();
  if (!token) {
    console.log("keeper_dispatch skipped: KEEPER_GITHUB_TOKEN not set");
    return { ok: false, skipped: true, reason: "KEEPER_GITHUB_TOKEN not set" };
  }
  const owner = (env.GITHUB_OWNER ?? "kolatra-hq").trim();
  const repo = (env.GITHUB_REPO ?? "kolatra").trim();
  const workflow = (env.KEEPER_WORKFLOW ?? "keeper-preprod.yml").trim();
  const ref = (env.GITHUB_REF ?? "main").trim();
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "kolatra-keeper",
      "content-type": "application/json",
    },
    body: JSON.stringify({ ref }),
  });
  const body = await res.text();
  console.log(
    `keeper_dispatch status=${res.status} workflow=${workflow} ref=${ref}`,
  );
  if (res.status !== 204 && !res.ok) {
    throw new Error(
      `workflow_dispatch failed status=${res.status} body=${body.slice(0, 160)}`,
    );
  }
  return { ok: true, status: res.status, workflow, ref };
}

async function ackPages(env) {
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

async function tick(env) {
  const dispatch = await dispatchWorkflow(env);
  const ack = await ackPages(env);
  return { ok: true, dispatch, ack };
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

  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") {
      return json({
        ok: true,
        service: "kolatra-keeper",
        schedule: "*/10 * * * *",
        mode: "dispatch+ack",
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
