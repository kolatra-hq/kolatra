/// <reference path="../types.d.ts" />
import {
  handleMarketAggregate,
  type AggregateEnv,
} from "./_lib/loan-aggregate";

/**
 * GET /api/market — server-aggregated open Offers (one JSON).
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

  return handleMarketAggregate(context.request, context.env, {
    cache,
    waitUntil: (p) => context.waitUntil(p),
  });
};
