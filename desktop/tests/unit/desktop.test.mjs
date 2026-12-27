import assert from "node:assert/strict";
import { describe, it } from "node:test";
import helpers from "../../src/helpers.cjs";

const {
  isSafeExternalUrl,
  isValidCloudUrl,
  isValidBridgeMeta,
  isValidToken,
  isAllowedIdeCli,
  isAllowedView,
  isAllowedApiPath,
  sanitizeWorkspaces,
} = helpers;

describe("desktop security helpers", () => {
  it("allows only http/https external URLs", () => {
    assert.equal(
      isSafeExternalUrl("https://kakuin.nguyentnhuy2k5.workers.dev"),
      true
    );
    assert.equal(isSafeExternalUrl("http://127.0.0.1:8765/office"), true);
    assert.equal(isSafeExternalUrl("javascript:alert(1)"), false);
    assert.equal(isSafeExternalUrl("file:///etc/passwd"), false);
    assert.equal(isSafeExternalUrl("data:text/html,hi"), false);
  });

  it("allows https cloud URLs and loopback http for local dev only", () => {
    assert.equal(
      isValidCloudUrl("https://kakuin.nguyentnhuy2k5.workers.dev"),
      true
    );
    assert.equal(isValidCloudUrl("http://127.0.0.1:8787"), true);
    assert.equal(isValidCloudUrl("http://localhost:8787"), true);
    assert.equal(isValidCloudUrl("http://evil.example"), false);
    assert.equal(isValidCloudUrl("ftp://example.com"), false);
  });

  it("validates bridge discovery metadata strictly", () => {
    assert.equal(
      isValidBridgeMeta({
        protocol: "kakuin-bridge/1",
        host: "127.0.0.1",
        port: 8765,
      }),
      true
    );
    assert.equal(
      isValidBridgeMeta({
        protocol: "kakuin-bridge/1",
        host: "localhost",
        port: 54321,
      }),
      true
    );
    assert.equal(
      isValidBridgeMeta({ protocol: "other/1", host: "127.0.0.1", port: 8765 }),
      false
    );
    assert.equal(
      isValidBridgeMeta({
        protocol: "kakuin-bridge/1",
        host: "evil.com",
        port: 8765,
      }),
      false
    );
    assert.equal(
      isValidBridgeMeta({
        protocol: "kakuin-bridge/1",
        host: "127.0.0.1",
        port: 0,
      }),
      false
    );
    assert.equal(
      isValidBridgeMeta({
        protocol: "kakuin-bridge/1",
        host: "127.0.0.1",
        port: 70000,
      }),
      false
    );
  });

  it("validates 32-hex bearer token", () => {
    assert.equal(isValidToken("0123456789abcdef0123456789abcdef"), true);
    assert.equal(isValidToken("short"), false);
    assert.equal(isValidToken("0123456789ABCDEF0123456789ABCDEF"), false);
  });

  it("allowlists IDE CLI, views, and /api/ proxy paths", () => {
    assert.equal(isAllowedIdeCli("code"), true);
    assert.equal(isAllowedIdeCli("cursor"), true);
    assert.equal(isAllowedIdeCli("powershell"), false);
    assert.equal(isAllowedIdeCli("code && calc"), false);

    assert.equal(isAllowedView("connect"), true);
    assert.equal(isAllowedView("office"), true);
    assert.equal(isAllowedView("../etc"), false);

    assert.equal(isAllowedApiPath("/api/ide/connectors"), true);
    assert.equal(isAllowedApiPath("/api/../secret"), false);
    assert.equal(isAllowedApiPath("https://evil.example/api/x"), false);
    assert.equal(isAllowedApiPath("/office"), false);
  });

  it("sanitizes and deduplicates workspace paths", () => {
    const out = sanitizeWorkspaces([
      "  /repo/a  ",
      "/repo/a",
      "",
      "/repo/b\0bad",
      "/repo/c",
    ]);
    assert.deepEqual(out, ["/repo/a", "/repo/c"]);
  });
});
