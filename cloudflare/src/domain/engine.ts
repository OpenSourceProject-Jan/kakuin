/** Deterministic Kakuin core engine ported for Cloudflare Workers (100% contract parity with src/engine.rs). */

export type Tier = "low" | "standard" | "high";
export type CheckKey = "build" | "lint" | "test" | "coverage" | "sast" | "sca";
export type VerdictStatus = "pass" | "fail" | "veto" | "needs_info";
export type EvidenceType = "test" | "log" | "note";

export interface PlanTask {
  id: string;
  role: string;
  mode: string;
  depends_on: string[];
}

export interface VerdictEvidence {
  ac: string;
  type: EvidenceType;
  ref: string;
}

export interface VerdictRecord {
  task_id: string;
  role: string;
  status: VerdictStatus;
  summary: string;
  evidence: VerdictEvidence[];
  created_at?: number;
}

export const MAX_REWORK = 2;

export const ALLOWED_CHECKS: CheckKey[] = [
  "build",
  "lint",
  "test",
  "coverage",
  "sast",
  "sca",
];

export const TIER_CHECKS: Record<Tier, CheckKey[]> = {
  low: ["build", "test"],
  standard: ["build", "lint", "test", "coverage"],
  high: ["build", "lint", "test", "coverage", "sast", "sca"],
};

export const TIER_PLANS: Record<Tier, PlanTask[]> = {
  low: [
    { id: "T1", role: "implementer", mode: "small-change", depends_on: [] },
    { id: "T2", role: "verifier", mode: "verify", depends_on: ["T1"] },
  ],
  standard: [
    { id: "T1", role: "architect", mode: "light-design", depends_on: [] },
    { id: "T2", role: "implementer", mode: "build", depends_on: ["T1"] },
    { id: "T3", role: "test-engineer", mode: "from-spec", depends_on: ["T1"] },
    { id: "T4", role: "verifier", mode: "verify", depends_on: ["T2", "T3"] },
    { id: "T5", role: "reviewer", mode: "code-review", depends_on: ["T4"] },
  ],
  high: [
    { id: "T1", role: "architect", mode: "full-design", depends_on: [] },
    { id: "T2", role: "security", mode: "design-review", depends_on: ["T1"] },
    {
      id: "T3",
      role: "sre-release",
      mode: "design-review",
      depends_on: ["T1"],
    },
    { id: "T4", role: "implementer", mode: "build", depends_on: ["T2", "T3"] },
    {
      id: "T5",
      role: "test-engineer",
      mode: "from-spec",
      depends_on: ["T2", "T3"],
    },
    { id: "T6", role: "verifier", mode: "verify", depends_on: ["T4", "T5"] },
    { id: "T7", role: "security", mode: "verify", depends_on: ["T6"] },
    {
      id: "T8",
      role: "reviewer",
      mode: "code-review",
      depends_on: ["T6", "T7"],
    },
    { id: "T9", role: "sre-release", mode: "prr", depends_on: ["T8"] },
  ],
};

export const CORE_ROLES: {
  id: string;
  model: "pro" | "flash";
  veto: boolean;
  prompt: string;
}[] = [
  {
    id: "requirements",
    model: "pro",
    veto: false,
    prompt: "roles/requirements.md",
  },
  { id: "architect", model: "pro", veto: false, prompt: "roles/architect.md" },
  {
    id: "implementer",
    model: "flash",
    veto: false,
    prompt: "roles/implementer.md",
  },
  {
    id: "test-engineer",
    model: "flash",
    veto: false,
    prompt: "roles/test-engineer.md",
  },
  { id: "verifier", model: "flash", veto: false, prompt: "roles/verifier.md" },
  { id: "reviewer", model: "pro", veto: true, prompt: "roles/reviewer.md" },
  { id: "security", model: "pro", veto: true, prompt: "roles/security.md" },
  {
    id: "sre-release",
    model: "flash",
    veto: true,
    prompt: "roles/sre-release.md",
  },
];

export const EXPERIMENTAL_ROLES: {
  id: string;
  model: "pro" | "flash" | "flash_lite";
  veto: boolean;
  prompt: string;
}[] = [
  {
    id: "red-team",
    model: "pro",
    veto: false,
    prompt: "roles/experimental/red-team.md",
  },
  {
    id: "privacy-audit",
    model: "flash_lite",
    veto: false,
    prompt: "roles/experimental/privacy-audit.md",
  },
  {
    id: "perf-chaos",
    model: "flash",
    veto: false,
    prompt: "roles/experimental/perf-chaos.md",
  },
  {
    id: "infrasec",
    model: "flash",
    veto: false,
    prompt: "roles/experimental/infrasec.md",
  },
  {
    id: "client-sdk",
    model: "flash",
    veto: false,
    prompt: "roles/experimental/client-sdk.md",
  },
  {
    id: "posix-qa",
    model: "flash_lite",
    veto: false,
    prompt: "roles/experimental/posix-qa.md",
  },
];

