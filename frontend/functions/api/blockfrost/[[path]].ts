/// <reference path="../../types.d.ts" />
import { proxyBlockfrostRequest, type ProxyEnv } from "./proxy-logic";

/**
 * Cloudflare Pages Function: same-origin Blockfrost-compatible proxy.
 * Secrets (never VITE_): prefer `DEMETER_API_KEY`, else `BLOCKFROST_PROJECT_ID`.
 * Optional: `BLOCKFROST_NETWORK` or `VITE_CARDANO_NETWORK`.
 * Best-effort per-IP rate limit via `PROXY_RATE_LIMIT_PER_MIN` (default 300; `0` = off)
 * using `CF-Connecting-IP` — isolate-local only; also set a CF rate-limit rule in prod.
 */
type Env = ProxyEnv;

export const onRequest: PagesFunction<Env> = async (context) => {
  return proxyBlockfrostRequest(
    context.request,
    context.params.path,
    context.env,
  );
};
