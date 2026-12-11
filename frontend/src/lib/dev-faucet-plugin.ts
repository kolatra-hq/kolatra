/**
 * Vite middleware: `/api/test-assets/*` + `/api/keeper` using Pages Function handlers.
 * When `FAUCET_MNEMONIC` is unset, proxies `/api/test-assets/*` to app.kolatra.com.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import type { ProxyEnv } from "../../functions/api/blockfrost/proxy-logic";
import { onRequestPost as cosignPost } from "../../functions/api/test-assets/cosign";
import { onRequestGet as eligibilityGet } from "../../functions/api/test-assets/eligibility";
import type { ProxyTarget } from "./dev-proxy-env";

const REMOTE_APP = "https://app.kolatra.com";

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function toWebRequest(
  req: IncomingMessage,
  url: string,
): Promise<Request> {
  const method = (req.method ?? "GET").toUpperCase();
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v == null) continue;
    headers.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = await readBody(req);
  }
  return new Request(`http://vite.local${url}`, init);
}

async function writeWebResponse(
  res: ServerResponse,
  response: Response,
): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function proxyToRemoteApp(
  req: IncomingMessage,
  res: ServerResponse,
  url: string,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v == null) continue;
    const key = k.toLowerCase();
    if (key === "host" || key === "connection" || key === "content-length") {
      continue;
    }
    headers.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = await readBody(req);
  }
  const remote = await fetch(`${REMOTE_APP}${url}`, init);
  await writeWebResponse(res, remote);
}

function demeterKeyFromTarget(target: string): string | undefined {
  try {
    const host = new URL(target).hostname;
    const key = host.split(".")[0];
    return key || undefined;
  } catch {
    return undefined;
  }
}

export type FaucetDevEnv = ProxyEnv & {
  FAUCET_MNEMONIC?: string;
  KEEPER_CRON_SECRET?: string;
};

export function faucetDevPlugin(
  upstream: ProxyTarget,
  faucetEnv: FaucetDevEnv,
): Plugin {
  const env: FaucetDevEnv = { ...faucetEnv };
  const hasFaucet = Boolean((env.FAUCET_MNEMONIC ?? "").trim());

  if (upstream.kind === "demeter") {
    env.DEMETER_API_KEY =
      demeterKeyFromTarget(upstream.target) ?? env.DEMETER_API_KEY;
  } else if (upstream.kind === "blockfrost") {
    env.BLOCKFROST_PROJECT_ID =
      upstream.headers.project_id ?? env.BLOCKFROST_PROJECT_ID;
  }

  return {
    name: "kolatra-faucet-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        const pathOnly = url.split("?")[0] ?? "";
        const isTestAssets =
          pathOnly === "/api/test-assets/eligibility" ||
          pathOnly === "/api/test-assets/cosign";
        try {
          if (isTestAssets && !hasFaucet) {
            await proxyToRemoteApp(req, res, url);
            return;
          }
          if (pathOnly === "/api/test-assets/eligibility" && req.method === "GET") {
            const request = await toWebRequest(req, url);
            const response = await eligibilityGet({
              request,
              env,
              params: {},
              waitUntil: () => undefined,
              next: async () => new Response("not found", { status: 404 }),
              functionPath: pathOnly,
              data: {},
              passThroughOnException: () => undefined,
            } as never);
            await writeWebResponse(res, response);
            return;
          }
          if (pathOnly === "/api/test-assets/cosign" && req.method === "POST") {
            const request = await toWebRequest(req, url);
            const response = await cosignPost({
              request,
              env,
              params: {},
              waitUntil: () => undefined,
              next: async () => new Response("not found", { status: 404 }),
              functionPath: pathOnly,
              data: {},
              passThroughOnException: () => undefined,
            } as never);
            await writeWebResponse(res, response);
            return;
          }
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : "faucet middleware error",
            }),
          );
          return;
        }
        next();
      });
    },
  };
}
