/// <reference path="../../types.d.ts" />
import { proxyBlockfrostRequest, type ProxyEnv } from "./proxy-logic";

/**
 * Cloudflare Pages Function: same-origin Blockfrost-compatible proxy.
 * Secrets (never VITE_): prefer `DEMETER_API_KEY`, else `BLOCKFROST_PROJECT_ID`.
 * Optional: `BLOCKFROST_NETWORK` or `VITE_CARDANO_NETWORK`.
 * Best-effort per-IP rate limit via `PROXY_RATE_LIMIT_PER_MIN` (default 300; `0` = off)
 * using `CF-Connecting-IP` — isolate-local only; also set a CF rate-limit rule in prod.
 * Successful GETs are stored in the Cache API (immutable long TTL; list/addr ~20s).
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
