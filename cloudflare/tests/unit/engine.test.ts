import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TIER_PLANS,
  VETO_ROLES,
  computeWaves,
  evalJevWithAnswers,
  evalTrace,
  evaluateScope,
  extractAcs,
  makeStamp,
  matchesScopePattern,
} from "../../src/domain/engine.ts";

describe("computeWaves", () => {
  it("computes sequential and parallel waves for low, standard, and high tiers", () => {
    assert.deepEqual(computeWaves(TIER_PLANS.low), [["T1"], ["T2"]]);
    assert.deepEqual(computeWaves(TIER_PLANS.standard), [
      ["T1"],
      ["T2", "T3"],
      ["T4"],
      ["T5"],
    ]);
    assert.deepEqual(computeWaves(TIER_PLANS.high), [
      ["T1"],
      ["T2", "T3"],
      ["T4", "T5"],
      ["T6"],
      ["T7"],
      ["T8"],
      ["T9"],
    ]);
  });

  it("returns empty array for empty plan and terminates safely on cycles", () => {
    assert.deepEqual(computeWaves([]), []);
    assert.deepEqual(
      computeWaves([
        { id: "A", role: "implementer", mode: "build", depends_on: ["B"] },
        { id: "B", role: "verifier", mode: "verify", depends_on: ["A"] },
      ]),
      []
    );
  });
});

describe("evalJevWithAnswers", () => {
  it("classifies EN and VI prompts into high, low, or handoff", () => {
    const highEn = evalJevWithAnswers(
      "Add webhook HMAC auth verification <= 200ms"
    );
    assert.equal(highEn.tier, "high");
    assert.equal(highEn.decisions["task.type"]?.answer, "feature");
    assert.equal(highEn.decisions["ambiguity.acceptance"]?.answer, "đủ");

    const highVi = evalJevWithAnswers("Sửa lỗi bảo mật đăng nhập mật khẩu");
    assert.equal(highVi.tier, "high");
    assert.equal(highVi.decisions["task.type"]?.answer, "bugfix");

    const low = evalJevWithAnswers("Fix typo in README docs");
    assert.equal(low.tier, "low");

    const amb = evalJevWithAnswers("Update dashboard layout");
    assert.equal(amb.tier, null);
    assert.equal(amb.active_tier, "standard");
    assert.ok(amb.handoff.some((q) => q.id === "risk.tier"));
  });

  it("applies user overrides, clears handoff, and derives veto roles", () => {
    const res = evalJevWithAnswers("Update dashboard layout", {
      "task.type": "refactor",
      "risk.tier": "high",
      "ambiguity.acceptance": "đủ",
    });
    assert.equal(res.tier, "high");
    assert.equal(res.handoff.length, 0);
    assert.deepEqual(res.veto_roles, ["reviewer", "security", "sre-release"]);
    assert.ok(res.checks.includes("sast"));

    const invalidTier = evalJevWithAnswers("Update colors", {
      "risk.tier": "ultra",
    });
    assert.equal(invalidTier.tier, null);
    assert.equal(invalidTier.active_tier, "standard");
  });
});

describe("extractAcs", () => {
  it("extracts AC IDs sorted numerically and deduplicated", () => {
    assert.deepEqual(
      extractAcs("AC-10 then AC-2, AC-1, repeat AC-2, invalid AC- and AC-foo"),
      ["AC-1", "AC-2", "AC-10"]
    );
    assert.deepEqual(extractAcs("no criteria"), []);
  });
});

describe("evalTrace", () => {
  it("marks run ok only when all ACs have test/log evidence and no veto", () => {
    const spec = "- AC-1: HMAC\n- AC-2: Constant time\n";

    const empty = evalTrace("No ACs", []);
    assert.equal(empty.ok, false);

    const partial = evalTrace(spec, [
      {
        task_id: "T5",
        role: "test-engineer",
        status: "pass",
        summary: "ok",
        evidence: [
          { ac: "AC-1", type: "test", ref: "tests/hmac.rs" },
          { ac: "AC-2", type: "note", ref: "memo" },
        ],
      },
    ]);
    assert.equal(partial.ok, false);
    assert.deepEqual(partial.missing, ["AC-2"]);
    assert.equal(partial.invalid.length, 1);

    const full = evalTrace(
      spec,
      [
        {
          task_id: "T5",
          role: "test-engineer",
          status: "pass",
          summary: "ok",
          evidence: [
            { ac: "AC-1", type: "test", ref: "tests/hmac.rs" },
            { ac: "AC-2", type: "log", ref: "ci.log" },
          ],
        },
      ],
      "run-1"
    );
    assert.equal(full.ok, true);
    assert.equal(full.run, "run-1");
    assert.deepEqual(full.missing, []);
  });

  it("ignores non-veto role vetoes in vetoed list and blocks veto roles", () => {
    assert.ok(VETO_ROLES.has("security"));
    assert.ok(VETO_ROLES.has("reviewer"));
    assert.ok(VETO_ROLES.has("sre-release"));
    assert.ok(!VETO_ROLES.has("implementer"));

    const spec = "- AC-1: secure\n";
    const nonVeto = evalTrace(spec, [
      {
        task_id: "T4",
        role: "implementer",
        status: "veto",
        summary: "unauthorized",
        evidence: [],
      },
      {
        task_id: "T5",
        role: "test-engineer",
        status: "pass",
        summary: "covered",
        evidence: [{ ac: "AC-1", type: "test", ref: "t.rs" }],
      },
    ]);
    assert.deepEqual(nonVeto.vetoed, []);
    assert.equal(nonVeto.ok, true);

    const realVeto = evalTrace(spec, [
      {
        task_id: "T2",
        role: "security",
        status: "veto",
        summary: "timing leak",
        evidence: [],
      },
    ]);
    assert.deepEqual(realVeto.vetoed, ["security:T2"]);
    assert.equal(realVeto.ok, false);
  });
});

describe("makeStamp", () => {
  it("returns UTC YYYYMMDD-HHMMSS format", () => {
    assert.match(makeStamp(), /^\d{8}-\d{6}$/);
  });
});

describe("Spec Scope Guard", () => {
  it("matches glob, prefix, and exact patterns and flags violations", () => {
    assert.equal(matchesScopePattern("src/domain/engine.ts", "src/**"), true);
    assert.equal(
      matchesScopePattern("src/domain/engine.ts", "src/*.ts"),
      false
    );
    assert.equal(matchesScopePattern("src/index.ts", "src/*.ts"), true);
    assert.equal(matchesScopePattern(".env.local", ".env*"), true);

    const res = evaluateScope(
      [".team/events.ndjson", "src/index.ts", "src/secret.env", "README.md"],
      ["src/**"],
      ["**/*.env"]
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, "fail");
    assert.deepEqual(res.in_scope, ["src/index.ts"]);
    assert.equal(res.violations.length, 2);
    assert.equal(res.violations[0].reason, "forbidden");
    assert.equal(res.violations[1].reason, "out_of_scope");
  });
});
