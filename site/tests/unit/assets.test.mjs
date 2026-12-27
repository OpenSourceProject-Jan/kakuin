import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, "../..");
const repoDir = path.resolve(siteDir, "..");

function assertValidWebp(filePath) {
  assert.ok(fs.existsSync(filePath), `Missing WebP asset: ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length > 16, `WebP asset too small: ${filePath}`);
  assert.equal(
    buf.subarray(0, 4).toString("ascii"),
    "RIFF",
    `Not RIFF: ${filePath}`
  );
  assert.equal(
    buf.subarray(8, 12).toString("ascii"),
    "WEBP",
    `Not WEBP: ${filePath}`
  );
}

describe("Agent sprite & static export asset integrity", () => {
  it("has valid animated WebP sprites in public/ and out/ for all 14 roles", () => {
    const rolesCfg = JSON.parse(
      fs.readFileSync(path.join(repoDir, "data/config/roles.json"), "utf8")
    );
    const coreIds = Object.keys(rolesCfg.roles || {});
    const expIds = Object.keys(rolesCfg.experimental || {});
    const allIds = [...coreIds, ...expIds];

    assert.equal(coreIds.length, 8);
    assert.equal(expIds.length, 6);
    assert.equal(allIds.length, 14);

    for (const id of allIds) {
      assertValidWebp(path.join(siteDir, "public/avatars", `${id}.webp`));
      assertValidWebp(path.join(siteDir, "out/avatars", `${id}.webp`));
    }
  });

  it("exports all primary static workbench routes into site/out/", () => {
    for (const route of [
      "index.html",
      "office/index.html",
      "triage/index.html",
      "gates/index.html",
      "roles/index.html",
      "setup/index.html",
    ]) {
      const target = path.join(siteDir, "out", route);
      assert.ok(fs.existsSync(target), `Missing exported route: ${target}`);
    }
  });
});
