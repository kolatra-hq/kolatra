/**
 * Vite middleware: local `/api/blockfrost` with the same TTL policy as the
 * Cloudflare Pages Cache API, backed by an in-memory LRU.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import {
  InMemoryLruTtlCache,
  cacheControlForGetPath,
  cacheTtlSecondsForGetPath,
  CACHE_TTL_IMMUTABLE_SEC,
} from "../../functions/api/blockfrost/blockfrost-cache";
import {
  DEFAULT_UPSTREAM_RPS,
  KOLATRA_LIMIT_HEADER,
  consumeUpstreamToken,
  type UpstreamTokenBucket,
} from "../../functions/api/blockfrost/proxy-logic";
import type { ProxyTarget } from "./dev-proxy-env";

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function proxyPathFromUrl(url: string): { path: string; search: string } {
  const stripped = url.replace(/^\/api\/blockfrost\/?/, "");
  const q = stripped.indexOf("?");
  if (q === -1) return { path: stripped.replace(/^\/+/, ""), search: "" };
  return {
    path: stripped.slice(0, q).replace(/^\/+/, ""),
    search: stripped.slice(q),
  };
}

async function writeCachedResponse(
  res: ServerResponse,
  cached: Response,
  hit: boolean,
): Promise<void> {
  res.statusCode = cached.status;
  cached.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });
  res.setHeader("X-Kolatra-Cache", hit ? "HIT" : "MISS");
  const buf = Buffer.from(await cached.arrayBuffer());
  res.end(buf);
}

/**
 * Vite plugin: replace http-proxy for `/api/blockfrost` with a fetch that
 * applies the shared TTL cache (immutable long; addr/list ~20s).
 */
export function blockfrostDevCachePlugin(upstream: ProxyTarget): Plugin {
  const cache = new InMemoryLruTtlCache({ maxEntries: 800 });
  const paceBucket: UpstreamTokenBucket = {
    tokens: DEFAULT_UPSTREAM_RPS,
    lastRefillMs: 0,
  };

  return {
    name: "kolatra-blockfrost-dev-cache",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/blockfrost")) {
          next();
          return;
        }
        try {
          const method = (req.method ?? "GET").toUpperCase();
          const { path, search } = proxyPathFromUrl(req.url);
          const cacheUrl = `http://vite.local/api/blockfrost/${path}${search}`;
          const cacheKey = new Request(cacheUrl, { method: "GET" });

          if (method === "GET" || method === "HEAD") {
            const hit = await cache.match(cacheKey);
            if (hit) {
              await writeCachedResponse(res, hit, true);
              return;
            }
          }

          let paced = consumeUpstreamToken(Date.now(), DEFAULT_UPSTREAM_RPS, paceBucket);
          if (!paced.allowed) {
            const waitMs = Math.min(250, paced.retryAfterMs);
            if (waitMs > 0) {
              await new Promise<void>((r) => setTimeout(r, waitMs));
              paced = consumeUpstreamToken(
                Date.now(),
                DEFAULT_UPSTREAM_RPS,
                paceBucket,
              );
            }
          }
          if (!paced.allowed) {
            res.statusCode = 429;
            res.setHeader(KOLATRA_LIMIT_HEADER, "proxy");
            res.setHeader("Retry-After", "1");
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end("Too Many Requests (proxy): upstream-pace");
            return;
          }

          const upstreamUrl = `${upstream.target.replace(/\/+$/, "")}/${path}${search}`;
          const headers = new Headers();
          for (const [key, value] of Object.entries(upstream.headers)) {
            headers.set(key, value);
          }
          if (req.headers.accept) headers.set("accept", String(req.headers.accept));
          if (!headers.has("accept")) headers.set("accept", "application/json");
          if (req.headers["content-type"]) {
            headers.set("content-type", String(req.headers["content-type"]));
          }

          const init: RequestInit = {
            method,
            headers,
            redirect: "manual",
          };
          if (method === "POST" || method === "PUT" || method === "PATCH") {
            init.body = await readRequestBody(req as IncomingMessage);
          }

          const upstreamRes = await fetch(upstreamUrl, init);
          const raw = await upstreamRes.arrayBuffer();
          const outHeaders = new Headers();
          upstreamRes.headers.forEach((value, key) => {
            const lower = key.toLowerCase();
            if (
              lower === "project_id" ||
              lower === "project-id" ||
              lower === "authorization" ||
              lower === "transfer-encoding"
            ) {
              return;
            }
            if (value.toLowerCase().includes("project_id")) return;
            outHeaders.set(key, value);
          });

          if (upstreamRes.status === 429) {
            outHeaders.set(KOLATRA_LIMIT_HEADER, "upstream");
            if (!outHeaders.has("Retry-After")) outHeaders.set("Retry-After", "1");
          }

          if (
            (method === "GET" || method === "HEAD") &&
            upstreamRes.status >= 200 &&
            upstreamRes.status < 300
          ) {
            const ttl = cacheTtlSecondsForGetPath(path);
            outHeaders.set(
              "Cache-Control",
              cacheControlForGetPath(path) ||
                `public, max-age=${ttl}${ttl >= CACHE_TTL_IMMUTABLE_SEC ? ", immutable" : ""}`,
            );
            outHeaders.set("X-Kolatra-Cache", "MISS");
          }

          let body: ArrayBuffer | string = raw;
          if (
            upstreamRes.status === 429 &&
            (outHeaders.get("content-type") ?? "").includes("text")
          ) {
            const text = new TextDecoder().decode(raw);
            body = /\(upstream\)/i.test(text)
              ? text
              : `Too Many Requests (upstream)\n${text}`;
          }

          const response = new Response(body, {
            status: upstreamRes.status,
            statusText: upstreamRes.statusText,
            headers: outHeaders,
          });

          if (
            (method === "GET" || method === "HEAD") &&
            upstreamRes.status >= 200 &&
            upstreamRes.status < 300
          ) {
            await cache.put(cacheKey, response.clone());
          }

          await writeCachedResponse(res, response, false);
        } catch (err) {
          next(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
  };
}