export const VETO_ROLES = new Set(["reviewer", "security", "sre-release"]);

export function computeWaves(plan: PlanTask[]): string[][] {
  const remaining = [...plan];
  const done = new Set<string>();
  const out: string[][] = [];
  while (remaining.length > 0) {
    const ready = remaining.filter((t) =>
      t.depends_on.every((d) => done.has(d))
    );
    if (ready.length === 0) break;
    const ids = ready.map((t) => t.id);
    ids.forEach((id) => done.add(id));
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (ids.includes(remaining[i].id)) remaining.splice(i, 1);
    }
    out.push(ids);
  }
  return out;
}

function hasAny(text: string, words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

const JEV_QUESTIONS = [
  {
    id: "task.type",
    group: "classify",
    question: "Loại công việc chính của yêu cầu là gì?",
    options: ["feature", "bugfix", "refactor", "infra", "investigate"],
  },
  {
    id: "risk.tier",
    group: "classify",
    question: "Mức rủi ro (tier) của thay đổi này?",
    options: ["low", "standard", "high"],
  },
  {
    id: "acceptance",
    group: "ambiguity",
    question: "Yêu cầu đã có tiêu chí chấp nhận (AC) đo được chưa?",
    options: ["đủ", "thiếu", "mâu thuẫn"],
  },
];

export function evalJevWithAnswers(
  task: string,
  answers: Record<string, string> = {}
) {
  const t = task.toLowerCase();
  const decisions: Record<string, { answer: string; source: string }> = {};
  const handoff: { id: string; question: string; options: string[] }[] = [];
  const ambiguous: { dim: string }[] = [];

  for (const q of JEV_QUESTIONS) {
    let ans: string | null = null;
    if (q.id === "task.type") {
      if (hasAny(t, ["bug", "lỗi", "fix"])) ans = "bugfix";
      else if (hasAny(t, ["refactor", "tái cấu trúc"])) ans = "refactor";
      else if (
        hasAny(t, [
          "terraform",
          "k8s",
          "kubernetes",
          "hạ tầng",
          "ci/cd",
          "deploy",
        ])
      )
        ans = "infra";
      else if (hasAny(t, ["điều tra", "tìm hiểu", "nghiên cứu", "investigate"]))
        ans = "investigate";
      else if (
        hasAny(t, [
          "thêm",
          "xây dựng",
          "tạo",
          "implement",
          "tính năng",
          "feature",
          "build",
          "add",
        ])
      )
        ans = "feature";
    } else if (q.id === "risk.tier") {
      if (
        hasAny(t, [
          "auth",
          "password",
          "mật khẩu",
          "payment",
          "thanh toán",
          "pii",
          "dữ liệu cá nhân",
          "token",
          "public api",
          "production",
          "hạ tầng",
          "terraform",
          "kubernetes",
          "bảo mật",
          "login",
          "đăng nhập",
          "secret",
          "mã hóa",
          "hmac",
        ])
      ) {
        ans = "high";
      } else if (
        hasAny(t, [
          "typo",
          "readme",
          "tài liệu",
          "comment",
          "đổi tên",
          "chính tả",
          "docs",
        ])
      ) {
        ans = "low";
      }
    } else if (q.id === "acceptance") {
      if (
        hasAny(t, ["tiêu chí", "acceptance", "phải ", "must", "<=", ">="]) ||
        (/\d/.test(t) && hasAny(t, ["ms", "%", "rps", "giây"]))
      ) {
        ans = "đủ";
      }
    }

    const key = q.group === "ambiguity" ? `ambiguity.${q.id}` : q.id;
    const override =
      typeof answers[key] === "string" ? answers[key].trim() : "";
    if (override) {
      decisions[key] = { answer: override, source: "user" };
      if (q.group === "ambiguity" && override !== "đủ")
        ambiguous.push({ dim: q.id });
    } else if (ans) {
      decisions[key] = { answer: ans, source: "heuristic" };
      if (q.group === "ambiguity" && ans !== "đủ")
        ambiguous.push({ dim: q.id });
    } else {
      handoff.push({ id: key, question: q.question, options: q.options });
    }
  }

  for (const [k, v] of Object.entries(answers)) {
    if (typeof v === "string" && v.trim()) {
      decisions[k] = { answer: v.trim(), source: "user" };
    }
  }

  const rawTierVal = decisions["risk.tier"]?.answer;
  const tier: Tier | null =
    rawTierVal === "low" || rawTierVal === "standard" || rawTierVal === "high"
      ? rawTierVal
      : null;
  const activeTier: Tier = tier ?? "standard";
  const plan = TIER_PLANS[activeTier];
  const waves = computeWaves(plan);
  const checks = TIER_CHECKS[activeTier];
  const vetoRoles = Array.from(
    new Set(plan.map((p) => p.role).filter((r) => VETO_ROLES.has(r)))
  ).sort();

  return {
    decisions,
    handoff,
    ambiguous,
    tier,
    active_tier: activeTier,
    plan,
    waves,
    checks,
    veto_roles: vetoRoles,
  };
}

export function extractAcs(specMd: string): string[] {
  const nums = new Set<number>();
  const re = /AC-(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(specMd)) !== null) {
    nums.add(Number(m[1]));
  }
  return Array.from(nums)
    .sort((a, b) => a - b)
    .map((n) => `AC-${n}`);
}

