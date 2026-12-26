/** Exact TypeScript port of Kakuin's deterministic core (src/engine.rs & data/config/*.json) */

export type Tier = "low" | "standard" | "high";
export type ModelTier = "pro" | "flash" | "flash_lite";
export type CheckKey = "build" | "lint" | "test" | "coverage" | "sast" | "sca";
export type VerdictStatus = "pass" | "fail" | "veto" | "needs_info";
export type EvidenceType = "test" | "log" | "note";
export type IdeTarget = "claude" | "codex" | "antigravity" | "generic";
export type StackPreset = "rust" | "nextjs" | "python" | "go";

export interface PlanTask {
  id: string;
  role: string;
  mode: string;
  depends_on: string[];
}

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
    { id: "T3", role: "sre-release", mode: "design-review", depends_on: ["T1"] },
    { id: "T4", role: "implementer", mode: "build", depends_on: ["T2", "T3"] },
    { id: "T5", role: "test-engineer", mode: "from-spec", depends_on: ["T2", "T3"] },
    { id: "T6", role: "verifier", mode: "verify", depends_on: ["T4", "T5"] },
    { id: "T7", role: "security", mode: "verify", depends_on: ["T6"] },
    { id: "T8", role: "reviewer", mode: "code-review", depends_on: ["T6", "T7"] },
    { id: "T9", role: "sre-release", mode: "prr", depends_on: ["T8"] },
  ],
};

export const TIER_CHECKS: Record<Tier, CheckKey[]> = {
  low: ["build", "test"],
  standard: ["build", "lint", "test", "coverage"],
  high: ["build", "lint", "test", "coverage", "sast", "sca"],
};

export const ACCEPTED_EVIDENCE_TYPES = ["test", "log"] as const;
export const MAX_REWORK = 2;

export const VETO_ROLES = new Set<string>(["reviewer", "security", "sre-release"]);

export interface RoleDefinition {
  id: string;
  short: string;
  model: ModelTier;
  veto: boolean;
  experimental: boolean;
  promptPath: string;
  tiers: Tier[];
  name: { en: string; vi: string };
  mission: { en: string; vi: string };
  inputs: { en: string; vi: string };
  outputs: { en: string; vi: string };
  boundary: { en: string; vi: string };
  roomOrder: number;
}

