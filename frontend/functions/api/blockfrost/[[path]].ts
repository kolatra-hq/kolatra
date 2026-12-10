/// <reference path="../../types.d.ts" />
import { proxyBlockfrostRequest, type ProxyEnv } from "./proxy-logic";

/**
 * Cloudflare Pages Function: same-origin Blockfrost proxy.
 * Secret: `BLOCKFROST_PROJECT_ID` (never expose via VITE_).
 * Optional: `BLOCKFROST_NETWORK` or `VITE_CARDANO_NETWORK` when the project id
 * prefix is not preview/preprod/mainnet.
 */
type Env = ProxyEnv;

export const onRequest: PagesFunction<Env> = async (context) => {
  return proxyBlockfrostRequest(
    context.request,
    context.params.path,
    context.env,
  );
};