export function evalTrace(
  specMd: string,
  verdicts: VerdictRecord[],
  runId?: string
) {
  const acs = extractAcs(specMd);
  const matrix: Record<
    string,
    { role: string; task_id: string; type: string; ref: string }[]
  > = {};
  const invalid: { task_id: string; ac: string; reason: string }[] = [];
  const vetoed: string[] = [];

  for (const v of verdicts) {
    if (v.status === "veto" && VETO_ROLES.has(v.role)) {
      vetoed.push(`${v.role}:${v.task_id}`);
    }
    if (v.status !== "pass") continue;
    for (const ev of v.evidence ?? []) {
      if (ev.type !== "test" && ev.type !== "log") {
        invalid.push({
          task_id: v.task_id,
          ac: ev.ac,
          reason: `Unsupported evidence type '${ev.type}' (only test/log qualify)`,
        });
        continue;
      }
      if (!matrix[ev.ac]) matrix[ev.ac] = [];
      matrix[ev.ac].push({
        role: v.role,
        task_id: v.task_id,
        type: ev.type,
        ref: ev.ref,
      });
    }
  }

  const missing = acs.filter((ac) => !matrix[ac] || matrix[ac].length === 0);
  const ok = vetoed.length === 0 && missing.length === 0 && acs.length > 0;
  return {
    ok,
    ...(runId ? { run: runId } : {}),
    acs,
    missing,
    vetoed,
    invalid,
    matrix,
  };
}

export function makeStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function normScopePath(raw: string): string {
  let s = raw.trim().replace(/\\/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  return s.replace(/^\/+/, "");
}

export function matchesScopePattern(
  filePath: string,
  pattern: string
): boolean {
  const p = normScopePath(filePath);
  const pat = normScopePath(pattern);
  if (!pat) return false;
  if (pat.endsWith("/")) return p.startsWith(pat);
  if (!pat.includes("*") && !pat.includes("?")) {
    return p === pat || p.startsWith(`${pat}/`);
  }
  const escaped = pat
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, "(?:.*/)?")
    .replace(/\u0001/g, ".*");
  return new RegExp(`^${escaped}$`).test(p);
}

export function evaluateScope(
  changedFiles: string[],
  allowedPaths: string[],
  forbiddenPaths: string[]
) {
  const allowed = allowedPaths.map(normScopePath).filter(Boolean);
  const forbidden = forbiddenPaths.map(normScopePath).filter(Boolean);
  const files = changedFiles
    .map(normScopePath)
    .filter((f) => Boolean(f) && !f.startsWith(".team/"));

  if (allowed.length === 0 && forbidden.length === 0) {
    return {
      configured: false,
      ok: true,
      status: "unconfigured" as const,
      allowed_paths: allowed,
      forbidden_paths: forbidden,
      changed_files: files,
      in_scope: files,
      violations: [] as {
        path: string;
        reason: "forbidden" | "out_of_scope";
        rule: string;
      }[],
    };
  }

  const inScope: string[] = [];
  const violations: {
    path: string;
    reason: "forbidden" | "out_of_scope";
    rule: string;
  }[] = [];
  for (const f of files) {
    const fRule = forbidden.find((r) => matchesScopePattern(f, r));
    if (fRule) {
      violations.push({ path: f, reason: "forbidden", rule: fRule });
      continue;
    }
    if (allowed.length > 0 && !allowed.some((r) => matchesScopePattern(f, r))) {
      violations.push({
        path: f,
        reason: "out_of_scope",
        rule: allowed.join(", "),
      });
      continue;
    }
    inScope.push(f);
  }
  const ok = violations.length === 0;
  return {
    configured: true,
    ok,
    status: ok ? ("pass" as const) : ("fail" as const),
    allowed_paths: allowed,
    forbidden_paths: forbidden,
    changed_files: files,
    in_scope: inScope,
    violations,
  };
}
