export type Locale = "en" | "vi";
export type TimeOfDay = "morning" | "day" | "sunset" | "night";
export type IdeTargetId = "claude" | "codex" | "antigravity" | "generic";

export interface RoleNode {
  id: string;
  label: string;
  short: string;
  count: number;
  veto?: boolean;
  angleDeg: number;
  radiusPct: number;
  tier: "low" | "standard" | "high";
  desc: string;
  output: string;
  handoff: string;
  status: string;
}

export interface AccordionItem {
  num: string;
  title: string;
  body: string;
  cmd?: string;
}

export interface PillarContent {
  id: string;
  kanji: string;
  eyebrow: string;
  heading: string;
  accentWord: string;
  lead: string;
  items: AccordionItem[];
}

export interface ChapterContent {
  roman: string;
  title: string;
  subtitle: string;
  readLabel: string;
  summary: string;
  rules: string[];
  snippetTitle: string;
  snippet: string;
  sourceRef: string;
}

export interface TargetItem {
  id: IdeTargetId;
  name: string;
  trigger: string;
  cmd: string;
  note: string;
  subagent: string;
}

export interface SiteContent {
  meta: {
    brand: string;
    kanji: string;
    tagline: string;
  };
  nav: {
    workflowGroup: string;
    triage: string;
    gate: string;
    trace: string;
    guide: string;
    tools: string;
    matrix: string;
    cta: string;
  };
  hero: {
    h1: string;
    sub: string;
    primaryCta: string;
    secondaryCta: string;
    timeLabels: Record<TimeOfDay, string>;
    toasts: { role: string; task: string; state: string; ok?: boolean }[];
  };
  targets: {
    hoverLabel: string;
    copiedLabel: string;
    caption: string;
    items: TargetItem[];
  };
  platform: {
    eyebrow: string;
    h2Lead: string;
    h2Muted: string;
    h2Brush: string;
    workspace: string;
    branch: string;
    hubLabel: string;
    vetoBadge: string;
    chatTitle: string;
    chatSubtitle: string;
    chatPlaceholder: string;
    chatSend: string;
    sampleChips: { label: string; cmd: string; output: string[] }[];
    roles: RoleNode[];
    props: { title: string; body: string }[];
    offsetPrompt: string;
    offsetCta: string;
  };
  pillars: {
    kanji: string;
    eyebrow: string;
    h2Lead: string;
    h2Muted: string;
    triage: PillarContent & {
      columns: { title: string; count: number; total: number; items: { label: string; icon: string; done?: boolean }[] }[];
    };
    gate: PillarContent & {
      draftTitle: string;
      reportTitle: string;
      passRateLabel: string;
      rerunBtn: string;
      runningBtn: string;
      checks: { key: string; cmd: string; ms: string; status: string }[];
      metrics: { label: string; value: string }[];
    };
    trace: PillarContent & {
      analyticsTitle: string;
      chartLabel: string;
      rustLabel: string;
      pythonLabel: string;
      kpis: { value: string; label: string }[];
      feedTitle: string;
      feedCountPrefix: string;
      feedCountSuffix: string;
      feedEvents: { role: string; detail: string; kind: "pass" | "seal" | "hook" }[];
    };
  };
  guide: {
    kanji: string;
    eyebrow: string;
    h2: string;
    h2Brush: string;
    sub: string;
    cta: string;
    shelfCta: string;
    close: string;
    copy: string;
    copied: string;
    chapters: ChapterContent[];
  };
  night: {
    kanji: string;
    eyebrow: string;
    h2: string;
    tabs: {
      title: string;
      body: string;
      windowTitle: string;
    }[];
    approvals: {
      title: string;
      meta: string;
      action: string;
      veto: string;
      approved: string;
      vetoed: string;
    }[];
    waveTasks: {
      role: string;
      task: string;
      pct: number;
      exit: string;
    }[];
    generatorNodes: {
      trigger: string;
      triggerSub: string;
      core: string;
      coreSub: string;
      outputs: { title: string; note: string }[];
      pills: string[];
    };
    marquee: string[];
  };
  solver: {
    kanji: string;
    eyebrow: string;
    h2: string;
    h2Brush: string;
    sub: string;
    agentTitle: string;
    workingPrefix: string;
    completeLabel: string;
    legendTitle: string;
    pause: string;
    play: string;
    reset: string;
    stacks: string[];
  };
  footer: {
    kanji: string;
    h2: string;
    h2Brush: string;
    colWorkflow: string[];
    colLinksA: { label: string; href: string }[];
    colLinksB: { label: string; href: string }[];
    badgePrefix: string;
    badgeLabel: string;
    badgeSuffix: string;
    copyright: string;
    cardBody: string;
    cardCta: string;
    grassNote: string;
  };
  modal: {
    title: string;
    subtitle: string;
    close: string;
    copy: string;
    copied: string;
    steps: { label: string; cmd: string }[];
    invokeLabel: string;
    targetNotes: Record<IdeTargetId, string>;
  };
}

