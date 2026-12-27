import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authorizeWrite,
  ctEqual,
  isAllowedOrigin,
  safeIdent,
  safeRunId,
} from "../../src/http/security.ts";

describe("HTTP security primitives", () => {
  it("ctEqual compares strings accurately across lengths and positions", () => {
    assert.equal(ctEqual("", ""), true);
    assert.equal(ctEqual("secret-token", "secret-token"), true);
    assert.equal(ctEqual("secret-token", "tecret-token"), false);
    assert.equal(ctEqual("secret-token", "secret-tokeo"), false);
    assert.equal(ctEqual("abc", "abcd"), false);
  });

  it("safeIdent and safeRunId reject invalid or traversal inputs", () => {
    assert.equal(safeIdent("  role_1-ok ", 20, "fb"), "role_1-ok");
    assert.equal(safeIdent("", 20, "fb"), "fb");
    assert.equal(safeIdent("bad/id", 20, "fb"), "fb");
    assert.equal(safeIdent("too-long-value", 5, "fb"), "fb");

    assert.equal(safeRunId("20261227-120000"), true);
    assert.equal(safeRunId(""), false);
    assert.equal(safeRunId(".."), false);
    assert.equal(safeRunId("a/b"), false);
    assert.equal(safeRunId("a\\b"), false);
  });

  it("isAllowedOrigin isolates loopback origins to loopback requests and blocks injection", () => {
    const prodOrigin = "https://kakuin.example.workers.dev";
    const localOrigin = "http://127.0.0.1:8789";

    assert.equal(isAllowedOrigin(prodOrigin, prodOrigin), true);
    assert.equal(
      isAllowedOrigin("vscode-webview://abc.123-def", prodOrigin),
      true
    );
    assert.equal(isAllowedOrigin("http://localhost:3001", prodOrigin), false);
    assert.equal(isAllowedOrigin("http://127.0.0.1:8765", prodOrigin), false);

    assert.equal(isAllowedOrigin("http://localhost:3001", localOrigin), true);
    assert.equal(isAllowedOrigin("http://127.0.0.1:8765", localOrigin), true);

    assert.equal(
      isAllowedOrigin("http://localhost:80@evil.com", localOrigin),
      false
    );
    assert.equal(
      isAllowedOrigin("vscode-webview://bad/path", prodOrigin),
      false
    );
    assert.equal(isAllowedOrigin("https://evil.example", prodOrigin), false);
    assert.equal(isAllowedOrigin("not-a-url", prodOrigin), false);
  });

  it("authorizeWrite enforces fail-closed Bearer when token is configured and Origin on public hosts", () => {
    const prodUrl = new URL("https://kakuin.example.workers.dev/api/runs");
    const localUrl = new URL("http://127.0.0.1:8789/api/runs");

    // Token configured -> valid Bearer allowed
    const okBearer = authorizeWrite(
      new Request(prodUrl, { headers: { Authorization: "Bearer my-secret" } }),
      prodUrl,
      { KAKUIN_API_TOKEN: "my-secret" }
    );
    assert.deepEqual(okBearer, { ok: true, source: "bearer" });

    // Token configured -> X-Kakuin-UI: 1 WITHOUT Bearer MUST fail 401
    const uiBypassAttempt = authorizeWrite(
      new Request(prodUrl, {
        headers: { "X-Kakuin-UI": "1", Origin: prodUrl.origin },
      }),
      prodUrl,
      { KAKUIN_API_TOKEN: "my-secret" }
    );
    assert.equal(uiBypassAttempt.ok, false);
    if (!uiBypassAttempt.ok) assert.equal(uiBypassAttempt.status, 401);

    // Token configured -> wrong Bearer fails 401
    const badBearer = authorizeWrite(
      new Request(prodUrl, {
        headers: { Authorization: "Bearer wrong", "X-Kakuin-UI": "1" },
      }),
      prodUrl,
      { KAKUIN_API_TOKEN: "my-secret" }
    );
    assert.equal(badBearer.ok, false);
    if (!badBearer.ok) assert.equal(badBearer.status, 401);

    // Token NOT configured -> Authorization rejected 401
    const noTokenConfigured = authorizeWrite(
      new Request(prodUrl, { headers: { Authorization: "Bearer anything" } }),
      prodUrl,
      {}
    );
    assert.equal(noTokenConfigured.ok, false);
    if (!noTokenConfigured.ok) assert.equal(noTokenConfigured.status, 401);

    // Token NOT configured -> missing X-Kakuin-UI rejected 403
    const noHeader = authorizeWrite(new Request(prodUrl), prodUrl, {});
    assert.equal(noHeader.ok, false);
    if (!noHeader.ok) assert.equal(noHeader.status, 403);

    // Token NOT configured on public host -> missing Origin rejected 403
    const noOriginProd = authorizeWrite(
      new Request(prodUrl, { headers: { "X-Kakuin-UI": "1" } }),
      prodUrl,
      {}
    );
    assert.equal(noOriginProd.ok, false);
    if (!noOriginProd.ok) assert.equal(noOriginProd.status, 403);

    // Token NOT configured -> evil Origin rejected 403
    const evilOrigin = authorizeWrite(
      new Request(localUrl, {
        headers: { "X-Kakuin-UI": "1", Origin: "https://evil.example" },
      }),
      localUrl,
      {}
    );
    assert.equal(evilOrigin.ok, false);
    if (!evilOrigin.ok) assert.equal(evilOrigin.status, 403);

    // Token NOT configured on loopback -> allowed UI origin passes
    const okLocalUi = authorizeWrite(
      new Request(localUrl, {
        headers: { "X-Kakuin-UI": "1", Origin: "http://localhost:3001" },
      }),
      localUrl,
      {}
    );
    assert.deepEqual(okLocalUi, { ok: true, source: "ui" });
  });
});
