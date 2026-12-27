/** L1.5 HTTP security primitives: validation, constant-time auth, CORS, security headers, JSON responses. */
import type { Env } from "../env.ts";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export function safeIdent(
  val: unknown,
  maxLen: number,
  fallback: string
): string {
  const s = typeof val === "string" ? val.trim() : "";
  if (!s || s.length > maxLen || !/^[a-zA-Z0-9_-]+$/.test(s)) return fallback;
  return s;
}

export function safeRunId(id: string): boolean {
  return (
    Boolean(id) && !id.includes("..") && !id.includes("/") && !id.includes("\\")
  );
}

export function ctEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ba.length ^ bb.length;
  const max = Math.max(ba.length, bb.length);
  for (let i = 0; i < max; i++) {
    diff |= (i < ba.length ? ba[i] : 0) ^ (i < bb.length ? bb[i] : 0);
  }
  return diff === 0;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost";
}

function isLoopbackOriginUrl(raw: string): boolean {
  if (!raw || /[\s\x00-\x1f@?#\\]/.test(raw)) return false;
  try {
    const u = new URL(raw);
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      isLoopbackHost(u.hostname)
    );
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string, reqOrigin: string): boolean {
  if (!origin || /[\s\x00-\x1f@?#\\]/.test(origin)) return false;
  if (origin === reqOrigin) return true;
  if (/^vscode-webview:\/\/[a-zA-Z0-9._-]{1,128}$/.test(origin)) return true;
  // Permit cross-port loopback origins only when the target Worker itself is running on loopback.
  if (isLoopbackOriginUrl(reqOrigin) && isLoopbackOriginUrl(origin))
    return true;
  return false;
}

export function corsHeaders(
  request: Request,
  url: URL
): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedOrigin(origin, url.origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
  };
}

export function withSecurityHeaders(
  resp: Response,
  isHttps: boolean
): Response {
  const headers = new Headers(resp.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  if (isHttps) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers,
  });
}

export function jsonResp(
  data: unknown,
  status: number,
  request: Request,
  url: URL
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      ...SECURITY_HEADERS,
      ...(url.protocol === "https:"
        ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" }
        : {}),
      ...corsHeaders(request, url),
    },
  });
}

export function handleOptions(request: Request, url: URL): Response {
  const origin = request.headers.get("origin");
  if (origin && !isAllowedOrigin(origin, url.origin)) {
    return new Response("forbidden origin", {
      status: 403,
      headers: SECURITY_HEADERS,
    });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...SECURITY_HEADERS,
      ...corsHeaders(request, url),
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Kakuin-UI, Last-Event-ID",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Max-Age": "600",
    },
  });
}

export function authorizeWrite(
  request: Request,
  url: URL,
  env: Pick<Env, "KAKUIN_API_TOKEN">
):
  | { ok: true; source: "bearer" | "ui" }
  | { ok: false; status: number; error: string } {
  const auth = request.headers.get("authorization");
  const configuredToken = env.KAKUIN_API_TOKEN?.trim() || "";

  // Fail-closed: whenever KAKUIN_API_TOKEN is configured, every write MUST present a valid Bearer token.
  if (configuredToken) {
    const m = auth?.match(/^Bearer\s+(.+)$/i);
    if (m && ctEqual(m[1].trim(), configuredToken)) {
      return { ok: true, source: "bearer" };
    }
    return { ok: false, status: 401, error: "valid Bearer token required" };
  }

  if (auth) {
    return {
      ok: false,
      status: 401,
      error: "KAKUIN_API_TOKEN secret is not configured on Worker",
    };
  }

  if (request.headers.get("x-kakuin-ui") !== "1") {
    return { ok: false, status: 403, error: "missing X-Kakuin-UI header" };
  }
  const origin = request.headers.get("origin");
  if (!origin && !isLoopbackHost(url.hostname)) {
    return { ok: false, status: 403, error: "missing Origin header" };
  }
  if (origin && !isAllowedOrigin(origin, url.origin)) {
    return { ok: false, status: 403, error: "forbidden origin" };
  }
  return { ok: true, source: "ui" };
}
