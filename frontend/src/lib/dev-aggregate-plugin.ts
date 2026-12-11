/**
 * Vite middleware: `/api/history` + `/api/market` using the same aggregators
 * as Cloudflare Pages Functions (in-memory list cache + paced upstream).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import {
  handleHistoryAggregate,
  handleMarketAggregate,
  type AggregateEnv,
} from "../../functions/api/_lib/loan-aggregate";
import type { ProxyTarget } from "./dev-proxy-env";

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

function demeterKeyFromTarget(target: string): string | undefined {
  // https://<key>.cardano-<network>.blockfrost-m1.demeter.run/api/v0
  try {
    const host = new URL(target).hostname;
    const key = host.split(".")[0];
    return key || undefined;
  } catch {
    return undefined;
  }
}

export function aggregateDevPlugin(
  upstream: ProxyTarget,
  loanEnv: AggregateEnv,
): Plugin {
  const env: AggregateEnv = { ...loanEnv };

  if (upstream.kind === "demeter") {
    env.DEMETER_API_KEY =
      demeterKeyFromTarget(upstream.target) ?? env.DEMETER_API_KEY;
  } else if (upstream.kind === "blockfrost") {
    env.BLOCKFROST_PROJECT_ID =
      upstream.headers.project_id ?? env.BLOCKFROST_PROJECT_ID;
  }

  return {
    name: "kolatra-aggregate-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/api/history") && !url.startsWith("/api/market")) {
          next();
          return;
        }
        try {
          const request = await toWebRequest(req as IncomingMessage, url);
          const response = url.startsWith("/api/history")
            ? await handleHistoryAggregate(request, env)
            : await handleMarketAggregate(request, env);
          await writeWebResponse(res, response);
        } catch (err) {
          next(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
  };
}