export const CORE_ROLES: RoleDefinition[] = [
  {
    id: "requirements",
    short: "REQ",
    model: "pro",
    veto: false,
    experimental: false,
    promptPath: "data/roles/requirements.md",
    tiers: ["low", "standard", "high"],
    name: { en: "Requirements", vi: "Yêu cầu & SPEC" },
    mission: {
      en: "Turns vague prompts into unambiguous SPEC.md with measurable AC-1..n criteria using at most 3 high-leverage clarifying questions.",
      vi: "Chuyển yêu cầu mơ hồ thành SPEC.md rõ ràng kèm tiêu chí AC-1..n đo được, hỏi tối đa 3 câu cốt lõi.",
    },
    inputs: { en: "User requirement + jev.json", vi: "Yêu cầu người dùng + jev.json" },
    outputs: { en: "SPEC.md (AC-1..n)", vi: "SPEC.md (AC-1..n)" },
    boundary: {
      en: "Never writes implementation code or skips ambiguity checks.",
      vi: "Không viết code triển khai hay bỏ qua bước kiểm tra điểm mơ hồ.",
    },
    roomOrder: 0,
  },
  {
    id: "architect",
    short: "ARC",
    model: "pro",
    veto: false,
    experimental: false,
    promptPath: "data/roles/architect.md",
    tiers: ["standard", "high"],
    name: { en: "Architect", vi: "Kiến trúc sư" },
    mission: {
      en: "Designs minimal module boundaries, typed contracts, and parallel DAG waves before coding begins.",
      vi: "Thiết kế ranh giới module tối giản, hợp đồng dữ liệu và kế hoạch DAG song song trước khi code.",
    },
    inputs: { en: "SPEC.md + repo layout", vi: "SPEC.md + cấu trúc mã nguồn" },
    outputs: { en: "plan.json · ADR notes", vi: "plan.json · ghi chú ADR" },
    boundary: {
      en: "Cannot approve final code changes or bypass security design review on high tier.",
      vi: "Không tự duyệt code cuối hoặc bỏ qua bước rà soát bảo mật ở tier high.",
    },
    roomOrder: 1,
  },
  {
    id: "implementer",
    short: "IMP",
    model: "flash",
    veto: false,
    experimental: false,
    promptPath: "data/roles/implementer.md",
    tiers: ["low", "standard", "high"],
    name: { en: "Implementer", vi: "Lập trình viên" },
    mission: {
      en: "Implements the minimal diff strictly scoped to SPEC.md and architectural plan. Reworks findings within max_rework.",
      vi: "Viết diff tối giản bám sát SPEC.md và bản thiết kế. Sửa lại theo phản hồi trong giới hạn max_rework.",
    },
    inputs: { en: "SPEC.md + plan.json", vi: "SPEC.md + plan.json" },
    outputs: { en: "git diff + verdict.json", vi: "git diff + verdict.json" },
    boundary: {
      en: "Maker ≠ Checker: never grades its own tests, never approves its own PR, no veto power.",
      vi: "Người làm ≠ người kiểm: không tự viết chuẩn chấm hay tự duyệt bài, không có quyền veto.",
    },
    roomOrder: 2,
  },
  {
    id: "test-engineer",
    short: "TST",
    model: "flash",
    veto: false,
    experimental: false,
    promptPath: "data/roles/test-engineer.md",
    tiers: ["standard", "high"],
    name: { en: "Test Engineer", vi: "Kỹ sư kiểm thử" },
    mission: {
      en: "Writes independent tests derived straight from SPEC/AC in parallel with the implementer, covering happy paths and edge cases.",
      vi: "Viết test độc lập trực tiếp từ SPEC/AC song song với implementer, bao phủ cả luồng chính lẫn biên.",
    },
    inputs: { en: "SPEC.md (AC-1..n) + contracts", vi: "SPEC.md (AC-1..n) + hợp đồng" },
    outputs: { en: "Test suite + evidence refs", vi: "Bộ test + tham chiếu bằng chứng" },
    boundary: {
      en: "Does not mirror implementation internals or weaken assertions to make code pass.",
      vi: "Không sao chép logic code hay hạ thấp assertion để ép test xanh.",
    },
    roomOrder: 3,
  },
  {
    id: "verifier",
    short: "VER",
    model: "flash",
    veto: false,
    experimental: false,
    promptPath: "data/roles/verifier.md",
    tiers: ["low", "standard", "high"],
    name: { en: "Verifier", vi: "Người xác minh" },
    mission: {
      en: "Independently runs deterministic gate commands and kakuin trace, linking every AC to real passing test/log artifacts.",
      vi: "Chạy độc lập các lệnh gate và kakuin trace, gắn từng AC với kết quả test/log đạt thực tế.",
    },
    inputs: { en: "Diff + tests + .team/project.json", vi: "Diff + tests + .team/project.json" },
    outputs: { en: "last-gate.json + AC evidence", vi: "last-gate.json + bằng chứng AC" },
    boundary: {
      en: "Rejects 'looks good' notes; unconfigured checks always report unverified.",
      vi: "Từ chối ghi chú miệng; check chưa cấu hình luôn báo chưa kiểm chứng.",
    },
    roomOrder: 4,
  },
  {
    id: "reviewer",
    short: "REV",
    model: "pro",
    veto: true,
    experimental: false,
    promptPath: "data/roles/reviewer.md",
    tiers: ["standard", "high"],
    name: { en: "Reviewer", vi: "Người đánh giá" },
    mission: {
      en: "Reviews only the git diff and SPEC.md against repository invariants and code quality. Holds hard VETO power.",
      vi: "Chỉ xem git diff và SPEC.md đối chiếu với bất biến mã nguồn. Nắm quyền VETO khóa merge.",
    },
    inputs: { en: "git diff + SPEC.md + gate output", vi: "git diff + SPEC.md + kết quả gate" },
    outputs: { en: "review verdict (pass | veto)", vi: "review verdict (pass | veto)" },
    boundary: {
      en: "Never edits production code directly; returns bounded rework requests or VETO.",
      vi: "Không tự sửa code chính; chỉ trả yêu cầu sửa trong giới hạn hoặc kích hoạt VETO.",
    },
    roomOrder: 5,
  },
  {
    id: "security",
    short: "SEC",
    model: "pro",
    veto: true,
    experimental: false,
    promptPath: "data/roles/security.md",
    tiers: ["high"],
    name: { en: "Security", vi: "Bảo mật" },
    mission: {
      en: "Performs threat modeling before build and verifies auth, secrets, injection guards, and SAST/SCA exit codes after build.",
      vi: "Phân tích mối đe dọa trước khi code và xác minh phân quyền, secret, SAST/SCA sau khi code.",
    },
    inputs: { en: "Design + diff + SAST/SCA logs", vi: "Thiết kế + diff + log SAST/SCA" },
    outputs: { en: "security verdict (pass | veto)", vi: "security verdict (pass | veto)" },
    boundary: {
      en: "Holds hard VETO (exit 2) — unresolved high/critical findings lock the release door.",
      vi: "Có quyền VETO (exit 2) — lỗ hổng chưa xử lý sẽ khóa toàn bộ cửa phát hành.",
    },
    roomOrder: 6,
  },
  {
    id: "sre-release",
    short: "SRE",
    model: "flash",
    veto: true,
    experimental: false,
    promptPath: "data/roles/sre-release.md",
    tiers: ["high"],
    name: { en: "SRE Release", vi: "SRE Phát hành" },
    mission: {
      en: "Checks observability, migration safety, rollback plans, and production readiness review (PRR) before final sign-off.",
      vi: "Kiểm tra giám sát, an toàn migration, kế hoạch rollback và checklist PRR trước khi ký phát hành.",
    },
    inputs: { en: "Plan + diff + runbook + metrics", vi: "Kế hoạch + diff + runbook + metric" },
    outputs: { en: "PRR verdict (pass | veto)", vi: "PRR verdict (pass | veto)" },
    boundary: {
      en: "Holds hard VETO (exit 2). Kakuin never deploys automatically on your behalf.",
      vi: "Có quyền VETO (exit 2). Kakuin không bao giờ tự động deploy thay bạn.",
    },
    roomOrder: 7,
  },
];

