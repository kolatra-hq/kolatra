/**
 * Pure Blockfrost proxy helpers for the Cloudflare Pages Function.
 * Kept free of CF runtime types so Vitest can cover allowlisting and headers.
 */

export type CardanoNetwork = "preview" | "preprod" | "mainnet";

/** Mesh BlockfrostProvider paths used by the Kolatra dApp (GET). */
export const ALLOWED_GET_PREFIXES = [
  "addresses/",
  "accounts/",
  "assets/",
  "blocks/",
  "epochs/",
  "txs/",
  "transactions/",
  "scripts/",
  "genesis/",
  "network/",
  "pools/",
  "metadata/",
] as const;

/** Mesh BlockfrostProvider paths used by the Kolatra dApp (POST). */
export const ALLOWED_POST_PREFIXES = [
  "tx/submit",
  "utils/txs/evaluate",
] as const;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

/** Headers that must never leave the proxy (request or response). */
const SENSITIVE_HEADER_NAMES = new Set([
  "project_id",
  "project-id",
  "authorization",
]);

export function normalizeProxyPath(pathSegments: string | string[] | undefined): string {
  const parts = Array.isArray(pathSegments)
    ? pathSegments
    : pathSegments
      ? [pathSegments]
      : [];
  return parts
    .map((p) => p.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/");
}

export function isPathAllowed(
  method: string,
  path: string,
): boolean {
  const cleaned = path.replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..")) return false;
  const upper = method.toUpperCase();
  if (upper === "GET" || upper === "HEAD") {
    return ALLOWED_GET_PREFIXES.some(
      (prefix) => cleaned === prefix.slice(0, -1) || cleaned.startsWith(prefix),
    );
  }
  if (upper === "POST") {
    // Exact match or a true subpath (`prefix/…`). Do not use bare
    // startsWith(prefix): that would allow `tx/submitfoo`.
    return ALLOWED_POST_PREFIXES.some(
      (prefix) => cleaned === prefix || cleaned.startsWith(`${prefix}/`),
    );
  }
  return false;
}

/**
 * Derive Blockfrost network slug from a project id (Mesh convention: first 7 chars
 * for preview/preprod/mainnet) or an explicit network override.
 */
export function resolveBlockfrostNetwork(
  projectId: string,
  explicit?: string | null,
): CardanoNetwork {
  const fromEnv = (explicit ?? "").trim().toLowerCase();
  if (fromEnv === "preview" || fromEnv === "preprod" || fromEnv === "mainnet") {
    return fromEnv;
  }
  const prefix = projectId.slice(0, 7).toLowerCase();
  if (prefix === "preview" || prefix === "preprod" || prefix === "mainnet") {
    return prefix;
  }
  throw new Error(
    "Cannot resolve Blockfrost network from BLOCKFROST_PROJECT_ID; set BLOCKFROST_NETWORK or VITE_CARDANO_NETWORK.",
  );
}

export function buildUpstreamUrl(
  network: CardanoNetwork,
  path: string,
  search: string,
): string {
  const cleaned = path.replace(/^\/+/, "");
  const base = `https://cardano-${network}.blockfrost.io/api/v0/${cleaned}`;
  return search ? `${base}${search}` : base;
}

/** Inject project_id; drop any client-supplied project_id / Authorization. */
export function buildUpstreamHeaders(
  requestHeaders: Headers,
  projectId: string,
): Headers {
  const out = new Headers();
  requestHeaders.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    out.set(key, value);
  });
  out.set("project_id", projectId);
  if (!out.has("accept")) out.set("accept", "application/json");
  return out;
}

/** Copy upstream response headers, never leaking the project id. */
export function buildClientResponseHeaders(upstream: Headers): Headers {
  const out = new Headers();
  upstream.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    if (value.toLowerCase().includes("project_id")) return;
    out.set(key, value);
  });
  return out;
}

/**
 * Same-origin CORS: allow only when Origin matches this deployment's origin.
 * Requests with no Origin (same-origin navigations / non-CORS) are allowed.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function sameOriginCorsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (origin && isSameOriginRequest(request)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept",
    );
  }
  return headers;
}

/** Ensure error bodies never echo the project id. */
export function sanitizeErrorBody(body: string, projectId: string): string {
  if (!projectId) return body;
  return body.split(projectId).join("[redacted]");
}

export type ProxyEnv = {
  BLOCKFROST_PROJECT_ID?: string;
  BLOCKFROST_NETWORK?: string;
  VITE_CARDANO_NETWORK?: string;
};

export async function proxyBlockfrostRequest(
  request: Request,
  pathSegments: string | string[] | undefined,
  env: ProxyEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return new Response("Cross-origin requests are not allowed", { status: 403 });
  }

  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (!projectId) {
    return new Response("Blockfrost is not configured", { status: 500 });
  }

  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: sameOriginCorsHeaders(request),
    });
  }

  const path = normalizeProxyPath(pathSegments);
  if (!isPathAllowed(method, path)) {
    return new Response("Path not allowed", { status: 403 });
  }

  let network: CardanoNetwork;
  try {
    network = resolveBlockfrostNetwork(
      projectId,
      env.BLOCKFROST_NETWORK ?? env.VITE_CARDANO_NETWORK,
    );
  } catch (err) {
    return new Response(
      err instanceof Error ? err.message : "Invalid Blockfrost network",
      { status: 500 },
    );
  }

  const incoming = new URL(request.url);
  const upstreamUrl = buildUpstreamUrl(network, path, incoming.search);
  const upstreamHeaders = buildUpstreamHeaders(request.headers, projectId);

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
    redirect: "manual",
  };
  if (method === "POST") {
    init.body = await request.arrayBuffer();
  }

  const upstream = await fetchImpl(upstreamUrl, init);
  const clientHeaders = buildClientResponseHeaders(upstream.headers);
  sameOriginCorsHeaders(request).forEach((value, key) => {
    clientHeaders.set(key, value);
  });

  const raw = await upstream.arrayBuffer();
  // If upstream returned text errors, scrub any accidental key echo.
  const contentType = upstream.headers.get("content-type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const text = new TextDecoder().decode(raw);
    const scrubbed = sanitizeErrorBody(text, projectId);
    return new Response(scrubbed, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: clientHeaders,
    });
  }

  return new Response(raw, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: clientHeaders,
  });
}
