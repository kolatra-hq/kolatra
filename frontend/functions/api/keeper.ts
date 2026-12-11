/// <reference path="../types.d.ts" />

/**
 * POST /api/keeper — cron ack endpoint.
 * Heavy Mesh top-up runs via `just keeper-preprod` on the operator host
 * (see docs/keeper.md). This endpoint authenticates schedulers and reports
 * the documented cadence.
 */
type Env = {
  KEEPER_CRON_SECRET?: string;
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const expected = (context.env.KEEPER_CRON_SECRET ?? "").trim();
  if (!expected) {
    return json(
      {
        ok: false,
        error: "KEEPER_CRON_SECRET not configured",
        schedule: "*/10 * * * *",
        run: "just keeper-preprod",
      },
      503,
    );
  }

  const auth = context.request.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token !== expected) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  return json({
    ok: true,
    schedule: "*/10 * * * *",
    message:
      "Ack only — run just keeper-preprod on the seed host for Mesh top-up",
    docs: "/docs/keeper.md",
  });
};
