import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(here, "../../src");

function readSrc(rel) {
  return fs.readFileSync(path.join(srcDir, rel), "utf8");
}

function importsOf(code) {
  const specs = [];
  const re = /from\s+["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(code)) !== null) specs.push(m[1]);
  return specs;
}

describe("Cloudflare Worker layer boundaries", () => {
  it("domain/engine.ts has zero internal or runtime imports", () => {
    const specs = importsOf(readSrc("domain/engine.ts"));
    assert.deepEqual(specs, []);
  });

  it("http/security.ts never imports infra/ or routes/", () => {
    const specs = importsOf(readSrc("http/security.ts"));
    for (const s of specs) {
      assert.ok(
        !s.includes("infra/"),
        `Forbidden import in http/security.ts: ${s}`
      );
      assert.ok(
        !s.includes("routes/"),
        `Forbidden import in http/security.ts: ${s}`
      );
    }
  });

  it("infra/store.ts never imports routes/", () => {
    const specs = importsOf(readSrc("infra/store.ts"));
    for (const s of specs) {
      assert.ok(
        !s.includes("routes/"),
        `Forbidden import in infra/store.ts: ${s}`
      );
    }
  });

  it("routes/reads.ts and routes/writes.ts never import each other", () => {
    for (const s of importsOf(readSrc("routes/reads.ts"))) {
      assert.ok(
        !s.includes("writes"),
        `reads.ts must not import writes.ts: ${s}`
      );
    }
    for (const s of importsOf(readSrc("routes/writes.ts"))) {
      assert.ok(
        !s.includes("reads"),
        `writes.ts must not import reads.ts: ${s}`
      );
    }
  });
});
