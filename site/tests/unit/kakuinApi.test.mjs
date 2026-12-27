import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiRequest, resolveApiBaseUrl } from "../../lib/kakuinApi.ts";

const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;
const originalEnvUrl = process.env.NEXT_PUBLIC_KAKUIN_API_URL;

function mockWindow({
  hostname = "127.0.0.1",
  port = "8765",
  savedUrl = null,
  apiToken = null,
} = {}) {
  const store = new Map();
  if (savedUrl !== null) store.set("kakuin_api_url", savedUrl);
  if (apiToken !== null) store.set("kakuin_api_token", apiToken);
  globalThis.window = {
    location: { hostname, port },
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_KAKUIN_API_URL;
});

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  globalThis.fetch = originalFetch;
  if (originalEnvUrl === undefined)
    delete process.env.NEXT_PUBLIC_KAKUIN_API_URL;
  else process.env.NEXT_PUBLIC_KAKUIN_API_URL = originalEnvUrl;
});

describe("resolveApiBaseUrl", () => {
  it("returns empty string in SSR when window is undefined", () => {
    delete globalThis.window;
    assert.equal(resolveApiBaseUrl(), "");
  });

  it("prefers NEXT_PUBLIC_KAKUIN_API_URL and trims trailing slashes", () => {
    mockWindow({
      hostname: "example.com",
      port: "443",
      savedUrl: "http://saved:9999/",
    });
    process.env.NEXT_PUBLIC_KAKUIN_API_URL = "https://api.kakuin.dev///";
    assert.equal(resolveApiBaseUrl(), "https://api.kakuin.dev");
  });

  it("uses localStorage override when env var is absent", () => {
    mockWindow({
      hostname: "example.com",
      port: "443",
      savedUrl: "http://127.0.0.1:9000/",
    });
    assert.equal(resolveApiBaseUrl(), "http://127.0.0.1:9000");
  });

  it("maps Next.js dev server on localhost:3001 to Rust backend on 127.0.0.1:8765", () => {
    mockWindow({ hostname: "localhost", port: "3001" });
    assert.equal(resolveApiBaseUrl(), "http://127.0.0.1:8765");
  });

  it("uses same-origin empty baseUrl on embedded server port 8765", () => {
    mockWindow({ hostname: "127.0.0.1", port: "8765" });
    assert.equal(resolveApiBaseUrl(), "");
  });
});

describe("apiRequest", () => {
  it("omits X-Kakuin-UI on GET and parses 200 JSON responses", async () => {
    mockWindow();
    let seenInit;
    globalThis.fetch = async (url, init) => {
      seenInit = { url, init };
      return new Response(JSON.stringify({ ok: true, version: "0.2.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await apiRequest("/api/health");
    assert.equal(res.ok, true);
    assert.equal(res.status, 200);
    assert.equal(res.data.version, "0.2.0");
    assert.equal(seenInit.init.headers["X-Kakuin-UI"], undefined);
  });

  it("sets Content-Type and X-Kakuin-UI headers on POST and extracts 409 error", async () => {
    mockWindow();
    let seenInit;
    globalThis.fetch = async (url, init) => {
      seenInit = { url, init };
      return new Response(
        JSON.stringify({ error: "Maker != Checker violation" }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        }
      );
    };

    const res = await apiRequest("/api/runs/r1/verdicts", {
      method: "POST",
      body: { status: "veto" },
      baseUrl: "http://127.0.0.1:8765",
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.equal(res.error, "Maker != Checker violation");
    assert.equal(seenInit.url, "http://127.0.0.1:8765/api/runs/r1/verdicts");
    assert.equal(seenInit.init.headers["X-Kakuin-UI"], "1");
    assert.equal(seenInit.init.headers["Authorization"], undefined);
    assert.equal(seenInit.init.headers["Content-Type"], "application/json");
    assert.equal(seenInit.init.body, JSON.stringify({ status: "veto" }));
  });

  it("attaches Authorization Bearer header on writes when kakuin_api_token is set", async () => {
    mockWindow({ apiToken: "edge-token-123" });
    let seenInit;
    globalThis.fetch = async (_url, init) => {
      seenInit = init;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await apiRequest("/api/runs", {
      method: "POST",
      body: { task: "demo" },
    });
    assert.equal(res.ok, true);
    assert.equal(seenInit.headers["Authorization"], "Bearer edge-token-123");
  });

  it("returns status 0 with error message when fetch rejects", async () => {
    mockWindow();
    globalThis.fetch = async () => {
      throw new Error("ECONNREFUSED");
    };

    const res = await apiRequest("/api/health");
    assert.equal(res.ok, false);
    assert.equal(res.status, 0);
    assert.equal(res.error, "ECONNREFUSED");
  });
});
