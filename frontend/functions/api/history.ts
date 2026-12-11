/// <reference path="../types.d.ts" />
import {
  handleHistoryAggregate,
  type AggregateEnv,
} from "./_lib/loan-aggregate";

/**
 * GET /api/history — server-aggregated loan History (one JSON).
 * Upstream Blockfrost calls are paced (~15 r/s) and cached; list ~60s SWR.
 */
export const onRequest: PagesFunction<AggregateEnv> = async (context) => {
  const cache =
    typeof caches !== "undefined" && "default" in caches
      ? (caches.default as {
          match: (request: Request) => Promise<Response | undefined>;
          put: (request: Request, response: Response) => Promise<void>;
        })
      : null;

  return handleHistoryAggregate(context.request, context.env, {
    cache,
    waitUntil: (p) => context.waitUntil(p),
  });
};
