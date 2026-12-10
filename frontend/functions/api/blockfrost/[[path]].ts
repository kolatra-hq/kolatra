/// <reference path="../../types.d.ts" />
import { proxyBlockfrostRequest, type ProxyEnv } from "./proxy-logic";

/**
 * Cloudflare Pages Function: same-origin Blockfrost-compatible proxy.
 * Secrets (never VITE_): prefer `DEMETER_API_KEY`, else `BLOCKFROST_PROJECT_ID`.
 * Optional: `BLOCKFROST_NETWORK` or `VITE_CARDANO_NETWORK`.
 */
type Env = ProxyEnv;

export const onRequest: PagesFunction<Env> = async (context) => {
  return proxyBlockfrostRequest(
    context.request,
    context.params.path,
    context.env,
  );
};
