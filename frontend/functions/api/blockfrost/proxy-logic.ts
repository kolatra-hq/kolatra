/**
 * Pure Blockfrost-compatible proxy helpers for the Cloudflare Pages Function.
 * Kept free of CF runtime types so Vitest can cover allowlisting and headers.
 *
 * Upstream preference:
 *   1. DEMETER_API_KEY → https://<key>.cardano-<network>.blockfrost-m1.demeter.run/api/v0
 *   2. BLOCKFROST_PROJECT_ID → https://cardano-<network>.blockfrost.io/api/v0 (+ project_id header)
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

export type UpstreamKind = "demeter" | "blockfrost";

export type UpstreamConfig = {
  kind: UpstreamKind;
  network: CardanoNetwork;
  /** Secret to scrub from responses (Demeter key or Blockfrost project id). */
  secret: string;
  baseUrl: string;
  /** Extra upstream request headers (Blockfrost project_id). */
  headers: Record<string, string>;
};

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
 * Resolve network from explicit env, else from a Blockfrost project id prefix
 * (Mesh convention: first 7 chars for preview/preprod/mainnet).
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
    "Cannot resolve Cardano network; set BLOCKFROST_NETWORK or VITE_CARDANO_NETWORK (or use a Blockfrost project id prefixed with preview|preprod|mainnet).",
  );
}

/** Demeter Blockfrost-compatible base URL (key in hostname). */
export function demeterBaseUrl(network: CardanoNetwork, apiKey: string): string {
  return `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;
}

/** Public blockfrost.io base URL (auth via project_id header). */
export function blockfrostBaseUrl(network: CardanoNetwork): string {
  return `https://cardano-${network}.blockfrost.io/api/v0`;
}

/**
 * Prefer DEMETER_API_KEY; fall back to BLOCKFROST_PROJECT_ID.
 * Returns null when neither secret is configured.
 */
export function resolveUpstream(env: ProxyEnv): UpstreamConfig | null {
  const explicit = env.BLOCKFROST_NETWORK ?? env.VITE_CARDANO_NETWORK;
  const demeterKey = (env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    // Demeter keys have no network prefix; default preprod when unset.
    const network = resolveBlockfrostNetwork(
      "",
      (explicit ?? "").trim() || "preprod",
    );
    return {
      kind: "demeter",
      network,
      secret: demeterKey,
      baseUrl: demeterBaseUrl(network, demeterKey),
      headers: {},
    };
  }

  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (projectId) {
    const network = resolveBlockfrostNetwork(projectId, explicit);
    return {
      kind: "blockfrost",
      network,
      secret: projectId,
      baseUrl: blockfrostBaseUrl(network),
      headers: { project_id: projectId },
    };
  }

  return null;
}

export function buildUpstreamUrl(
  baseUrl: string,
  path: string,
  search: string,
): string {
  const cleaned = path.replace(/^\/+/, "");
  const base = `${baseUrl.replace(/\/+$/, "")}/${cleaned}`;
  return search ? `${base}${search}` : base;
}

/** Forward safe headers; inject upstream auth headers; drop client secrets. */
export function buildUpstreamHeaders(
  requestHeaders: Headers,
  extra: Record<string, string> = {},
): Headers {
  const out = new Headers();
  requestHeaders.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    out.set(key, value);
  });
  for (const [key, value] of Object.entries(extra)) {
    out.set(key, value);
  }
  if (!out.has("accept")) out.set("accept", "application/json");
  return out;
}

/** Copy upstream response headers, never leaking secrets. */
export function buildClientResponseHeaders(
  upstream: Headers,
  secret = "",
): Headers {
  const out = new Headers();
  upstream.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    if (value.toLowerCase().includes("project_id")) return;
    if (secret && value.includes(secret)) return;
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

/** Ensure error bodies never echo secrets (Demeter key or Blockfrost project id). */
export function sanitizeErrorBody(body: string, secret: string): string {
  if (!secret) return body;
  return body.split(secret).join("[redacted]");
}

export type ProxyEnv = {
  DEMETER_API_KEY?: string;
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

  let upstreamConfig: UpstreamConfig;
  try {
    const resolved = resolveUpstream(env);
    if (!resolved) {
      return new Response(
        "Blockfrost proxy is not configured (set DEMETER_API_KEY or BLOCKFROST_PROJECT_ID)",
        { status: 500 },
      );
    }
    upstreamConfig = resolved;
  } catch (err) {
    return new Response(
      err instanceof Error ? err.message : "Invalid Cardano network",
      { status: 500 },
    );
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

  const incoming = new URL(request.url);
  const upstreamUrl = buildUpstreamUrl(
    upstreamConfig.baseUrl,
    path,
    incoming.search,
  );
  const upstreamHeaders = buildUpstreamHeaders(
    request.headers,
    upstreamConfig.headers,
  );

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
    redirect: "manual",
  };
  if (method === "POST") {
    init.body = await request.arrayBuffer();
  }

  const upstream = await fetchImpl(upstreamUrl, init);
  const clientHeaders = buildClientResponseHeaders(
    upstream.headers,
    upstreamConfig.secret,
  );
  sameOriginCorsHeaders(request).forEach((value, key) => {
    clientHeaders.set(key, value);
  });

  const raw = await upstream.arrayBuffer();
  const contentType = upstream.headers.get("content-type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const text = new TextDecoder().decode(raw);
    const scrubbed = sanitizeErrorBody(text, upstreamConfig.secret);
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