export const EXPERIMENTAL_ROLES: RoleDefinition[] = [
  {
    id: "red-team",
    short: "RED",
    model: "pro",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/red-team.md",
    tiers: ["high"],
    name: { en: "Red Team", vi: "Red Team" },
    mission: {
      en: "Adversarially probes auth bypasses, race conditions, and assumption gaps beyond standard SAST checks.",
      vi: "Thử nghiệm đối kháng tìm kẽ hở phân quyền, race condition và giả định yếu vượt ngoài SAST cơ bản.",
    },
    inputs: { en: "Staging contract + threat model", vi: "Hợp đồng API + mô hình mối đe dọa" },
    outputs: { en: "Reproducible exploit notes", vi: "Ghi chú tái hiện lỗ hổng" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 8,
  },
  {
    id: "privacy-audit",
    short: "PRV",
    model: "flash_lite",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/privacy-audit.md",
    tiers: ["standard", "high"],
    name: { en: "Privacy Audit", vi: "Kiểm toán dữ liệu" },
    mission: {
      en: "Scans schemas, logs, and payloads for accidental PII exposure or unmasked retention fields.",
      vi: "Rà soát schema, log và payload nhằm phát hiện lộ lọt dữ liệu cá nhân (PII).",
    },
    inputs: { en: "Schema diff + log samples", vi: "Diff schema + mẫu log" },
    outputs: { en: "PII audit report", vi: "Báo cáo kiểm toán PII" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 9,
  },
  {
    id: "perf-chaos",
    short: "PRF",
    model: "flash",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/perf-chaos.md",
    tiers: ["high"],
    name: { en: "Perf & Chaos", vi: "Hiệu năng & Chaos" },
    mission: {
      en: "Checks query plans, tail latency budgets, backpressure, and failure-mode resilience under load.",
      vi: "Kiểm tra query plan, độ trễ đuôi, backpressure và khả năng chịu lỗi dưới tải.",
    },
    inputs: { en: "Benchmarks + architecture diff", vi: "Benchmark + diff kiến trúc" },
    outputs: { en: "Latency & fault findings", vi: "Phát hiện độ trễ & chịu lỗi" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 10,
  },
  {
    id: "infrasec",
    short: "INF",
    model: "flash",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/infrasec.md",
    tiers: ["high"],
    name: { en: "InfraSec", vi: "Bảo mật hạ tầng" },
    mission: {
      en: "Audits Dockerfiles, CI workflows, IAM policies, and Terraform manifests for least-privilege hygiene.",
      vi: "Kiểm tra Dockerfile, CI workflow, IAM và Terraform theo nguyên tắc đặc quyền tối thiểu.",
    },
    inputs: { en: "IaC & workflow manifests", vi: "File IaC & CI workflow" },
    outputs: { en: "Hardening checklist", vi: "Checklist gia cố hạ tầng" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 11,
  },
  {
    id: "client-sdk",
    short: "SDK",
    model: "flash",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/client-sdk.md",
    tiers: ["standard", "high"],
    name: { en: "Client SDK", vi: "Tích hợp SDK" },
    mission: {
      en: "Verifies backwards compatibility, typing ergonomics, and wire contracts for external SDK consumers.",
      vi: "Đảm bảo tương thích ngược, trải nghiệm kiểu dữ liệu và hợp đồng API cho client SDK.",
    },
    inputs: { en: "OpenAPI / contract diff", vi: "Diff OpenAPI / hợp đồng" },
    outputs: { en: "Breaking-change report", vi: "Báo cáo thay đổi phá vỡ" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 12,
  },
  {
    id: "posix-qa",
    short: "PSX",
    model: "flash_lite",
    veto: false,
    experimental: true,
    promptPath: "data/roles/experimental/posix-qa.md",
    tiers: ["low", "standard"],
    name: { en: "POSIX QA", vi: "QA Đa nền tảng" },
    mission: {
      en: "Catches shell-quoting bugs, Windows path assumptions, CRLF drift, and POSIX portability regressions.",
      vi: "Phát hiện lỗi trích dẫn shell, đường dẫn Windows, CRLF và tương thích POSIX.",
    },
    inputs: { en: "CLI scripts + path helpers", vi: "Script CLI + hàm xử lý đường dẫn" },
    outputs: { en: "Cross-platform findings", vi: "Phát hiện tương thích OS" },
    boundary: { en: "Experimental opt-in role (no built-in veto).", vi: "Vai trò thử nghiệm (chưa cấp quyền veto)." },
    roomOrder: 13,
  },
];

export const ALL_ROLES = [...CORE_ROLES, ...EXPERIMENTAL_ROLES];

/* ===================== JEV TRIAGE (port of src/engine.rs::eval_jev) ===================== */

export interface JevQuestion {
  id: string;
  question: { en: string; vi: string };
  options: string[];
}

export const JEV_QUESTIONS: { classify: JevQuestion[]; ambiguity: JevQuestion[] } = {
  classify: [
    {
      id: "task.type",
      question: {
        en: "Which category fits this requirement?",
        vi: "Requirement này thuộc loại nào?",
      },
      options: ["feature", "bugfix", "refactor", "infra", "investigate"],
    },
    {
      id: "risk.tier",
      question: {
        en: "Does it touch auth, payments, PII, prod infra, or public APIs?",
        vi: "Có chạm auth, tiền, dữ liệu cá nhân, hạ tầng production hoặc public API không?",
      },
      options: ["low", "standard", "high"],
    },
  ],
  ambiguity: [
    {
      id: "goal",
      question: { en: "Is the goal / problem clear?", vi: "Mục tiêu / vấn đề cần giải quyết đã rõ chưa?" },
      options: ["đủ", "thiếu", "mâu thuẫn"],
    },
    {
      id: "scope",
      question: { en: "Is scope (in / out) clear?", vi: "Phạm vi (làm gì, KHÔNG làm gì) đã rõ chưa?" },
      options: ["đủ", "thiếu", "mâu thuẫn"],
    },
    {
      id: "acceptance",
      question: { en: "Are acceptance criteria measurable?", vi: "Tiêu chí nghiệm thu đã đo được chưa?" },
      options: ["đủ", "thiếu", "mâu thuẫn"],
    },
    {
      id: "constraints",
      question: { en: "Are NFR constraints (perf, security, compat) stated?", vi: "Ràng buộc phi chức năng (hiệu năng, bảo mật, tương thích) đã nêu chưa?" },
      options: ["đủ", "thiếu", "mâu thuẫn"],
    },
    {
      id: "integration",
      question: { en: "Are related data / external systems clear?", vi: "Dữ liệu / hệ thống tích hợp liên quan đã rõ chưa?" },
      options: ["đủ", "thiếu", "mâu thuẫn"],
    },
  ],
};

export interface JevResult {
  decisions: Record<string, { answer: string; source: "heuristic" | "user" }>;
  handoff: { id: string; question: { en: string; vi: string }; options: string[] }[];
  ambiguous: { dim: string }[];
  tier: Tier | null;
}

function hasWord(text: string, words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

export function evalJev(task: string, overrides: Record<string, string> = {}): JevResult {
  const t = task.toLowerCase();
  const decisions: Record<string, { answer: string; source: "heuristic" | "user" }> = {};
  const handoff: { id: string; question: { en: string; vi: string }; options: string[] }[] = [];
  const ambiguous: { dim: string }[] = [];

  for (const [group, prefix] of [
    ["classify", ""],
    ["ambiguity", "ambiguity."],
  ] as const) {
    for (const q of JEV_QUESTIONS[group]) {
      const key = `${prefix}${q.id}`;
      let ans: string | null = null;
      let source: "heuristic" | "user" = "heuristic";

      if (q.id === "task.type") {
        if (hasWord(t, ["bug", "lỗi", "fix"])) ans = "bugfix";
        else if (hasWord(t, ["refactor", "tái cấu trúc"])) ans = "refactor";
        else if (hasWord(t, ["terraform", "k8s", "kubernetes", "hạ tầng", "ci/cd", "deploy"])) ans = "infra";
        else if (hasWord(t, ["điều tra", "tìm hiểu", "nghiên cứu", "investigate"])) ans = "investigate";
        else if (hasWord(t, ["thêm", "xây dựng", "tạo", "implement", "tính năng", "feature", "build", "add"])) ans = "feature";
      } else if (q.id === "risk.tier") {
        if (hasWord(t, ["auth", "password", "mật khẩu", "payment", "thanh toán", "pii", "dữ liệu cá nhân", "token", "public api", "production", "hạ tầng", "terraform", "kubernetes", "bảo mật", "login", "đăng nhập", "secret", "mã hóa", "hmac", "jwt"])) {
          ans = "high";
        } else if (hasWord(t, ["typo", "readme", "tài liệu", "comment", "đổi tên", "chính tả", "docs"])) {
          ans = "low";
        }
      } else if (q.id === "acceptance") {
        const hasDigitUnit = /\d/.test(t) && hasWord(t, ["ms", "%", "rps", "giây", "s "]);
        if (hasWord(t, ["tiêu chí", "acceptance", "phải ", "must", "<=", ">="]) || hasDigitUnit) {
          ans = "đủ";
        }
      }

      if (overrides[key]) {
        ans = overrides[key];
        source = "user";
      }

      if (ans) {
        decisions[key] = { answer: ans, source };
        if (prefix && ans !== "đủ") ambiguous.push({ dim: q.id });
      } else {
        handoff.push({ id: key, question: q.question, options: q.options });
      }
    }
  }

  const rawTier = decisions["risk.tier"]?.answer;
  const tier: Tier | null =
    rawTier === "low" || rawTier === "standard" || rawTier === "high" ? rawTier : null;

  return { decisions, handoff, ambiguous, tier };
}

/* ===================== TOPOLOGICAL WAVES (port of src/engine.rs::waves) ===================== */

export function computeWaves(plan: PlanTask[]): PlanTask[][] {
  let rem = [...plan];
  const done = new Set<string>();
  const out: PlanTask[][] = [];
  while (rem.length > 0) {
    const ready = rem.filter((t) => t.depends_on.every((d) => done.has(d)));
    if (ready.length === 0) break;
    ready.forEach((t) => done.add(t.id));
    const readyIds = new Set(ready.map((t) => t.id));
    rem = rem.filter((t) => !readyIds.has(t.id));
    out.push(ready);
  }
  return out;
}

/* ===================== GATE RUNNER (port of src/engine.rs::eval_gate) ===================== */

export const STACK_COMMANDS: Record<StackPreset, Partial<Record<CheckKey, string>>> = {
  rust: {
    build: "cargo build --locked",
    lint: "cargo clippy --all-targets -- -D warnings",
    test: "cargo test",
    coverage: "cargo tarpaulin --fail-under 80",
    sast: "cargo audit",
    sca: "cargo deny check",
  },
  nextjs: {
    build: "npm run build",
    lint: "npm run lint && npm run typecheck",
    test: "npx vitest run",
    coverage: "npx vitest run --coverage --thresholds.lines=80",
    sast: "semgrep --config auto .",
    sca: "npm audit --audit-level=high",
  },
  python: {
    build: "python -m compileall src",
    lint: "ruff check .",
    test: "pytest",
    coverage: "pytest --cov=src --cov-fail-under=85",
    sast: "bandit -r src",
    sca: "pip-audit",
  },
  go: {
    build: "go build ./...",
    lint: "golangci-lint run",
    test: "go test ./...",
    coverage: "go test -coverprofile=cover.out ./...",
    sast: "gosec ./...",
    sca: "govulncheck ./...",
  },
};

export type SimCheckOutcome = "pass" | "fail";

export interface GateEvalOutput {
  ok: boolean;
  code: 0 | 1;
  tier: Tier;
  failed: CheckKey[];
  unverified: CheckKey[];
  results: Record<CheckKey, { status: "pass" | "fail" | "unverified"; rc?: number; detail: string }>;
}

export function evalGate(
  tier: Tier,
  commands: Partial<Record<CheckKey, string>>,
  simOutcomes: Partial<Record<CheckKey, SimCheckOutcome>>,
  allowUnverified: boolean,
): GateEvalOutput {
  const checks = TIER_CHECKS[tier];
  const results = {} as GateEvalOutput["results"];
  const failed: CheckKey[] = [];
  const unverified: CheckKey[] = [];

  for (const key of checks) {
    const cmd = (commands[key] ?? "").trim();
    if (!cmd) {
      results[key] = { status: "unverified", detail: "not configured in .team/project.json" };
      unverified.push(key);
    } else if (simOutcomes[key] === "fail") {
      results[key] = { status: "fail", rc: 1, detail: `exit 1 · ${cmd}` };
      failed.push(key);
    } else {
      results[key] = { status: "pass", rc: 0, detail: `exit 0 · ${cmd}` };
    }
  }

  const code: 0 | 1 = failed.length > 0 || (unverified.length > 0 && !allowUnverified) ? 1 : 0;
  return { ok: code === 0, code, tier, failed, unverified, results };
}

/* ===================== AC TRACER (port of src/engine.rs::eval_trace) ===================== */

export interface EvidenceEntry {
  ac: string;
  type: EvidenceType;
  ref: string;
}

export interface VerdictRecord {
  task_id: string;
  role: string;
  status: VerdictStatus;
  summary: string;
  evidence: EvidenceEntry[];
}

export interface TraceEvalOutput {
  ok: boolean;
  code: 0 | 1 | 2;
  acs: string[];
  covered: Record<string, string[]>;
  missing: string[];
  invalid: { task: string; errors: string[] }[];
  failing: string[];
  vetoed: string[];
  nonQualifyingNotes: string[];
  message?: string;
}

export function extractSpecAcs(specText: string): string[] {
  const matches = specText.match(/\bAC-\d+\b/g) ?? [];
  const unique = Array.from(new Set(matches));
  unique.sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return unique;
}

export function evalTrace(specText: string, verdicts: VerdictRecord[]): TraceEvalOutput {
  const acs = extractSpecAcs(specText);
  if (acs.length === 0) {
    return {
      ok: false,
      code: 1,
      acs: [],
      covered: {},
      missing: [],
      invalid: [],
      failing: [],
      vetoed: [],
      nonQualifyingNotes: [],
      message: "SPEC has no AC-n identifiers.",
    };
  }

  const covered: Record<string, string[]> = {};
  const invalid: { task: string; errors: string[] }[] = [];
  const failing: string[] = [];
  const vetoed: string[] = [];
  const nonQualifyingNotes: string[] = [];

  for (const v of verdicts) {
    const errs: string[] = [];
    if (!v.role) errs.push("missing role");
    if (!v.task_id) errs.push("missing task_id");
    if (!["pass", "fail", "veto", "needs_info"].includes(v.status)) {
      errs.push(`invalid status: ${v.status}`);
    }
    for (const e of v.evidence) {
      if (!/^AC-\d+$/.test(e.ac) || !e.ref.trim()) {
        errs.push(`invalid evidence: ${e.ac} (${e.type})`);
      }
    }
    if (errs.length > 0) {
      invalid.push({ task: v.task_id || "?", errors: errs });
      continue;
    }

    if (v.status === "veto" && VETO_ROLES.has(v.role)) {
      vetoed.push(`${v.task_id} (${v.role})`);
    } else if (v.status === "veto" || v.status === "fail" || v.status === "needs_info") {
      failing.push(`${v.task_id} (${v.role}:${v.status})`);
    } else {
      for (const e of v.evidence) {
        if ((ACCEPTED_EVIDENCE_TYPES as readonly string[]).includes(e.type)) {
          if (!covered[e.ac]) covered[e.ac] = [];
          covered[e.ac].push(`${v.role}:${e.ref}`);
        } else {
          nonQualifyingNotes.push(`${e.ac} (${v.role} submitted '${e.type}')`);
        }
      }
    }
  }

  const missing = acs.filter((a) => !covered[a] || covered[a].length === 0);
  const code: 0 | 1 | 2 =
    vetoed.length > 0
      ? 2
      : missing.length > 0 || invalid.length > 0 || failing.length > 0
        ? 1
        : 0;

  return {
    ok: code === 0,
    code,
    acs,
    covered,
    missing,
    invalid,
    failing,
    vetoed,
    nonQualifyingNotes,
  };
}

/* ===================== SAFE GENERATOR PLANNER (docs/targets.md & src/init.rs) ===================== */

export interface GeneratedFileItem {
  path: string;
  kind: "skill" | "agent" | "runtime" | "marker" | "config" | "hook";
  editableByUser: boolean;
  preview: string;
  action: "create" | "update-marker" | "write-proposed" | "preserve" | "backup-and-merge";
}

export function planInitFiles(
  targets: IdeTarget[],
  stack: StackPreset,
  opts: { dryRun: boolean; force: boolean; hooks: boolean; shared: boolean; userEdited: Record<string, boolean> },
): GeneratedFileItem[] {
  const items: GeneratedFileItem[] = [];
  const add = (
    path: string,
    kind: GeneratedFileItem["kind"],
    preview: string,
    editableByUser = true,
  ) => {
    const edited = Boolean(opts.userEdited[path]);
    let action: GeneratedFileItem["action"] = "create";
    if (kind === "config" && edited) action = "preserve";
    else if (kind === "marker") action = "update-marker";
    else if (kind === "hook" && edited) action = "backup-and-merge";
    else if (edited && !opts.force) action = "write-proposed";
    items.push({ path, kind, editableByUser, preview, action });
  };

  add(
    ".team/project.json",
    "config",
    JSON.stringify({ commands: STACK_COMMANDS[stack] }, null, 2),
    true,
  );
  add(
    ".team/config/gates.json",
    "runtime",
    JSON.stringify({ tiers: TIER_CHECKS, trace: { require_evidence_per_ac: true, evidence_types: ["test", "log"] }, max_rework: 2 }, null, 2),
  );
  add(
    "AGENTS.md",
    "marker",
    `<!-- kakuin:begin -->\n## Kakuin Engineering Team\n- Run JEV triage before edits; keep maker != checker.\n- Verify via \`kakuin gate\` and \`kakuin trace\`.\n<!-- kakuin:end -->`,
  );

  if (targets.includes("claude")) {
    add(
      ".claude/skills/team-dev/SKILL.md",
      "skill",
      `---\nname: team-dev\ndescription: Run full Kakuin evidence-first workflow\nuser-invocable: true\n---\nInvoke \`kakuin jev\` -> write SPEC.md -> spawn role agents -> run \`kakuin gate\` + \`kakuin trace\`.`,
    );
    add(
      ".claude/agents/team-reviewer.md",
      "agent",
      `---\nname: team-reviewer\ndescription: Independent diff + SPEC reviewer (VETO)\ntools: Read, Grep, Glob\n---\n# Role: reviewer\nInspect only git diff and SPEC.md. Return verdict JSON.`,
    );
    add(
      "CLAUDE.md",
      "marker",
      `<!-- kakuin:begin -->\n@AGENTS.md\n<!-- kakuin:end -->`,
    );
    if (opts.hooks) {
      add(
        opts.shared ? ".claude/settings.json" : ".claude/settings.local.json",
        "hook",
        JSON.stringify({ hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "kakuin hook claude" }] }] } }, null, 2),
      );
    }
  }

  if (targets.includes("codex")) {
    add(
      ".agents/skills/team-dev/SKILL.md",
      "skill",
      `---\nname: team-dev\ndescription: Run full Kakuin evidence-first workflow ($team-dev)\n---\nFollow JEV -> SPEC -> DAG waves -> deterministic gate -> AC trace.`,
    );
    add(
      ".codex/agents/team_reviewer.toml",
      "agent",
      `name = "team_reviewer"\ndescription = "Independent diff + SPEC reviewer with VETO"\ndeveloper_instructions = "Inspect diff and SPEC only. Emit verdict JSON."`,
    );
    add(
      ".codex/config.toml",
      "marker",
      `# kakuin:begin\n[agents]\nmax_threads = 4\nmax_depth = 1\n# kakuin:end`,
    );
  }

  if (targets.includes("antigravity")) {
    if (!targets.includes("codex")) {
      add(
        ".agents/skills/team-dev/SKILL.md",
        "skill",
        `---\nname: team-dev\ndescription: Run full Kakuin evidence-first workflow (/team-dev)\n---\nDelegate each role via invoke_subagent with the matching role file.`,
      );
    }
    if (opts.hooks) {
      add(
        ".agents/hooks.json",
        "hook",
        JSON.stringify({ kakuin: { PreToolUse: [{ command: "kakuin hook antigravity" }], PostToolUse: [{ command: "kakuin hook antigravity" }] } }, null, 2),
      );
    }
  }

  if (targets.includes("generic") && !targets.includes("codex") && !targets.includes("antigravity")) {
    add(
      ".agents/skills/team-dev/SKILL.md",
      "skill",
      `---\nname: team-dev\ndescription: Tool-agnostic Kakuin workflow skill\n---\nCalls kakuin CLI directly; works with any agent reading AGENTS.md.`,
    );
  }

  return items;
}

/* ===================== OFFICE EVENT TIME MACHINE ===================== */

export interface OfficeEvent {
  ts: string;
  type: "run_start" | "agent_start" | "tool" | "gate" | "verdict" | "veto" | "rework" | "trace" | "seal";
  role: string;
  summary: string;
  ac?: string;
}

export const OFFICE_EVENTS: OfficeEvent[] = [
  { ts: "00:00", type: "run_start", role: "requirements", summary: "Run 20261226-1330 · tier: high · webhook HMAC" },
  { ts: "00:04", type: "tool", role: "requirements", summary: "kakuin jev → risk.tier=high (2 questions)" },
  { ts: "00:11", type: "verdict", role: "requirements", summary: "SPEC.md locked with AC-1..AC-4", ac: "AC-1" },
  { ts: "00:16", type: "agent_start", role: "architect", summary: "Drafting DAG waves & HMAC contract" },
  { ts: "00:24", type: "verdict", role: "architect", summary: "plan.json · 6 waves approved" },
  { ts: "00:29", type: "agent_start", role: "security", summary: "Pre-build threat model started" },
  { ts: "00:32", type: "agent_start", role: "sre-release", summary: "Rollback & idempotency check" },
  { ts: "00:40", type: "verdict", role: "security", summary: "Design review pass (timing-safe required)" },
  { ts: "00:42", type: "verdict", role: "sre-release", summary: "PRR design pass (metrics defined)" },
  { ts: "00:48", type: "tool", role: "implementer", summary: "edit src/webhook.rs (HMAC verify)" },
  { ts: "00:52", type: "tool", role: "test-engineer", summary: "write tests/hmac.rs for AC-1..AC-4" },
  { ts: "01:02", type: "gate", role: "verifier", summary: "kakuin gate → build/lint/test exit 0" },
  { ts: "01:10", type: "veto", role: "security", summary: "VETO: used == instead of constant-time compare!" },
  { ts: "01:18", type: "rework", role: "implementer", summary: "Rework #1/2: switch to subtle::ConstantTimeEq" },
  { ts: "01:26", type: "gate", role: "verifier", summary: "Re-gate → all 6 checks exit 0 (incl. sast/sca)" },
  { ts: "01:33", type: "verdict", role: "security", summary: "VETO cleared · SAST clean · AC-2 sealed", ac: "AC-2" },
  { ts: "01:39", type: "verdict", role: "reviewer", summary: "Diff matches SPEC · AC-3 sealed", ac: "AC-3" },
  { ts: "01:44", type: "trace", role: "verifier", summary: "kakuin trace → AC-1..4 covered (exit 0)", ac: "AC-4" },
  { ts: "01:48", type: "seal", role: "sre-release", summary: "PRR signed · Run sealed with 角印" },
];

export type RoomStatus = "idle" | "working" | "pass" | "veto" | "rework";

export interface FoldedOfficeState {
  activeRole: string;
  vetoActive: boolean;
  reworkCount: number;
  sealedAcs: Set<string>;
  runSealed: boolean;
  statuses: Record<string, RoomStatus>;
  bubble: Record<string, string>;
  gatePass: boolean;
}

export function foldOfficeEvents(events: OfficeEvent[], index: number): FoldedOfficeState {
  const statuses: Record<string, RoomStatus> = {};
  const bubble: Record<string, string> = {};
  for (const r of CORE_ROLES) statuses[r.id] = "idle";

  let activeRole = "requirements";
  let vetoActive = false;
  let reworkCount = 0;
  let gatePass = false;
  let runSealed = false;
  const sealedAcs = new Set<string>();

  const slice = events.slice(0, Math.max(0, Math.min(index + 1, events.length)));
  for (const ev of slice) {
    activeRole = ev.role;
    bubble[ev.role] = ev.summary;
    if (ev.type === "run_start" || ev.type === "agent_start" || ev.type === "tool") {
      statuses[ev.role] = "working";
    } else if (ev.type === "gate") {
      statuses[ev.role] = "pass";
      gatePass = true;
    } else if (ev.type === "veto") {
      statuses[ev.role] = "veto";
      vetoActive = true;
    } else if (ev.type === "rework") {
      statuses[ev.role] = "rework";
      reworkCount += 1;
    } else if (ev.type === "verdict") {
      statuses[ev.role] = "pass";
      if (ev.role === "security") vetoActive = false;
      if (ev.ac) sealedAcs.add(ev.ac);
    } else if (ev.type === "trace") {
      statuses[ev.role] = "pass";
      sealedAcs.add("AC-1");
      sealedAcs.add("AC-2");
      sealedAcs.add("AC-3");
      sealedAcs.add("AC-4");
    } else if (ev.type === "seal") {
      statuses[ev.role] = "pass";
      runSealed = true;
      vetoActive = false;
    }
  }

  return { activeRole, vetoActive, reworkCount, sealedAcs, runSealed, statuses, bubble, gatePass };
}
