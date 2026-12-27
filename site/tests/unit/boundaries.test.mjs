import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, "../..");

function walkCode(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCode(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function importsOf(filePath) {
  const code = fs.readFileSync(filePath, "utf8");
  const specs = [];
  const re = /from\s+["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(code)) !== null) specs.push(m[1]);
  return specs;
}

describe("Frontend layer boundaries", () => {
  it("site/lib/** never imports from components/ or app/", () => {
    for (const f of walkCode(path.join(siteDir, "lib"))) {
      for (const s of importsOf(f)) {
        assert.ok(!s.startsWith("@/components/"), `${f} must not import ${s}`);
        assert.ok(!s.startsWith("@/app/"), `${f} must not import ${s}`);
      }
    }
  });

  it("site/lib/content/** and site/lib/engine/** stay pure (no kakuinApi or React)", () => {
    for (const sub of ["lib/content", "lib/engine"]) {
      for (const f of walkCode(path.join(siteDir, sub))) {
        for (const s of importsOf(f)) {
          assert.ok(!s.includes("kakuinApi"), `${f} must not import ${s}`);
          assert.ok(
            s !== "react" && !s.startsWith("react/"),
            `${f} must not import ${s}`
          );
        }
      }
    }
  });

  it("site/components/ui/** never imports from app/", () => {
    for (const f of walkCode(path.join(siteDir, "components/ui"))) {
      for (const s of importsOf(f)) {
        assert.ok(!s.startsWith("@/app/"), `${f} must not import ${s}`);
      }
    }
  });
});
