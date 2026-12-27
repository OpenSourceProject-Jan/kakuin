/**
 * Kakuin Cloudflare Worker — Thin Edge Entrypoint
 * Layers: env (L0) -> domain (L1) -> http (L1.5) -> infra (L2) -> routes (L3) -> index
 */
import type { Env } from "./env.ts";
import {
  authorizeWrite,
  handleOptions,
  jsonResp,
  withSecurityHeaders,
} from "./http/security.ts";
import { handleGetApi } from "./routes/reads.ts";
import { handleWriteApi } from "./routes/writes.ts";

export type { Env };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      const assetResp = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetResp, url.protocol === "https:");
    }

    const method = request.method.toUpperCase();
    if (method === "OPTIONS") {
      return handleOptions(request, url);
    }
    if (method === "GET") {
      return handleGetApi(request, env, url);
    }

    const auth = authorizeWrite(request, url, env);
    if (!auth.ok) {
      return jsonResp({ error: auth.error }, auth.status, request, url);
    }
    return handleWriteApi(request, env, url, auth.source);
  },
};