export const CONTENT: Record<Locale, SiteContent> = {
  en: {
    meta: {
      brand: "Kakuin",
      kanji: "角印",
      tagline: "An AI engineering team that signs off only with evidence.",
    },
    nav: {
      workflowGroup: "Workflow",
      triage: "Triage",
      gate: "Gate",
      trace: "Trace",
      guide: "Guide",
      tools: "Controls",
      matrix: "Matrix",
      cta: "Install Kakuin",
    },
    hero: {
      h1: "Kakuin turns one agent into an entire engineering team",
      sub: "Role-based sub-agents, deterministic gates, and acceptance evidence packed into a single 1.8 MB Rust binary.",
      primaryCta: "Install Kakuin",
      secondaryCta: "Explore workflow",
      timeLabels: {
        morning: "Morning",
        day: "Day",
        sunset: "Sunset",
        night: "Night",
      },
      toasts: [
        { role: "architect", task: "SPEC.md · AC-1..4", state: "Sealed", ok: true },
        { role: "implementer", task: "src/engine.rs diff", state: "Running" },
        { role: "test-engineer", task: "13/13 cli tests", state: "Exit 0", ok: true },
        { role: "gate", task: "cargo clippy -D warnings", state: "Pass", ok: true },
        { role: "security", task: "SAST & secret scan", state: "Clear", ok: true },
        { role: "verifier", task: "AC-3 log evidence", state: "角印", ok: true },
        { role: "reviewer", task: "Maker ≠ Checker diff", state: "Review" },
        { role: "sre-release", task: "Rollback checklist", state: "Ready", ok: true },
      ],
    },
    targets: {
      hoverLabel: "Copy init cmd",
      copiedLabel: "Copied!",
      caption: "1.8 MB Rust binary · ≈1.5 ms hook latency · 13 model-free tests · works fully offline",
      items: [
        {
          id: "claude",
          name: "Claude Code",
          trigger: "/team-dev",
          cmd: "kakuin init --ai claude",
          note: ".claude/skills/ + .claude/agents/ + settings hooks",
          subagent: ".claude/agents/team-<role>.md",
        },
        {
          id: "codex",
          name: "Codex CLI",
          trigger: "$team-dev",
          cmd: "kakuin init --ai codex",
          note: ".agents/skills/ + .codex/agents/*.toml",
          subagent: ".codex/agents/team_<role>.toml",
        },
        {
          id: "antigravity",
          name: "Antigravity",
          trigger: "/team-dev",
          cmd: "kakuin init --ai antigravity",
          note: ".agents/skills/ + invoke_subagent + hooks.json",
          subagent: "invoke_subagent + role file",
        },
        {
          id: "generic",
          name: "Generic Kit",
          trigger: "AGENTS.md",
          cmd: "kakuin init --ai generic",
          note: "Agent Skills + AGENTS.md marker blocks",
          subagent: "Tool-agnostic role specs",
        },
      ],
    },
    platform: {
      eyebrow: "SYSTEM TOPOLOGY",
      h2Lead: "Kakuin is an operating system for AI engineering teams",
      h2Muted: "built so nothing ships without ",
      h2Brush: "verified evidence",
      workspace: "kakuin-core",
      branch: "main · tier: standard",
      hubLabel: "Kakuin",
      vetoBadge: "VETO",
      chatTitle: "Deterministic Inbox",
      chatSubtitle: "JEV triage · hook stream",
      chatPlaceholder: "Try a command chip below…",
      chatSend: "Run",
      sampleChips: [
        {
          label: "/team-dev",
          cmd: "kakuin jev --task \"Add webhook HMAC check\"",
          output: [
            "tier: high · risk: security+contract",
            "handoff: 2 clarifying questions queued",
            "roles: architect → security ‖ sre → impl ‖ test → verify → veto",
          ],
        },
        {
          label: "kakuin gate",
          cmd: "kakuin gate --tier standard",
          output: [
            "build   exit 0 (420 ms)",
            "lint    exit 0 (190 ms)",
            "test    exit 0 (13/13 passed)",
            "unverified: sast (not configured ≠ passed)",
          ],
        },
        {
          label: "kakuin trace",
          cmd: "kakuin trace --spec SPEC.md --verdicts verdicts/",
          output: [
            "AC-1  test/cli.rs::gate_exit   SEALED 角印",
            "AC-2  log/sast.json            SEALED 角印",
            "veto: 0 active · exit 0",
          ],
        },
      ],
      roles: [
        {
          id: "requirements",
          label: "Requirements",
          short: "REQ",
          count: 3,
          angleDeg: -90,
          radiusPct: 38,
          tier: "standard",
          desc: "Clarifies ambiguity with at most 3 questions and writes testable SPEC.md + AC-1..n.",
          output: "SPEC.md · AC-1..n",
          handoff: "Passes locked ACs to Architect & Test Engineer",
          status: "Sealed",
        },
        {
          id: "architect",
          label: "Architect",
          short: "ARC",
          count: 4,
          angleDeg: -45,
          radiusPct: 38,
          tier: "standard",
          desc: "Maps minimal module boundaries, data contracts, and DAG waves before coding.",
          output: "plan.json · DAG waves",
          handoff: "Unlocks parallel Implementer ‖ Test Engineer",
          status: "Sealed",
        },
        {
          id: "implementer",
          label: "Implementer",
          short: "IMP",
          count: 4,
          angleDeg: 0,
          radiusPct: 39,
          tier: "low",
          desc: "Writes minimal code strictly scoped to SPEC.md. Cannot approve its own work.",
          output: "git diff · verdict.json",
          handoff: "Hands diff off to Verifier & Reviewer",
          status: "Running",
        },
        {
          id: "test-engineer",
          label: "Test Engineer",
          short: "TST",
          count: 3,
          angleDeg: 45,
          radiusPct: 38,
          tier: "standard",
          desc: "Derives tests directly from SPEC/AC independently of the implementer.",
          output: "tests/* · AC evidence",
          handoff: "Streams exit codes to deterministic gate",
          status: "Sealed",
        },
        {
          id: "verifier",
          label: "Verifier",
          short: "VER",
          count: 2,
          angleDeg: 90,
          radiusPct: 38,
          tier: "low",
          desc: "Runs gate & trace checks independently. Maps every AC to real test/log proof.",
          output: "trace exit 0 / 1 / 2",
          handoff: "Stamps 角印 when AC evidence passes",
          status: "Queued",
        },
        {
          id: "reviewer",
          label: "Reviewer",
          short: "REV",
          count: 5,
          veto: true,
          angleDeg: 135,
          radiusPct: 38,
          tier: "standard",
          desc: "Reads only diff + SPEC. Enforces repo invariants and holds hard VETO power.",
          output: "review verdict (VETO)",
          handoff: "Locks release door if standards fail",
          status: "Veto Ready",
        },
        {
          id: "security",
          label: "Security",
          short: "SEC",
          count: 4,
          veto: true,
          angleDeg: 180,
          radiusPct: 39,
          tier: "high",
          desc: "Reviews threat surface, auth, secrets, and SAST/SCA exit codes. Holds VETO.",
          output: "security verdict (VETO)",
          handoff: "Blocks merge on unresolved vulnerability",
          status: "Veto Ready",
        },
        {
          id: "sre-release",
          label: "SRE Release",
          short: "SRE",
          count: 2,
          veto: true,
          angleDeg: -135,
          radiusPct: 38,
          tier: "high",
          desc: "Checks rollback plan, observability, migrations, and safe rollout. Holds VETO.",
          output: "release verdict (VETO)",
          handoff: "Signs off final readiness checklist",
          status: "Veto Ready",
        },
      ],
      props: [
        {
          title: "Maker ≠ Checker —",
          body: "Tests derive from the SPEC, not the implementer. Reviewers inspect only the diff and acceptance criteria.",
        },
        {
          title: "Gates are code —",
          body: "Pass or fail comes strictly from your shell exit codes. Unconfigured checks report unverified, never passed.",
        },
        {
          title: "Works across IDEs —",
          body: "One source of truth in data/ generates native skills, agents, and hooks for Claude Code, Codex, and Antigravity.",
        },
      ],
      offsetPrompt: "Want the full CLI & role kit inside your own repo?",
      offsetCta: "Open Quickstart",
    },
    pillars: {
      kanji: "業",
      eyebrow: "WHAT KAKUIN DOES",
      h2Lead: "You define the spec. ",
      h2Muted: "Kakuin seals the evidence around it.",
      triage: {
        id: "triage",
        kanji: "始",
        eyebrow: "1.0 — TRIAGE & SPEC",
        heading: "Classify risk before writing a single line",
        accentWord: "before",
        lead: "JEV scores task ambiguity and risk tier in JSON, limits clarifying questions to three, and generates a DAG wave plan sized for the change.",
        items: [
          {
            num: "1.1",
            title: "JEV typed risk triage",
            body: "Separates finite choices (task type, risk tier, ambiguous dimensions) from creative drafting, returning deterministic JSON.",
            cmd: "kakuin jev --task \"Add auth middleware\"",
          },
          {
            num: "1.2",
            title: "At most 3 clarifying questions",
            body: "Stops guessing when requirements diverge. Asks high-leverage questions first, then locks SPEC.md with AC-1..n.",
          },
          {
            num: "1.3",
            title: "Tiered team sizing",
            body: "Low runs 2 roles. Standard runs 5. High activates Security and SRE Release both before implementation and before sign-off.",
            cmd: "kakuin plan --tier standard --json",
          },
          {
            num: "1.4",
            title: "Bounded rework loops",
            body: "Failed checks or vetoes bounce back to the owning role within max_rework so agents never spin endlessly.",
          },
        ],
        columns: [
          {
            title: "Low",
            count: 2,
            total: 2,
            items: [
              { label: "implementer", icon: "IMP", done: true },
              { label: "verifier", icon: "VER", done: true },
            ],
          },
          {
            title: "Standard",
            count: 5,
            total: 5,
            items: [
              { label: "architect", icon: "ARC", done: true },
              { label: "implementer", icon: "IMP", done: true },
              { label: "test-engineer", icon: "TST", done: true },
              { label: "verifier", icon: "VER", done: true },
              { label: "reviewer ⚑", icon: "REV", done: true },
            ],
          },
          {
            title: "High",
            count: 6,
            total: 8,
            items: [
              { label: "architect", icon: "ARC", done: true },
              { label: "security ⚑", icon: "SEC", done: true },
              { label: "sre-release ⚑", icon: "SRE", done: true },
              { label: "implementer", icon: "IMP", done: true },
              { label: "test-engineer", icon: "TST", done: true },
              { label: "verifier", icon: "VER", done: true },
              { label: "reviewer ⚑", icon: "REV" },
              { label: "final veto", icon: "角印" },
            ],
          },
        ],
      },
      gate: {
        id: "gate",
        kanji: "検",
        eyebrow: "2.0 — BUILD & GATE",
        heading: "Let exit codes decide what passes",
        accentWord: "exit codes",
        lead: "Define your build, lint, test, coverage, SAST, and SCA commands once in .team/project.json. Kakuin enforces them identically on every run.",
        items: [
          {
            num: "2.1",
            title: "One check config in .team/project.json",
            body: "Safe generator never overwrites your project.json. Each entry is a plain shell command with a 15-minute timeout.",
          },
          {
            num: "2.2",
            title: "Unverified is never passed",
            body: "Missing commands fail closed as unverified unless you explicitly pass --allow-unverified.",
            cmd: "kakuin gate --tier standard",
          },
          {
            num: "2.3",
            title: "Three veto guardians",
            body: "Only Reviewer, Security, and SRE Release hold veto power. A single veto locks the 3D office doors and returns exit code 2.",
          },
          {
            num: "2.4",
            title: "Zero model cost for checks",
            body: "13 Rust integration tests and local gate execution run purely against your CLI without network or LLM calls.",
          },
        ],
        draftTitle: ".team/project.json",
        reportTitle: "Gate report · standard",
        passRateLabel: "100%",
        rerunBtn: "Re-run gate",
        runningBtn: "Running…",
        checks: [
          { key: "build", cmd: "cargo build --locked", ms: "420 ms", status: "exit 0" },
          { key: "lint", cmd: "cargo clippy -- -D warnings", ms: "190 ms", status: "exit 0" },
          { key: "test", cmd: "cargo test --all-targets", ms: "1.1 s", status: "exit 0" },
          { key: "fmt", cmd: "cargo fmt --check", ms: "85 ms", status: "exit 0" },
        ],
        metrics: [
          { label: "Checks", value: "4" },
          { label: "Passed", value: "4" },
          { label: "Failed", value: "0" },
          { label: "Unverified", value: "0" },
        ],
      },
      trace: {
        id: "trace",
        kanji: "証",
        eyebrow: "3.0 — TRACE & SEAL",
        heading: "Trace every acceptance criterion to proof",
        accentWord: "proof",
        lead: "A verdict claiming 'looks good' is rejected. Each AC requires passing test or log evidence — watched live through a 1.5 ms Rust hook.",
        items: [
          {
            num: "3.1",
            title: "AC → evidence matrix",
            body: "kakuin trace inspects SPEC.md against JSON verdicts and returns exit 0 (sealed), 1 (missing/failing), or 2 (vetoed).",
            cmd: "kakuin trace --spec SPEC.md --verdicts verdicts/",
          },
          {
            num: "3.2",
            title: "1.5 ms hook overhead",
            body: "Hooks execute on every single tool call. Rewriting in Rust dropped startup overhead from ≈22 ms (Python) to ≈1.5 ms.",
          },
          {
            num: "3.3",
            title: "Safe hook installer with backups",
            body: "kakuin hooks install creates timestamped .bak files, scopes strictly to Kakuin entries, and uninstalls cleanly.",
            cmd: "kakuin hooks install --ai claude,antigravity",
          },
          {
            num: "3.4",
            title: "Live 3D office & replay",
            body: "kakuin ui serves the embedded Next.js 3D floor plan offline on 127.0.0.1:8765 with door gates, VETO locks, and timeline scrub.",
            cmd: "kakuin ui --port 8765",
          },
        ],
        analyticsTitle: "Runtime telemetry",
        chartLabel: "Hook latency per tool call (ms)",
        rustLabel: "Rust 1.5 ms",
        pythonLabel: "Python 22 ms",
        kpis: [
          { value: "1.8MB", label: "single binary" },
          { value: "1.5ms", label: "hook latency" },
          { value: "13/13", label: "cli tests" },
        ],
        feedTitle: "Live events.ndjson",
        feedCountPrefix: "",
        feedCountSuffix: " events sealed this run",
        feedEvents: [
          { role: "verifier", detail: "AC-1 backed by test/cli.rs", kind: "seal" },
          { role: "gate", detail: "cargo fmt --check · exit 0", kind: "pass" },
          { role: "hook", detail: "PreToolUse · edit_file (1.4 ms)", kind: "hook" },
          { role: "security", detail: "SAST secret scan · clean", kind: "pass" },
          { role: "reviewer", detail: "AC-2 diff verified · 角印", kind: "seal" },
          { role: "hook", detail: "PostToolUse · run_command (1.6 ms)", kind: "hook" },
          { role: "sre-release", detail: "Rollback steps verified", kind: "pass" },
        ],
      },
    },
    guide: {
      kanji: "道",
      eyebrow: "ENGINEERING FIELD GUIDE",
      h2: "The Kakuin field guide",
      h2Brush: "field guide",
      sub: "Four concise chapters covering the exact protocol behind Kakuin's roles, gates, and evidence tracing.",
      cta: "Copy quickstart",
      shelfCta: "Open CLI reference",
      close: "Close",
      copy: "Copy snippet",
      copied: "Copied!",
      chapters: [
        {
          roman: "I",
          title: "How to Triage",
          subtitle: "JEV risk tiers & SPEC",
          readLabel: "Read chapter I",
          summary: "Never jump straight into edits when ambiguity is high. JEV outputs typed JSON classifying risk tier and ambiguous dimensions so the agent asks at most three targeted questions before writing SPEC.md.",
          rules: [
            "Classify finite decisions (type, tier, ambiguity) deterministically before planning.",
            "Write measurable acceptance criteria (AC-1..n) before assigning roles.",
            "Pick low (2 roles), standard (5 roles), or high (8 roles) proportionally to blast radius.",
          ],
          snippetTitle: "Triage & Plan",
          snippet: "kakuin jev --task \"Add idempotency key to webhook\"\nkakuin plan --tier high --json",
          sourceRef: "docs/commands.md · data/roles/requirements.md",
        },
        {
          roman: "II",
          title: "How to Separate",
          subtitle: "Maker ≠ Checker roles",
          readLabel: "Read chapter II",
          summary: "An agent that writes code and grades its own test suite produces false confidence. Kakuin splits spec authoring, test design, implementation, verification, and review into distinct role files.",
          rules: [
            "Test Engineer derives tests directly from SPEC/AC, not from the implementation diff.",
            "Implementer never marks its own work ready to ship.",
            "Reviewer sees only the diff and the acceptance criteria.",
          ],
          snippetTitle: "Invoke inside IDE",
          snippet: "# Claude Code / Antigravity\n/team-dev <requirement>\n\n# Codex CLI\n$team-dev <requirement>",
          sourceRef: "docs/sources.md · docs/targets.md",
        },
        {
          roman: "III",
          title: "How to Gate",
          subtitle: "Deterministic exit codes",
          readLabel: "Read chapter III",
          summary: "Confidence is cheap; exit codes are real. Every check lives in .team/project.json as a shell command with a 15-minute timeout. Missing commands stay unverified.",
          rules: [
            "Embed thresholds directly in commands (e.g. pytest --cov-fail-under=90).",
            "Treat unconfigured checks as unverified — never silently passed.",
            "Run kakuin doctor after setup to detect missing tools early.",
          ],
          snippetTitle: "Doctor & Gate",
          snippet: "kakuin doctor\nkakuin gate --tier standard --json",
          sourceRef: "docs/commands.md · src/engine.rs",
        },
        {
          roman: "IV",
          title: "How to Seal",
          subtitle: "AC → evidence & veto",
          readLabel: "Read chapter IV",
          summary: "A Japanese kakuin seal makes a document official. In Kakuin, a run is sealed only when kakuin trace confirms every AC has passing test or log evidence and zero vetoes remain active.",
          rules: [
            "Exit 0 = all ACs sealed with evidence and zero active vetoes.",
            "Exit 1 = missing, invalid, or failing evidence.",
            "Exit 2 = hard VETO triggered by reviewer, security, or sre-release.",
          ],
          snippetTitle: "Trace & Inspect",
          snippet: "kakuin trace --spec SPEC.md --verdicts verdicts/ --json\nkakuin ui --port 8765",
          sourceRef: "docs/events.md · docs/ui.md",
        },
      ],
    },
    night: {
      kanji: "具",
      eyebrow: "CONTROL & ECOSYSTEM",
      h2: "Strict control over every tool call",
      tabs: [
        {
          title: "You stay in charge. Veto roles block unsafe merges.",
          body: "Review deterministic checks and veto gates in real time. Nothing seals until evidence passes and blockers clear.",
          windowTitle: "kakuin-core / Gate & Veto Approvals",
        },
        {
          title: "Run independent sub-agents in parallel waves.",
          body: "Architect unblocks Implementer and Test Engineer together while Security and SRE prepare release checks.",
          windowTitle: "kakuin-core / Parallel Wave Execution",
        },
        {
          title: "Safe, idempotent generator for every repo.",
          body: "Edited files get a .proposed copy, marker blocks update cleanly, hooks back up first, and project.json stays untouched.",
          windowTitle: "kakuin-core / Generator Safety Graph",
        },
      ],
      approvals: [
        { title: "cargo clippy -- -D warnings", meta: "gate · lint · exit 0", action: "Seal", veto: "Veto", approved: "Sealed", vetoed: "Vetoed" },
        { title: "security · SAST secret scan", meta: "veto role · high tier", action: "Seal", veto: "Veto", approved: "Sealed", vetoed: "Vetoed" },
        { title: "reviewer · AC-2 diff scope", meta: "maker ≠ checker · diff", action: "Seal", veto: "Veto", approved: "Sealed", vetoed: "Vetoed" },
        { title: "sre-release · rollback check", meta: "veto role · checklist", action: "Seal", veto: "Veto", approved: "Sealed", vetoed: "Vetoed" },
      ],
      waveTasks: [
        { role: "implementer", task: "Implement src/engine.rs gate runner", pct: 92, exit: "running" },
        { role: "test-engineer", task: "Write tests/cli.rs AC-1..3 assertions", pct: 100, exit: "exit 0" },
        { role: "security", task: "Inspect loopback CSRF & Origin guard", pct: 100, exit: "exit 0" },
        { role: "verifier", task: "Link logs & test outputs to verdicts/", pct: 68, exit: "pending" },
      ],
      generatorNodes: {
        trigger: "kakuin init",
        triggerSub: "Auto-detects AI tools",
        core: "Safe Planner",
        coreSub: "Idempotent · no clobber",
        outputs: [
          { title: "Marker Blocks", note: "AGENTS.md / CLAUDE.md" },
          { title: ".proposed Copy", note: "Keeps user edits intact" },
          { title: "Hook Backup", note: ".bak-<timestamp> saved" },
        ],
        pills: ["project.json untouched", "MSRV 1.75+", "Offline ready", "Zero async runtime"],
      },
      marquee: [
        "cargo test",
        "cargo clippy",
        "pytest",
        "eslint",
        "semgrep",
        "gitleaks",
        "Claude Hooks",
        "Antigravity Hooks",
        "Codex TOML",
        "3D Office",
        "events.ndjson",
        "JSON Schema",
      ],
    },
    solver: {
      kanji: "門",
      eyebrow: "UNIVERSAL GATES",
      h2: "Verify every gate across any stack",
      h2Brush: "any stack",
      sub: "Swap shell commands in .team/project.json to seal Rust binaries, Next.js apps, APIs, databases, and release pipelines with the same evidence contract.",
      agentTitle: "Trace verifier",
      workingPrefix: "sealing",
      completeLabel: "All 81 checks sealed",
      legendTitle: "ONE BOX PER STACK",
      pause: "Pause",
      play: "Resume",
      reset: "Reset",
      stacks: [
        "Rust CLI",
        "Next.js",
        "Python",
        "Go API",
        "Postgres",
        "Docker",
        "CI / CD",
        "Security",
        "Infra",
      ],
    },
    footer: {
      kanji: "社",
      h2: "Run an AI team that signs off only with evidence",
      h2Brush: "with evidence",
      colWorkflow: ["Triage", "Gate", "Trace", "Guide"],
      colLinksA: [
        { label: "Home", href: "#top" },
        { label: "Topology", href: "#platform" },
        { label: "Controls", href: "#tools" },
        { label: "Matrix", href: "#matrix" },
      ],
      colLinksB: [
        { label: "Docs", href: "#guide" },
        { label: "CLI Reference", href: "#guide" },
        { label: "MIT License", href: "#footer" },
        { label: "Alpha 0.2", href: "#footer" },
      ],
      badgePrefix: "All sign-offs sealed under",
      badgeLabel: "Exit Code 0",
      badgeSuffix: "deterministic gates",
      copyright: "© 2026 Kakuin (角印) · Open-source MIT kit",
      cardBody: "Kakuin is a 1.8 MB Rust engineering kit that turns AI coding agents into an evidence-first team.",
      cardCta: "Install Kakuin",
      grassNote: "Sealed with 角印 · Kakuin Engineering Kit",
    },
    modal: {
      title: "Install Kakuin (角印)",
      subtitle: "Single 1.8 MB Rust binary · works offline · MSRV 1.75+",
      close: "Close",
      copy: "Copy",
      copied: "Copied",
      invokeLabel: "Run inside your IDE",
      steps: [
        { label: "1. Install binary", cmd: "cargo install --git https://github.com/OWNER/kakuin" },
        { label: "2. Initialize kit", cmd: "cd your-project && kakuin init" },
        { label: "3. Verify setup", cmd: "kakuin doctor" },
        { label: "4. Live hooks (optional)", cmd: "kakuin hooks install" },
        { label: "5. Open 3D Office", cmd: "kakuin ui --port 8765" },
      ],
      targetNotes: {
        claude: "Run /team-dev <requirement> — spawns sub-agents from .claude/agents/team-<role>.md",
        codex: "Run $team-dev <requirement> — ask Codex to spawn .codex/agents/team_<role>.toml",
        antigravity: "Run /team-dev <requirement> — delegates roles via native invoke_subagent",
        generic: "Uses Agent Skills + AGENTS.md marker blocks for any compatible AI coding tool",
      },
    },
  },
  vi: {
    meta: {
      brand: "Kakuin",
      kanji: "角印",
      tagline: "Đội AI engineering chỉ ký duyệt khi có bằng chứng.",
    },
    nav: {
      workflowGroup: "Quy trình",
      triage: "Phân loại",
      gate: "Cổng kiểm",
      trace: "Truy vết",
      guide: "Cẩm nang",
      tools: "Kiểm soát",
      matrix: "Ma trận",
      cta: "Cài Kakuin",
    },
    hero: {
      h1: "Kakuin biến một AI agent thành cả đội ngũ kỹ sư",
      sub: "Sub-agent theo vai trò, cổng kiểm định xác định và truy vết bằng chứng gói gọn trong một binary Rust 1.8 MB.",
      primaryCta: "Cài Kakuin",
      secondaryCta: "Xem quy trình",
      timeLabels: {
        morning: "Sáng",
        day: "Trưa",
        sunset: "Hoàng hôn",
        night: "Đêm",
      },
      toasts: [
        { role: "architect", task: "SPEC.md · AC-1..4", state: "Đã đóng dấu", ok: true },
        { role: "implementer", task: "diff src/engine.rs", state: "Đang chạy" },
        { role: "test-engineer", task: "13/13 test CLI", state: "Exit 0", ok: true },
        { role: "gate", task: "cargo clippy -D warnings", state: "Đạt", ok: true },
        { role: "security", task: "Quét SAST & secret", state: "Sạch", ok: true },
        { role: "verifier", task: "Bằng chứng log AC-3", state: "角印", ok: true },
        { role: "reviewer", task: "Người làm ≠ người kiểm", state: "Đang duyệt" },
        { role: "sre-release", task: "Checklist rollback", state: "Sẵn sàng", ok: true },
      ],
    },
    targets: {
      hoverLabel: "Sao chép lệnh",
      copiedLabel: "Đã chép!",
      caption: "Binary Rust 1.8 MB · hook ≈1.5 ms · 13 test không cần model · chạy hoàn toàn offline",
      items: [
        {
          id: "claude",
          name: "Claude Code",
          trigger: "/team-dev",
          cmd: "kakuin init --ai claude",
          note: ".claude/skills/ + .claude/agents/ + hook settings",
          subagent: ".claude/agents/team-<role>.md",
        },
        {
          id: "codex",
          name: "Codex CLI",
          trigger: "$team-dev",
          cmd: "kakuin init --ai codex",
          note: ".agents/skills/ + .codex/agents/*.toml",
          subagent: ".codex/agents/team_<role>.toml",
        },
        {
          id: "antigravity",
          name: "Antigravity",
          trigger: "/team-dev",
          cmd: "kakuin init --ai antigravity",
          note: ".agents/skills/ + invoke_subagent + hooks.json",
          subagent: "invoke_subagent + file role",
        },
        {
          id: "generic",
          name: "Generic Kit",
          trigger: "AGENTS.md",
          cmd: "kakuin init --ai generic",
          note: "Agent Skills + marker block trong AGENTS.md",
          subagent: "Đặc tả vai trò đa công cụ",
        },
      ],
    },
    platform: {
      eyebrow: "KIẾN TRÚC ĐỘI NGŨ",
      h2Lead: "Kakuin là hệ điều hành cho đội ngũ AI engineering",
      h2Muted: "không gì được phép ship nếu thiếu ",
      h2Brush: "bằng chứng xác thực",
      workspace: "kakuin-core",
      branch: "main · tier: standard",
      hubLabel: "Kakuin",
      vetoBadge: "VETO",
      chatTitle: "Hộp Thư Xác Định",
      chatSubtitle: "Phân loại JEV · luồng hook",
      chatPlaceholder: "Thử bấm một lệnh mẫu bên dưới…",
      chatSend: "Chạy",
      sampleChips: [
        {
          label: "/team-dev",
          cmd: "kakuin jev --task \"Thêm kiểm tra HMAC webhook\"",
          output: [
            "tier: high · rủi ro: bảo mật + hợp đồng API",
            "handoff: 2 câu hỏi làm rõ chờ xác nhận",
            "roles: architect → security ‖ sre → impl ‖ test → verify → veto",
          ],
        },
        {
          label: "kakuin gate",
          cmd: "kakuin gate --tier standard",
          output: [
            "build   exit 0 (420 ms)",
            "lint    exit 0 (190 ms)",
            "test    exit 0 (13/13 đạt)",
            "chưa kiểm chứng: sast (chưa cấu hình ≠ đạt)",
          ],
        },
        {
          label: "kakuin trace",
          cmd: "kakuin trace --spec SPEC.md --verdicts verdicts/",
          output: [
            "AC-1  test/cli.rs::gate_exit   ĐÓNG DẤU 角印",
            "AC-2  log/sast.json            ĐÓNG DẤU 角印",
            "veto: 0 đang mở · exit 0",
          ],
        },
      ],
      roles: [
        {
          id: "requirements",
          label: "Requirements",
          short: "REQ",
          count: 3,
          angleDeg: -90,
          radiusPct: 38,
          tier: "standard",
          desc: "Hỏi tối đa 3 câu làm rõ điểm mơ hồ rồi viết SPEC.md kèm tiêu chí AC-1..n kiểm chứng được.",
          output: "SPEC.md · AC-1..n",
          handoff: "Bàn giao AC cố định cho Architect & Test Engineer",
          status: "Đã đóng dấu",
        },
        {
          id: "architect",
          label: "Architect",
          short: "ARC",
          count: 4,
          angleDeg: -45,
          radiusPct: 38,
          tier: "standard",
          desc: "Vạch ranh giới module gọn nhẹ, hợp đồng dữ liệu và kế hoạch DAG song song trước khi code.",
          output: "plan.json · sóng DAG",
          handoff: "Mở khóa Implementer ‖ Test Engineer chạy song song",
          status: "Đã đóng dấu",
        },
        {
          id: "implementer",
          label: "Implementer",
          short: "IMP",
          count: 4,
          angleDeg: 0,
          radiusPct: 39,
          tier: "low",
          desc: "Viết code tối giản đúng phạm vi SPEC.md. Tuyệt đối không tự duyệt phần mình làm.",
          output: "git diff · verdict.json",
          handoff: "Chuyển diff sang Verifier & Reviewer",
          status: "Đang chạy",
        },
        {
          id: "test-engineer",
          label: "Test Engineer",
          short: "TST",
          count: 3,
          angleDeg: 45,
          radiusPct: 38,
          tier: "standard",
          desc: "Thiết kế test độc lập từ SPEC/AC, không phụ thuộc vào cách code của implementer.",
          output: "tests/* · bằng chứng AC",
          handoff: "Đẩy exit code vào cổng gate xác định",
          status: "Đã đóng dấu",
        },
        {
          id: "verifier",
          label: "Verifier",
          short: "VER",
          count: 2,
          angleDeg: 90,
          radiusPct: 38,
          tier: "low",
          desc: "Chạy độc lập gate & trace. Đối chiếu từng AC với bằng chứng test/log thực tế.",
          output: "trace exit 0 / 1 / 2",
          handoff: "Đóng dấu 角印 khi đủ bằng chứng đạt",
          status: "Chờ lượt",
        },
        {
          id: "reviewer",
          label: "Reviewer",
          short: "REV",
          count: 5,
          veto: true,
          angleDeg: 135,
          radiusPct: 38,
          tier: "standard",
          desc: "Chỉ xem diff + SPEC. Giữ chuẩn repo và nắm quyền VETO khóa cửa release.",
          output: "review verdict (VETO)",
          handoff: "Khóa tòa nhà nếu vi phạm bất biến",
          status: "Có quyền Veto",
        },
        {
          id: "security",
          label: "Security",
          short: "SEC",
          count: 4,
          veto: true,
          angleDeg: 180,
          radiusPct: 39,
          tier: "high",
          desc: "Soi bề mặt tấn công, phân quyền, secret và kết quả SAST/SCA. Có quyền VETO.",
          output: "security verdict (VETO)",
          handoff: "Chặn merge khi còn lỗ hổng chưa xử lý",
          status: "Có quyền Veto",
        },
        {
          id: "sre-release",
          label: "SRE Release",
          short: "SRE",
          count: 2,
          veto: true,
          angleDeg: -135,
          radiusPct: 38,
          tier: "high",
          desc: "Kiểm tra rollback, giám sát, migration và an toàn triển khai. Có quyền VETO.",
          output: "release verdict (VETO)",
          handoff: "Ký xác nhận checklist sẵn sàng phát hành",
          status: "Có quyền Veto",
        },
      ],
      props: [
        {
          title: "Người làm ≠ người kiểm —",
          body: "Test xuất phát từ SPEC chứ không từ implementer. Reviewer chỉ đọc diff và tiêu chí nghiệm thu.",
        },
        {
          title: "Gate là code thật —",
          body: "Đạt hay trượt chỉ đến từ exit code lệnh shell. Mục chưa cấu hình luôn báo chưa kiểm chứng, không bao giờ tính là đạt.",
        },
        {
          title: "Đa nền tảng IDE —",
          body: "Một nguồn sự thật tại data/ sinh file skill, sub-agent và hook chuẩn cho Claude Code, Codex và Antigravity.",
        },
      ],
      offsetPrompt: "Muốn cài bộ lệnh & vai trò này vào dự án của bạn?",
      offsetCta: "Mở hướng dẫn nhanh",
    },
    pillars: {
      kanji: "業",
      eyebrow: "CÁCH KAKUIN VẬN HÀNH",
      h2Lead: "Bạn chốt yêu cầu. ",
      h2Muted: "Kakuin khóa chặt bằng chứng xung quanh.",
      triage: {
        id: "triage",
        kanji: "始",
        eyebrow: "1.0 — PHÂN LOẠI & SPEC",
        heading: "Phân loại rủi ro trước khi sửa một dòng code",
        accentWord: "trước khi",
        lead: "JEV chấm điểm độ mơ hồ và tier rủi ro bằng JSON, hỏi tối đa 3 câu cốt lõi rồi lập sóng DAG vừa vặn với mức ảnh hưởng.",
        items: [
          {
            num: "1.1",
            title: "Phân loại rủi ro có kiểu dữ liệu (JEV)",
            body: "Tách lựa chọn hữu hạn (loại task, tier rủi ro, chiều mơ hồ) khỏi phần sáng tạo của LLM và trả về JSON xác định.",
            cmd: "kakuin jev --task \"Thêm middleware xác thực\"",
          },
          {
            num: "1.2",
            title: "Tối đa 3 câu hỏi làm rõ",
            body: "Ngừng đoán mò khi yêu cầu còn mờ. Hỏi đúng trọng tâm rồi chốt SPEC.md với AC-1..n đo lường được.",
          },
          {
            num: "1.3",
            title: "Định cỡ đội theo tier rủi ro",
            body: "Low chạy 2 role. Standard chạy 5 role. High bật cả Security và SRE Release trước khi code lẫn trước khi ký duyệt.",
            cmd: "kakuin plan --tier standard --json",
          },
          {
            num: "1.4",
            title: "Vòng sửa có giới hạn",
            body: "Check trượt hoặc bị VETO sẽ quay về role phụ trách trong giới hạn max_rework để agent không lặp vô hạn.",
          },
        ],
        columns: [
          {
            title: "Low",
            count: 2,
            total: 2,
            items: [
              { label: "implementer", icon: "IMP", done: true },
              { label: "verifier", icon: "VER", done: true },
            ],
          },
          {
            title: "Standard",
            count: 5,
            total: 5,
            items: [
              { label: "architect", icon: "ARC", done: true },
              { label: "implementer", icon: "IMP", done: true },
              { label: "test-engineer", icon: "TST", done: true },
              { label: "verifier", icon: "VER", done: true },
              { label: "reviewer ⚑", icon: "REV", done: true },
            ],
          },
          {
            title: "High",
            count: 6,
            total: 8,
            items: [
              { label: "architect", icon: "ARC", done: true },
              { label: "security ⚑", icon: "SEC", done: true },
              { label: "sre-release ⚑", icon: "SRE", done: true },
              { label: "implementer", icon: "IMP", done: true },
              { label: "test-engineer", icon: "TST", done: true },
              { label: "verifier", icon: "VER", done: true },
              { label: "reviewer ⚑", icon: "REV" },
              { label: "final veto", icon: "角印" },
            ],
          },
        ],
      },
      gate: {
        id: "gate",
        kanji: "検",
        eyebrow: "2.0 — CODE & CỔNG GATE",
        heading: "Để exit code quyết định đạt hay trượt",
        accentWord: "exit code",
        lead: "Khai báo lệnh build, lint, test, coverage, SAST và SCA một lần trong .team/project.json. Mọi lần chạy đều kiểm định giống hệt nhau.",
        items: [
          {
            num: "2.1",
            title: "Một cấu hình tại .team/project.json",
            body: "Bộ sinh file an toàn không bao giờ ghi đè project.json của bạn. Mỗi mục là một lệnh shell thuần với timeout 15 phút.",
          },
          {
            num: "2.2",
            title: "Chưa kiểm chứng ≠ đã đạt",
            body: "Lệnh chưa cấu hình sẽ fail-closed thành unverified trừ khi bạn chủ động truyền cờ --allow-unverified.",
            cmd: "kakuin gate --tier standard",
          },
          {
            num: "2.3",
            title: "Ba chốt chặn có quyền VETO",
            body: "Chỉ Reviewer, Security và SRE Release mới có quyền veto. Một phiếu veto khóa toàn bộ cửa văn phòng 3D và trả exit 2.",
          },
          {
            num: "2.4",
            title: "Không tốn token model để chạy gate",
            body: "13 bài test tích hợp Rust và cổng gate cục bộ chạy thẳng trên CLI, không cần mạng hay gọi LLM.",
          },
        ],
        draftTitle: ".team/project.json",
        reportTitle: "Báo cáo Gate · standard",
        passRateLabel: "100%",
        rerunBtn: "Chạy lại gate",
        runningBtn: "Đang quét…",
        checks: [
          { key: "build", cmd: "cargo build --locked", ms: "420 ms", status: "exit 0" },
          { key: "lint", cmd: "cargo clippy -- -D warnings", ms: "190 ms", status: "exit 0" },
          { key: "test", cmd: "cargo test --all-targets", ms: "1.1 s", status: "exit 0" },
          { key: "fmt", cmd: "cargo fmt --check", ms: "85 ms", status: "exit 0" },
        ],
        metrics: [
          { label: "Lệnh kiểm", value: "4" },
          { label: "Đạt", value: "4" },
          { label: "Trượt", value: "0" },
          { label: "Chưa kiểm", value: "0" },
        ],
      },
      trace: {
        id: "trace",
        kanji: "証",
        eyebrow: "3.0 — TRUY VẾT & ĐÓNG DẤU",
        heading: "Truy vết từng AC về đúng bằng chứng thật",
        accentWord: "bằng chứng thật",
        lead: "Lời báo 'xong rồi' không có giá trị. Mọi AC phải có test hoặc log đạt kèm theo — giám sát trực tiếp qua hook Rust 1.5 ms.",
        items: [
          {
            num: "3.1",
            title: "Ma trận AC → bằng chứng",
            body: "kakuin trace đối chiếu SPEC.md với verdict JSON và trả exit 0 (đã đóng dấu), 1 (thiếu/trượt), hoặc 2 (bị veto).",
            cmd: "kakuin trace --spec SPEC.md --verdicts verdicts/",
          },
          {
            num: "3.2",
            title: "Chi phí hook chỉ ≈1.5 ms",
            body: "Hook chạy trên mỗi tool call của agent. Viết lại bằng Rust giúp giảm độ trễ từ ≈22 ms (Python) xuống ≈1.5 ms.",
          },
          {
            num: "3.3",
            title: "Cài hook an toàn kèm sao lưu",
            body: "kakuin hooks install tự sao lưu .bak theo timestamp, chỉ ghi mục của Kakuin và gỡ sạch bằng uninstall.",
            cmd: "kakuin hooks install --ai claude,antigravity",
          },
          {
            num: "3.4",
            title: "Văn phòng 3D & máy thời gian",
            body: "kakuin ui phục vụ ứng dụng Next.js 3D nhúng sẵn tại 127.0.0.1:8765 offline với cửa gate, khóa VETO và thanh tua replay.",
            cmd: "kakuin ui --port 8765",
          },
        ],
        analyticsTitle: "Thông số runtime",
        chartLabel: "Độ trễ hook mỗi tool call (ms)",
        rustLabel: "Rust 1.5 ms",
        pythonLabel: "Python 22 ms",
        kpis: [
          { value: "1.8MB", label: "binary duy nhất" },
          { value: "1.5ms", label: "độ trễ hook" },
          { value: "13/13", label: "test CLI" },
        ],
        feedTitle: "Luồng events.ndjson",
        feedCountPrefix: "",
        feedCountSuffix: " sự kiện đã đóng dấu",
        feedEvents: [
          { role: "verifier", detail: "AC-1 có bằng chứng test/cli.rs", kind: "seal" },
          { role: "gate", detail: "cargo fmt --check · exit 0", kind: "pass" },
          { role: "hook", detail: "PreToolUse · edit_file (1.4 ms)", kind: "hook" },
          { role: "security", detail: "Quét SAST & secret · sạch", kind: "pass" },
          { role: "reviewer", detail: "Đã kiểm diff AC-2 · 角印", kind: "seal" },
          { role: "hook", detail: "PostToolUse · run_command (1.6 ms)", kind: "hook" },
          { role: "sre-release", detail: "Đã duyệt bước rollback", kind: "pass" },
        ],
      },
    },
    guide: {
      kanji: "道",
      eyebrow: "CẨM NANG KỸ THUẬT",
      h2: "Cẩm nang Kakuin",
      h2Brush: "Cẩm nang",
      sub: "Bốn chương súc tích về cách Kakuin tổ chức vai trò, cổng kiểm định và quy trình đóng dấu bằng chứng.",
      cta: "Chép lệnh cài nhanh",
      shelfCta: "Xem bảng lệnh CLI",
      close: "Đóng",
      copy: "Chép đoạn mã",
      copied: "Đã chép!",
      chapters: [
        {
          roman: "I",
          title: "Cách Phân Loại",
          subtitle: "Tier JEV & SPEC.md",
          readLabel: "Đọc chương I",
          summary: "Đừng lao vào sửa code khi yêu cầu còn mơ hồ. JEV xuất JSON phân loại tier rủi ro để agent hỏi tối đa 3 câu sắc bén trước khi khóa SPEC.md.",
          rules: [
            "Tách các quyết định hữu hạn (loại task, tier, chiều mơ hồ) trước khi lập kế hoạch.",
            "Viết tiêu chí nghiệm thu đo được (AC-1..n) trước khi giao role.",
            "Chọn low (2 role), standard (5 role), hoặc high (8 role) đúng mức rủi ro.",
          ],
          snippetTitle: "Phân loại & Lập kế hoạch",
          snippet: "kakuin jev --task \"Thêm idempotency key cho webhook\"\nkakuin plan --tier high --json",
          sourceRef: "docs/commands.md · data/roles/requirements.md",
        },
        {
          roman: "II",
          title: "Cách Tách Vai",
          subtitle: "Người làm ≠ Người kiểm",
          readLabel: "Đọc chương II",
          summary: "Một agent vừa code vừa tự chấm bài dễ tạo cảm giác an toàn giả. Kakuin tách biệt rõ thiết kế test, lập trình, kiểm định và review thành các file role độc lập.",
          rules: [
            "Test Engineer viết test trực tiếp từ SPEC/AC, không nhìn theo cách code.",
            "Implementer không bao giờ tự ký duyệt đầu ra của mình.",
            "Reviewer chỉ đọc diff và tiêu chí nghiệm thu.",
          ],
          snippetTitle: "Gọi trong IDE",
          snippet: "# Claude Code / Antigravity\n/team-dev <yêu cầu>\n\n# Codex CLI\n$team-dev <yêu cầu>",
          sourceRef: "docs/sources.md · docs/targets.md",
        },
        {
          roman: "III",
          title: "Cách Dựng Gate",
          subtitle: "Exit code xác định",
          readLabel: "Đọc chương III",
          summary: "Lời tự tin thì rẻ, exit code mới là thật. Mọi check nằm trong .team/project.json dưới dạng lệnh shell với timeout 15 phút. Check thiếu luôn là unverified.",
          rules: [
            "Đặt ngưỡng trực tiếp trong lệnh (vd. pytest --cov-fail-under=90).",
            "Coi lệnh chưa cấu hình là chưa kiểm chứng — không bao giờ âm thầm tính là đạt.",
            "Chạy kakuin doctor sau khi init để bắt sớm thiếu công cụ.",
          ],
          snippetTitle: "Doctor & Gate",
          snippet: "kakuin doctor\nkakuin gate --tier standard --json",
          sourceRef: "docs/commands.md · src/engine.rs",
        },
        {
          roman: "IV",
          title: "Cách Đóng Dấu",
          subtitle: "AC → bằng chứng & veto",
          readLabel: "Đọc chương IV",
          summary: "Con dấu vuông 角印 biến một văn bản thành chính thức. Trong Kakuin, một run chỉ hoàn tất khi kakuin trace xác nhận mọi AC đều có bằng chứng test/log đạt và không còn veto.",
          rules: [
            "Exit 0 = toàn bộ AC đã đóng dấu bằng chứng và 0 veto đang mở.",
            "Exit 1 = thiếu bằng chứng, sai định dạng hoặc test trượt.",
            "Exit 2 = bị VETO bởi reviewer, security hoặc sre-release.",
          ],
          snippetTitle: "Truy vết & Xem 3D",
          snippet: "kakuin trace --spec SPEC.md --verdicts verdicts/ --json\nkakuin ui --port 8765",
          sourceRef: "docs/events.md · docs/ui.md",
        },
      ],
    },
    night: {
      kanji: "具",
      eyebrow: "KIỂM SOÁT & HỆ SINH THÁI",
      h2: "Kiểm soát chặt từng lời gọi công cụ",
      tabs: [
        {
          title: "Bạn giữ quyền duyệt. Role veto chặn merge rủi ro.",
          body: "Theo dõi các check xác định và cửa veto trực tiếp. Không mục nào được đóng dấu nếu bằng chứng trượt hoặc còn blocker.",
          windowTitle: "kakuin-core / Duyệt Gate & Veto",
        },
        {
          title: "Chạy nhiều sub-agent độc lập theo sóng song song.",
          body: "Architect mở khóa đồng thời Implementer và Test Engineer trong khi Security và SRE chuẩn bị checklist.",
          windowTitle: "kakuin-core / Thực thi Sóng Song Song",
        },
        {
          title: "Bộ sinh file an toàn & lũy đẳng cho mọi repo.",
          body: "File đã chỉnh được xuất bản .proposed, marker block cập nhật sạch, hook luôn backup trước và project.json không bao giờ bị đụng.",
          windowTitle: "kakuin-core / Sơ đồ An Toàn Generator",
        },
      ],
      approvals: [
        { title: "cargo clippy -- -D warnings", meta: "gate · lint · exit 0", action: "Đóng dấu", veto: "Veto", approved: "Đã ký", vetoed: "Bị veto" },
        { title: "security · quét secret SAST", meta: "veto role · high tier", action: "Đóng dấu", veto: "Veto", approved: "Đã ký", vetoed: "Bị veto" },
        { title: "reviewer · phạm vi diff AC-2", meta: "người làm ≠ kiểm", action: "Đóng dấu", veto: "Veto", approved: "Đã ký", vetoed: "Bị veto" },
        { title: "sre-release · kiểm rollback", meta: "veto role · checklist", action: "Đóng dấu", veto: "Veto", approved: "Đã ký", vetoed: "Bị veto" },
      ],
      waveTasks: [
        { role: "implementer", task: "Triển khai bộ chạy gate src/engine.rs", pct: 92, exit: "đang chạy" },
        { role: "test-engineer", task: "Viết test AC-1..3 trong tests/cli.rs", pct: 100, exit: "exit 0" },
        { role: "security", task: "Soi kiểm tra CSRF & Origin loopback", pct: 100, exit: "exit 0" },
        { role: "verifier", task: "Gắn log & kết quả test vào verdicts/", pct: 68, exit: "chờ" },
      ],
      generatorNodes: {
        trigger: "kakuin init",
        triggerSub: "Tự nhận diện công cụ AI",
        core: "Safe Planner",
        coreSub: "Lũy đẳng · không ghi đè",
        outputs: [
          { title: "Marker Blocks", note: "AGENTS.md / CLAUDE.md" },
          { title: "Bản .proposed", note: "Giữ nguyên chỉnh sửa của bạn" },
          { title: "Sao lưu Hook", note: "Lưu .bak-<timestamp>" },
        ],
        pills: ["Giữ nguyên project.json", "MSRV 1.75+", "Chạy offline", "Không async runtime"],
      },
      marquee: [
        "cargo test",
        "cargo clippy",
        "pytest",
        "eslint",
        "semgrep",
        "gitleaks",
        "Claude Hooks",
        "Antigravity Hooks",
        "Codex TOML",
        "Văn phòng 3D",
        "events.ndjson",
        "JSON Schema",
      ],
    },
    solver: {
      kanji: "門",
      eyebrow: "CỔNG KIỂM ĐA NỀN TẢNG",
      h2: "Kiểm định cổng gate trên mọi stack",
      h2Brush: "mọi stack",
      sub: "Chỉ cần thay lệnh shell trong .team/project.json để đóng dấu cho Rust CLI, Next.js, API, database và pipeline phát hành với cùng một chuẩn bằng chứng.",
      agentTitle: "Trace verifier",
      workingPrefix: "đang kiểm",
      completeLabel: "Đã đóng dấu đủ 81 ô",
      legendTitle: "MỖI CỤM MỘT STACK",
      pause: "Tạm dừng",
      play: "Tiếp tục",
      reset: "Đặt lại",
      stacks: [
        "Rust CLI",
        "Next.js",
        "Python",
        "Go API",
        "Postgres",
        "Docker",
        "CI / CD",
        "Security",
        "Infra",
      ],
    },
    footer: {
      kanji: "社",
      h2: "Vận hành đội AI chỉ ký duyệt khi có bằng chứng",
      h2Brush: "có bằng chứng",
      colWorkflow: ["Phân loại", "Cổng kiểm", "Truy vết", "Cẩm nang"],
      colLinksA: [
        { label: "Trang chủ", href: "#top" },
        { label: "Kiến trúc", href: "#platform" },
        { label: "Kiểm soát", href: "#tools" },
        { label: "Ma trận", href: "#matrix" },
      ],
      colLinksB: [
        { label: "Tài liệu", href: "#guide" },
        { label: "Lệnh CLI", href: "#guide" },
        { label: "Giấy phép MIT", href: "#footer" },
        { label: "Bản Alpha 0.2", href: "#footer" },
      ],
      badgePrefix: "Mọi chữ ký đều dựa trên",
      badgeLabel: "Exit Code 0",
      badgeSuffix: "cổng kiểm xác định",
      copyright: "© 2026 Kakuin (角印) · Bộ kit mã nguồn mở MIT",
      cardBody: "Kakuin là bộ kit Rust 1.8 MB biến AI coding agent thành đội ngũ làm việc dựa trên bằng chứng.",
      cardCta: "Cài Kakuin",
      grassNote: "Đóng dấu bởi 角印 · Kakuin Engineering Kit",
    },
    modal: {
      title: "Cài đặt Kakuin (角印)",
      subtitle: "Một binary Rust 1.8 MB · chạy offline · MSRV 1.75+",
      close: "Đóng",
      copy: "Chép",
      copied: "Đã chép",
      invokeLabel: "Chạy trong IDE của bạn",
      steps: [
        { label: "1. Cài đặt binary", cmd: "cargo install --git https://github.com/OWNER/kakuin" },
        { label: "2. Khởi tạo bộ kit", cmd: "cd your-project && kakuin init" },
        { label: "3. Kiểm tra cài đặt", cmd: "kakuin doctor" },
        { label: "4. Hook trực tiếp (tùy chọn)", cmd: "kakuin hooks install" },
        { label: "5. Mở Văn phòng 3D", cmd: "kakuin ui --port 8765" },
      ],
      targetNotes: {
        claude: "Chạy /team-dev <yêu cầu> — tự nạp sub-agent từ .claude/agents/team-<role>.md",
        codex: "Chạy $team-dev <yêu cầu> — nhắc Codex spawn .codex/agents/team_<role>.toml",
        antigravity: "Chạy /team-dev <yêu cầu> — điều phối sub-agent qua invoke_subagent",
        generic: "Dùng chuẩn Agent Skills + marker block AGENTS.md cho công cụ tương thích",
      },
    },
  },
};
