/// <reference path="../../types.d.ts" />
import { proxyBlockfrostRequest, type ProxyEnv } from "./proxy-logic";

/**
 * Cloudflare Pages Function: same-origin Blockfrost-compatible proxy.
 * Secrets (never VITE_): prefer `DEMETER_API_KEY`, else `BLOCKFROST_PROJECT_ID`.
 * Optional: `BLOCKFROST_NETWORK` or `VITE_CARDANO_NETWORK`.
 * Soft per-IP limit via `PROXY_RATE_LIMIT_PER_MIN` (default 2000; `0` = off).
 * Outbound pace via `UPSTREAM_RPS` (default 15 req/s per isolate).
 * 429s carry `X-Kolatra-Limit: proxy|upstream`. Cache API on successful GETs.
 */
type Env = ProxyEnv;

export const onRequest: PagesFunction<Env> = async (context) => {
  const cache =
    typeof caches !== "undefined" && "default" in caches
      ? (caches.default as {
          match: (request: Request) => Promise<Response | undefined>;
          put: (request: Request, response: Response) => Promise<void>;
        })
      : null;

  return proxyBlockfrostRequest(
    context.request,
    context.params.path,
    context.env,
    {
      cache,
      waitUntil: (p) => context.waitUntil(p),
    },
  );
};
