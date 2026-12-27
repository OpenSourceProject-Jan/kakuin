/** L2 infra: D1, Workers KV, and optional R2 persistence helpers. */
import {
  ALLOWED_CHECKS,
  CORE_ROLES,
  EXPERIMENTAL_ROLES,
  MAX_REWORK,
  evalTrace,
  extractAcs,
  type CheckKey,
  type Tier,
  type VerdictEvidence,
  type VerdictRecord,
  type VerdictStatus,
} from "../domain/engine.ts";
import { IDE_KV_PREFIX, nowSec, safeParseJson, type Env } from "../env.ts";
import { safeIdent, safeRunId } from "../http/security.ts";

export async function emitEvent(
  env: Env,
  type: string,
  payload: Record<string, unknown>,
  runId: string | null = null,
  role: string | null = null
) {
  const ts = nowSec();
  const full = { ts, type, ...payload };
  await env.DB.prepare(
    "INSERT INTO events (ts, run_id, event_type, role, payload_json) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(ts, runId, type, role, JSON.stringify(full))
    .run();
}

export async function listIdeSessions(
  env: Env
): Promise<Record<string, unknown>[]> {
  const listed = await env.IDE_KV.list({ prefix: IDE_KV_PREFIX, limit: 50 });
  const sessions: Record<string, unknown>[] = [];
  for (const k of listed.keys) {
    const val = await env.IDE_KV.get(k.name, "json");
    if (val && typeof val === "object")
      sessions.push(val as Record<string, unknown>);
  }
  return sessions;
}

export async function getPendingInboxCount(env: Env): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM inbox_messages WHERE status = 'pending'"
  ).first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

export async function getProjectCommands(
  env: Env
): Promise<Partial<Record<CheckKey, string>>> {
  const { results } = await env.DB.prepare(
    "SELECT check_key, command FROM project_checks"
  ).all<{ check_key: string; command: string }>();
  const map: Partial<Record<CheckKey, string>> = {};
  for (const r of results ?? []) {
    if (ALLOWED_CHECKS.includes(r.check_key as CheckKey)) {
      map[r.check_key as CheckKey] = r.command;
    }
  }
  return map;
}

export async function loadVerdictsForRun(
  env: Env,
  runId: string
): Promise<VerdictRecord[]> {
  const { results } = await env.DB.prepare(
    "SELECT task_id, role, status, summary, evidence_json, created_at FROM verdicts WHERE run_id = ? ORDER BY task_id ASC"
  )
    .bind(runId)
    .all<{
      task_id: string;
      role: string;
      status: VerdictStatus;
      summary: string;
      evidence_json: string;
      created_at: number;
    }>();
  return (results ?? []).map((r) => ({
    task_id: r.task_id,
    role: r.role,
    status: r.status,
    summary: r.summary,
    evidence: safeParseJson<VerdictEvidence[]>(r.evidence_json, []),
    created_at: r.created_at,
  }));
}

export async function getRunDetail(env: Env, runId: string) {
  if (!safeRunId(runId)) return null;
  const runRow = await env.DB.prepare(
    "SELECT id, task, tier, status, jev_json, spec_md, report_md, rework_count, created_at, updated_at FROM runs WHERE id = ?"
  )
    .bind(runId)
    .first<{
      id: string;
      task: string;
      tier: Tier;
      status: string;
      jev_json: string;
      spec_md: string;
      report_md: string;
      rework_count: number;
      created_at: number;
      updated_at: number;
    }>();
  if (!runRow) return null;

  const [tasksRes, verdicts, gateRes, inboxRes, eventsRes] = await Promise.all([
    env.DB.prepare(
      "SELECT task_id, role, mode, depends_on, wave, status, summary, updated_at FROM tasks WHERE run_id = ? ORDER BY wave ASC, task_id ASC"
    )
      .bind(runId)
      .all<{
        task_id: string;
        role: string;
        mode: string;
        depends_on: string;
        wave: number;
        status: string;
        summary: string;
        updated_at: number;
      }>(),
    loadVerdictsForRun(env, runId),
    env.DB.prepare(
      "SELECT id, run_id, tier, allow_unverified, ok, exit_code, results_json, created_at FROM gate_runs WHERE run_id = ? OR run_id IS NULL ORDER BY id DESC LIMIT 15"
    )
      .bind(runId)
      .all<{
        id: number;
        run_id: string | null;
        tier: Tier;
        allow_unverified: number;
        ok: number;
        exit_code: number;
        results_json: string;
        created_at: number;
      }>(),
    env.DB.prepare(
      "SELECT id, run_id, role, kind, text, source, status, acked_by, acked_at, reply, created_at FROM inbox_messages WHERE run_id = ? OR run_id IS NULL ORDER BY created_at DESC LIMIT 50"
    )
      .bind(runId)
      .all<{
        id: string;
        run_id: string | null;
        role: string;
        kind: string;
        text: string;
        source: string;
        status: string;
        acked_by: string | null;
        acked_at: string | null;
        reply: string | null;
        created_at: number;
      }>(),
    env.DB.prepare(
      "SELECT id, ts, run_id, event_type, role, payload_json FROM events WHERE run_id = ? OR run_id IS NULL ORDER BY id DESC LIMIT 60"
    )
      .bind(runId)
      .all<{
        id: number;
        ts: number;
        run_id: string | null;
        event_type: string;
        role: string | null;
        payload_json: string;
      }>(),
  ]);

  const verdictsMap: Record<string, VerdictRecord> = {};
  for (const v of verdicts) verdictsMap[v.task_id] = v;
  const acs = extractAcs(runRow.spec_md);
  const trace = evalTrace(runRow.spec_md, verdicts, runId);

  return {
    run: {
      id: runRow.id,
      task: runRow.task,
      tier: runRow.tier,
      status: runRow.status,
      jev: safeParseJson(runRow.jev_json, {}),
      spec_md: runRow.spec_md,
      report_md: runRow.report_md,
      rework_count: runRow.rework_count,
      max_rework: MAX_REWORK,
      created_at: runRow.created_at,
      updated_at: runRow.updated_at,
    },
    tasks: (tasksRes.results ?? []).map((t) => ({
      id: t.task_id,
      role: t.role,
      mode: t.mode,
      depends_on: safeParseJson<string[]>(t.depends_on, []),
      wave: t.wave,
      status: t.status,
      summary: t.summary,
      updated_at: t.updated_at,
    })),
    verdicts,
    verdicts_map: verdictsMap,
    acs,
    trace,
    gate_runs: (gateRes.results ?? []).map((g) => ({
      id: g.id,
      run_id: g.run_id,
      tier: g.tier,
      allow_unverified: g.allow_unverified !== 0,
      ok: g.ok !== 0,
      exit_code: g.exit_code,
      results: safeParseJson(g.results_json, {}),
      created_at: g.created_at,
    })),
    inbox: (inboxRes.results ?? []).map((m) => ({
      id: m.id,
      run: m.run_id,
      role: m.role,
      kind: m.kind,
      text: m.text,
      source: m.source,
      status: m.status,
      acked_by: m.acked_by,
      acked_at: m.acked_at,
      reply: m.reply,
      ts: m.created_at,
    })),
    events: (eventsRes.results ?? []).map((e) => {
      const p = safeParseJson<Record<string, unknown>>(e.payload_json, {});
      return { ts: e.ts, type: e.event_type, ...p };
    }),
  };
}

export interface SubagentOverride {
  enabled?: boolean;
  model?: "pro" | "flash" | "flash_lite";
  veto?: boolean;
  display_name?: string;
  custom_instructions?: string;
}

export interface CustomSubagent {
  id: string;
  display_name: string;
  model: "pro" | "flash" | "flash_lite";
  veto: boolean;
  enabled: boolean;
  description: string;
  custom_instructions: string;
}

export interface UserSubagentConfig {
  user: string;
  overrides: Record<string, SubagentOverride>;
  custom_roles: CustomSubagent[];
  updated_at: number | null;
}

const BUILTIN_ROLE_IDS = new Set([
  ...CORE_ROLES.map((r) => r.id),
  ...EXPERIMENTAL_ROLES.map((r) => r.id),
]);

export function validateUserId(raw: string | null | undefined): string | null {
  const uid = safeIdent(raw ?? "default", 32, "");
  return uid || null;
}

export async function listSubagentUsers(env: Env): Promise<string[]> {
  const set = new Set<string>(["default"]);
  try {
    const { results } = await env.DB.prepare(
      "SELECT user_id FROM user_subagent_configs ORDER BY user_id ASC"
    ).all<{ user_id: string }>();
    for (const r of results ?? []) {
      if (r.user_id) set.add(r.user_id);
    }
  } catch {
    // Migration may not yet be applied in older environments
  }
  return Array.from(set).sort();
}

export async function getUserSubagentConfig(
  env: Env,
  rawUserId: string | null | undefined
): Promise<
  | { ok: true; config: UserSubagentConfig }
  | { ok: false; status: number; error: string }
> {
  const uid = validateUserId(rawUserId);
  if (!uid) {
    return {
      ok: false,
      status: 400,
      error: "user_id không hợp lệ (a-z, A-Z, 0-9, -, _, tối đa 32 ký tự).",
    };
  }
  try {
    const row = await env.DB.prepare(
      "SELECT config_json, updated_at FROM user_subagent_configs WHERE user_id = ?"
    )
      .bind(uid)
      .first<{ config_json: string; updated_at: number }>();
    if (!row) {
      return {
        ok: true,
        config: {
          user: uid,
          overrides: {},
          custom_roles: [],
          updated_at: null,
        },
      };
    }
    const parsed = safeParseJson<Partial<UserSubagentConfig>>(
      row.config_json,
      {}
    );
    return {
      ok: true,
      config: {
        user: uid,
        overrides:
          parsed.overrides && typeof parsed.overrides === "object"
            ? parsed.overrides
            : {},
        custom_roles: Array.isArray(parsed.custom_roles)
          ? parsed.custom_roles
          : [],
        updated_at: row.updated_at ?? null,
      },
    };
  } catch {
    return {
      ok: true,
      config: { user: uid, overrides: {}, custom_roles: [], updated_at: null },
    };
  }
}

export async function saveUserSubagentConfig(
  env: Env,
  rawUserId: unknown,
  rawOverrides: unknown,
  rawCustomRoles: unknown
): Promise<
  | { ok: true; config: UserSubagentConfig }
  | { ok: false; status: number; error: string }
> {
  const uid = validateUserId(
    typeof rawUserId === "string" ? rawUserId : "default"
  );
  if (!uid) {
    return { ok: false, status: 400, error: "user_id không hợp lệ." };
  }
  if (
    !rawOverrides ||
    typeof rawOverrides !== "object" ||
    Array.isArray(rawOverrides)
  ) {
    return { ok: false, status: 400, error: "overrides phải là object JSON." };
  }
  if (!Array.isArray(rawCustomRoles)) {
    return {
      ok: false,
      status: 400,
      error: "custom_roles phải là array JSON.",
    };
  }
  if (rawCustomRoles.length > 20) {
    return {
      ok: false,
      status: 400,
      error: "Tối đa 20 custom sub-agent cho mỗi user.",
    };
  }

  const validModels = new Set(["pro", "flash", "flash_lite"]);
  const overrides: Record<string, SubagentOverride> = {};
  for (const [roleId, val] of Object.entries(
    rawOverrides as Record<string, unknown>
  )) {
    if (!BUILTIN_ROLE_IDS.has(roleId)) {
      return {
        ok: false,
        status: 400,
        error: `Role mặc định không hợp lệ: '${roleId}'.`,
      };
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) {
      return {
        ok: false,
        status: 400,
        error: `Cấu hình role '${roleId}' phải là object.`,
      };
    }
    const obj = val as Record<string, unknown>;
    if (roleId === "implementer" && obj.veto === true) {
      return {
        ok: false,
        status: 409,
        error:
          "Vi phạm Maker ≠ Checker: role 'implementer' không được cấp quyền VETO.",
      };
    }
    const entry: SubagentOverride = {};
    if (typeof obj.enabled === "boolean") entry.enabled = obj.enabled;
    if (typeof obj.model === "string") {
      if (!validModels.has(obj.model)) {
        return {
          ok: false,
          status: 400,
          error: `Model tier không hợp lệ: '${obj.model}'.`,
        };
      }
      entry.model = obj.model as "pro" | "flash" | "flash_lite";
    }
    if (typeof obj.veto === "boolean") entry.veto = obj.veto;
    if (typeof obj.display_name === "string" && obj.display_name.trim()) {
      entry.display_name = obj.display_name.trim().slice(0, 64);
    }
    if (typeof obj.custom_instructions === "string") {
      entry.custom_instructions = obj.custom_instructions.trim().slice(0, 2000);
    }
    if (Object.keys(entry).length > 0) overrides[roleId] = entry;
  }

  const customRoles: CustomSubagent[] = [];
  const seen = new Set<string>();
  for (const item of rawCustomRoles) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        status: 400,
        error: "Mỗi custom sub-agent phải là object JSON.",
      };
    }
    const obj = item as Record<string, unknown>;
    const rid = typeof obj.id === "string" ? obj.id.trim() : "";
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(rid)) {
      return {
        ok: false,
        status: 400,
        error: `ID custom sub-agent không hợp lệ: '${rid}'.`,
      };
    }
    if (BUILTIN_ROLE_IDS.has(rid)) {
      return {
        ok: false,
        status: 400,
        error: `ID '${rid}' trùng với role mặc định của Kakuin.`,
      };
    }
    if (seen.has(rid)) {
      return {
        ok: false,
        status: 400,
        error: `ID custom sub-agent bị trùng: '${rid}'.`,
      };
    }
    seen.add(rid);
    const model = typeof obj.model === "string" ? obj.model : "flash";
    if (!validModels.has(model)) {
      return {
        ok: false,
        status: 400,
        error: `Model tier không hợp lệ: '${model}'.`,
      };
    }
    customRoles.push({
      id: rid,
      display_name:
        typeof obj.display_name === "string" && obj.display_name.trim()
          ? obj.display_name.trim().slice(0, 64)
          : rid,
      model: model as "pro" | "flash" | "flash_lite",
      veto: obj.veto === true,
      enabled: obj.enabled !== false,
      description:
        typeof obj.description === "string"
          ? obj.description.trim().slice(0, 240)
          : "",
      custom_instructions:
        typeof obj.custom_instructions === "string"
          ? obj.custom_instructions.trim().slice(0, 2000)
          : "",
    });
  }

  const ts = nowSec();
  const config: UserSubagentConfig = {
    user: uid,
    overrides,
    custom_roles: customRoles,
    updated_at: ts,
  };
  await env.DB.prepare(
    `INSERT INTO user_subagent_configs (user_id, config_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`
  )
    .bind(uid, JSON.stringify({ overrides, custom_roles: customRoles }), ts)
    .run();
  await emitEvent(
    env,
    "subagents_config_updated",
    { user: uid, updated_at: ts },
    null,
    "main"
  );
  return { ok: true, config };
}

export async function deleteUserSubagentConfig(
  env: Env,
  rawUserId: string | null | undefined
): Promise<
  { ok: true; user: string } | { ok: false; status: number; error: string }
> {
  const uid = validateUserId(rawUserId);
  if (!uid) {
    return { ok: false, status: 400, error: "user_id không hợp lệ." };
  }
  await env.DB.prepare("DELETE FROM user_subagent_configs WHERE user_id = ?")
    .bind(uid)
    .run();
  await emitEvent(
    env,
    "subagents_config_updated",
    { user: uid, reset: true },
    null,
    "main"
  );
  return { ok: true, user: uid };
}

export async function buildRolesPayload(
  env: Env,
  rawUserId: string | null | undefined
) {
  const cfgRes = await getUserSubagentConfig(env, rawUserId);
  if (!cfgRes.ok) return cfgRes;
  const userCfg = cfgRes.config;
  const users = await listSubagentUsers(env);
  const { results } = await env.DB.prepare(
    `SELECT role,
            COUNT(*) AS total_tasks,
            SUM(CASE WHEN status = 'pass' THEN 1 ELSE 0 END) AS passed,
            SUM(CASE WHEN status = 'veto' THEN 1 ELSE 0 END) AS vetoes,
            SUM(CASE WHEN status = 'working' THEN 1 ELSE 0 END) AS working,
            MAX(updated_at) AS last_active
     FROM tasks
     GROUP BY role`
  ).all<{
    role: string;
    total_tasks: number;
    passed: number;
    vetoes: number;
    working: number;
    last_active: number | null;
  }>();
  const statsMap = new Map<
    string,
    {
      total_tasks: number;
      passed: number;
      vetoes: number;
      working: number;
      last_active: number | null;
    }
  >();
  for (const r of results ?? []) {
    statsMap.set(r.role, {
      total_tasks: Number(r.total_tasks ?? 0),
      passed: Number(r.passed ?? 0),
      vetoes: Number(r.vetoes ?? 0),
      working: Number(r.working ?? 0),
      last_active: r.last_active ?? null,
    });
  }
  const emptyStats = {
    total_tasks: 0,
    passed: 0,
    vetoes: 0,
    working: 0,
    last_active: null,
  };
  const merge = (
    r: { id: string; model: string; veto: boolean; prompt: string },
    isExp: boolean
  ) => {
    const ov = userCfg.overrides[r.id];
    return {
      id: r.id,
      model: ov?.model ?? r.model,
      veto: typeof ov?.veto === "boolean" ? ov.veto : isExp ? false : r.veto,
      prompt: r.prompt,
      experimental: isExp,
      custom: false,
      enabled: typeof ov?.enabled === "boolean" ? ov.enabled : !isExp,
      customized: Boolean(ov),
      display_name: ov?.display_name ?? null,
      custom_instructions: ov?.custom_instructions ?? "",
      stats: statsMap.get(r.id) ?? emptyStats,
    };
  };
  const core = CORE_ROLES.map((r) => merge(r, false));
  const experimental = EXPERIMENTAL_ROLES.map((r) => merge(r, true));
  const custom = userCfg.custom_roles.map((c) => ({
    id: c.id,
    model: c.model,
    veto: c.veto,
    prompt: `d1:user_subagent_configs/${userCfg.user}#${c.id}`,
    experimental: false,
    custom: true,
    enabled: c.enabled,
    customized: true,
    display_name: c.display_name,
    description: c.description,
    custom_instructions: c.custom_instructions,
    stats: statsMap.get(c.id) ?? emptyStats,
  }));
  return {
    ok: true as const,
    payload: {
      user: userCfg.user,
      users,
      core,
      experimental,
      custom,
      max_rework: MAX_REWORK,
    },
    config: userCfg,
  };
}

// ---------------------------------------------------------------------------
// User Workflows & Live MCP Agent Activities (D1)
// ---------------------------------------------------------------------------

export interface WorkflowStep {
  id: string;
  title: string;
  role: string;
  required: boolean;
}

export interface AgentWorkflow {
  id: string;
  name: string;
  description: string;
  tier: Tier;
  active: boolean;
  builtin: boolean;
  apply_to: string[];
  allowed_paths?: string[];
  forbidden_paths?: string[];
  rules: string[];
  steps: WorkflowStep[];
  updated_at?: number;
}

export const DEFAULT_WORKFLOWS: AgentWorkflow[] = [
  {
    id: "feature-tdd-gate",
    name: "Feature TDD + Deterministic Gate",
    description:
      "Write SPEC/AC first, author failing tests, implement minimal code, independent review, and run deterministic gate before closing.",
    tier: "standard",
    active: true,
    builtin: true,
    apply_to: ["all"],
    rules: [
      "Report live progress via kakuin_report_activity when entering/finishing each step",
      "Enforce Maker ≠ Checker: implementer never approves its own code",
      "Run kakuin_gate and attach test/log evidence before marking complete",
    ],
    steps: [
      {
        id: "s1",
        title: "Draft SPEC & AC-n criteria",
        role: "requirements",
        required: true,
      },
      {
        id: "s2",
        title: "Write failing tests from AC",
        role: "test-engineer",
        required: true,
      },
      {
        id: "s3",
        title: "Implement minimal solution",
        role: "implementer",
        required: true,
      },
      {
        id: "s4",
        title: "Independent code review",
        role: "reviewer",
        required: true,
      },
      {
        id: "s5",
        title: "Run gate & trace AC evidence",
        role: "verifier",
        required: true,
      },
    ],
  },
  {
    id: "bugfix-rca",
    name: "Bugfix Root-Cause Analysis",
    description:
      "Reproduce bug with a failing test first, isolate root cause, patch minimally, and verify no regression.",
    tier: "low",
    active: false,
    builtin: true,
    apply_to: ["all"],
    rules: [
      "Reproduce failure before editing production code",
      "Report active file and root cause summary via kakuin_report_activity",
      "Pass kakuin_gate after applying fix",
    ],
    steps: [
      {
        id: "s1",
        title: "Capture repro steps & root cause",
        role: "requirements",
        required: true,
      },
      {
        id: "s2",
        title: "Add failing regression test",
        role: "test-engineer",
        required: true,
      },
      {
        id: "s3",
        title: "Apply minimal fix",
        role: "implementer",
        required: true,
      },
      {
        id: "s4",
        title: "Verify fix & run gate",
        role: "verifier",
        required: true,
      },
    ],
  },
  {
    id: "security-high-assurance",
    name: "Security High-Assurance Review",
    description:
      "Strict threat modeling, security audit with VETO authority, release readiness check, and full AC verification.",
    tier: "high",
    active: false,
    builtin: true,
    apply_to: ["all"],
    rules: [
      "Security and sre-release hold VETO authority over release",
      "No secrets, traversal, or unvalidated input permitted",
      "Verify every AC-n via kakuin_trace and kakuin_gate (tier: high)",
    ],
    steps: [
      {
        id: "s1",
        title: "Architecture & trust boundaries",
        role: "architect",
        required: true,
      },
      {
        id: "s2",
        title: "Threat model & security audit",
        role: "security",
        required: true,
      },
      {
        id: "s3",
        title: "Implement hardened change",
        role: "implementer",
        required: true,
      },
      {
        id: "s4",
        title: "Code review & edge cases",
        role: "reviewer",
        required: true,
      },
      {
        id: "s5",
        title: "Release readiness & rollback check",
        role: "sre-release",
        required: true,
      },
      {
        id: "s6",
        title: "Final gate & AC trace sign-off",
        role: "verifier",
        required: true,
      },
    ],
  },
];

async function ensureWorkflowsSeeded(env: Env): Promise<void> {
  const cnt = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM workflows"
  ).first<{ c: number }>();
  if (Number(cnt?.c ?? 0) > 0) return;
  const ts = nowSec();
  await env.DB.batch(
    DEFAULT_WORKFLOWS.map((wf) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO workflows (id, name, description, tier, active, builtin, config_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        wf.id,
        wf.name,
        wf.description,
        wf.tier,
        wf.active ? 1 : 0,
        wf.builtin ? 1 : 0,
        JSON.stringify({
          apply_to: wf.apply_to,
          rules: wf.rules,
          steps: wf.steps,
        }),
        ts
      )
    )
  );
}

function rowToWorkflow(r: {
  id: string;
  name: string;
  description: string;
  tier: string;
  active: number;
  builtin: number;
  config_json: string;
  updated_at: number;
}): AgentWorkflow {
  const cfg = safeParseJson<Partial<AgentWorkflow>>(r.config_json, {});
  const tier: Tier =
    r.tier === "low" || r.tier === "high" ? r.tier : "standard";
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? "",
    tier,
    active: r.active !== 0,
    builtin: r.builtin !== 0,
    apply_to: Array.isArray(cfg.apply_to) ? cfg.apply_to : ["all"],
    allowed_paths: Array.isArray(cfg.allowed_paths) ? cfg.allowed_paths : [],
    forbidden_paths: Array.isArray(cfg.forbidden_paths)
      ? cfg.forbidden_paths
      : [],
    rules: Array.isArray(cfg.rules) ? cfg.rules : [],
    steps: Array.isArray(cfg.steps) ? cfg.steps : [],
    updated_at: r.updated_at,
  };
}

export async function listWorkflows(
  env: Env
): Promise<{ workflows: AgentWorkflow[]; active_workflows: AgentWorkflow[] }> {
  await ensureWorkflowsSeeded(env);
  const { results } = await env.DB.prepare(
    "SELECT id, name, description, tier, active, builtin, config_json, updated_at FROM workflows ORDER BY builtin DESC, updated_at DESC"
  ).all<{
    id: string;
    name: string;
    description: string;
    tier: string;
    active: number;
    builtin: number;
    config_json: string;
    updated_at: number;
  }>();
  const workflows = (results ?? []).map(rowToWorkflow);
  return {
    workflows,
    active_workflows: workflows.filter((w) => w.active),
  };
}

export async function upsertWorkflow(
  env: Env,
  raw: Record<string, unknown>
): Promise<
  | { ok: true; workflow: AgentWorkflow }
  | { ok: false; status: number; error: string }
> {
  await ensureWorkflowsSeeded(env);
  const id = safeIdent(typeof raw.id === "string" ? raw.id : "", 48, "");
  if (!id)
    return { ok: false, status: 400, error: "ID workflow không hợp lệ." };
  const name =
    typeof raw.name === "string" ? raw.name.trim().slice(0, 120) : "";
  if (!name)
    return { ok: false, status: 400, error: "Thiếu tên workflow (name)." };
  const description =
    typeof raw.description === "string"
      ? raw.description.trim().slice(0, 400)
      : "";
  const tier = typeof raw.tier === "string" ? raw.tier : "standard";
  if (tier !== "low" && tier !== "standard" && tier !== "high") {
    return {
      ok: false,
      status: 400,
      error: "tier phải là low | standard | high.",
    };
  }
  if (!Array.isArray(raw.steps) || raw.steps.length > 20) {
    return {
      ok: false,
      status: 400,
      error: "steps phải là mảng JSON (tối đa 20 bước).",
    };
  }
  const steps: WorkflowStep[] = [];
  for (let i = 0; i < raw.steps.length; i++) {
    const s = raw.steps[i];
    if (!s || typeof s !== "object") {
      return { ok: false, status: 400, error: "Mỗi step phải là object." };
    }
    const so = s as Record<string, unknown>;
    const sid = safeIdent(
      typeof so.id === "string" ? so.id : `s${i + 1}`,
      32,
      `s${i + 1}`
    );
    const title =
      typeof so.title === "string" ? so.title.trim().slice(0, 160) : "";
    if (!title)
      return { ok: false, status: 400, error: `Bước '${sid}' thiếu title.` };
    const role = safeIdent(
      typeof so.role === "string" ? so.role : "implementer",
      40,
      "implementer"
    );
    steps.push({ id: sid, title, role, required: so.required !== false });
  }
  const rules = Array.isArray(raw.rules)
    ? raw.rules
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 20)
    : [];
  const applyTo = Array.isArray(raw.apply_to)
    ? raw.apply_to
        .filter((v): v is string => typeof v === "string")
        .map((v) => safeIdent(v, 40, ""))
        .filter(Boolean)
        .slice(0, 16)
    : ["all"];
  const allowedPaths = Array.isArray(raw.allowed_paths)
    ? raw.allowed_paths
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 30)
    : [];
  const forbiddenPaths = Array.isArray(raw.forbidden_paths)
    ? raw.forbidden_paths
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 30)
    : [];
  const active = raw.active === true;
  const existing = await env.DB.prepare(
    "SELECT builtin FROM workflows WHERE id = ?"
  )
    .bind(id)
    .first<{ builtin: number }>();
  const builtin = existing ? existing.builtin !== 0 : false;
  const ts = nowSec();
  await env.DB.prepare(
    `INSERT INTO workflows (id, name, description, tier, active, builtin, config_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       tier = excluded.tier,
       active = excluded.active,
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`
  )
    .bind(
      id,
      name,
      description,
      tier,
      active ? 1 : 0,
      builtin ? 1 : 0,
      JSON.stringify({
        apply_to: applyTo.length ? applyTo : ["all"],
        allowed_paths: allowedPaths,
        forbidden_paths: forbiddenPaths,
        rules,
        steps,
      }),
      ts
    )
    .run();
  await emitEvent(
    env,
    "workflow_updated",
    { id, name, active, tier },
    null,
    "main"
  );
  return {
    ok: true,
    workflow: {
      id,
      name,
      description,
      tier,
      active,
      builtin,
      apply_to: applyTo.length ? applyTo : ["all"],
      allowed_paths: allowedPaths,
      forbidden_paths: forbiddenPaths,
      rules,
      steps,
      updated_at: ts,
    },
  };
}

export async function toggleWorkflow(
  env: Env,
  rawId: string,
  active: boolean
): Promise<
  | { ok: true; workflow: AgentWorkflow }
  | { ok: false; status: number; error: string }
> {
  await ensureWorkflowsSeeded(env);
  const id = safeIdent(rawId, 48, "");
  if (!id)
    return { ok: false, status: 400, error: "ID workflow không hợp lệ." };
  const ts = nowSec();
  const upd = await env.DB.prepare(
    "UPDATE workflows SET active = ?, updated_at = ? WHERE id = ?"
  )
    .bind(active ? 1 : 0, ts, id)
    .run();
  if ((upd.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      status: 404,
      error: `Không tìm thấy workflow '${id}'.`,
    };
  }
  const row = await env.DB.prepare(
    "SELECT id, name, description, tier, active, builtin, config_json, updated_at FROM workflows WHERE id = ?"
  )
    .bind(id)
    .first<{
      id: string;
      name: string;
      description: string;
      tier: string;
      active: number;
      builtin: number;
      config_json: string;
      updated_at: number;
    }>();
  await emitEvent(env, "workflow_updated", { id, active }, null, "main");
  return { ok: true, workflow: rowToWorkflow(row!) };
}

export async function deleteWorkflow(
  env: Env,
  rawId: string
): Promise<
  { ok: true; deleted: string } | { ok: false; status: number; error: string }
> {
  await ensureWorkflowsSeeded(env);
  const id = safeIdent(rawId, 48, "");
  if (!id)
    return { ok: false, status: 400, error: "ID workflow không hợp lệ." };
  const existing = await env.DB.prepare(
    "SELECT builtin FROM workflows WHERE id = ?"
  )
    .bind(id)
    .first<{ builtin: number }>();
  if (!existing)
    return {
      ok: false,
      status: 404,
      error: `Không tìm thấy workflow '${id}'.`,
    };
  if (existing.builtin !== 0) {
    return {
      ok: false,
      status: 409,
      error: `Không thể xóa workflow mặc định '${id}'.`,
    };
  }
  await env.DB.prepare("DELETE FROM workflows WHERE id = ?").bind(id).run();
  await emitEvent(env, "workflow_updated", { id, deleted: true }, null, "main");
  return { ok: true, deleted: id };
}

export async function recordAgentActivity(
  env: Env,
  raw: Record<string, unknown>
): Promise<
  | { ok: true; activity: Record<string, unknown>; task_synced: boolean }
  | { ok: false; status: number; error: string }
> {
  const role = safeIdent(
    typeof raw.role === "string" ? raw.role : "main",
    40,
    "main"
  );
  const agent =
    typeof raw.agent === "string" && raw.agent.trim()
      ? raw.agent.trim().slice(0, 64)
      : "ide-agent";
  const action =
    typeof raw.action === "string" ? raw.action.trim().slice(0, 120) : "";
  if (!action)
    return { ok: false, status: 400, error: "Thiếu mô tả hành động (action)." };
  const status = typeof raw.status === "string" ? raw.status : "working";
  if (
    !["working", "idle", "pass", "fail", "veto", "blocked"].includes(status)
  ) {
    return {
      ok: false,
      status: 400,
      error: "status phải là working | idle | pass | fail | veto | blocked.",
    };
  }
  const detail =
    typeof raw.detail === "string" ? raw.detail.trim().slice(0, 500) : "";
  const file =
    typeof raw.file === "string" && raw.file.trim()
      ? raw.file.trim().slice(0, 240)
      : null;
  const runId =
    typeof raw.run === "string" && safeRunId(raw.run.trim())
      ? raw.run.trim()
      : null;
  const taskId =
    typeof raw.task === "string" && safeRunId(raw.task.trim())
      ? raw.task.trim()
      : null;
  const workflowId =
    typeof raw.workflow_id === "string"
      ? safeIdent(raw.workflow_id, 48, "") || null
      : null;
  const stepId =
    typeof raw.step_id === "string"
      ? safeIdent(raw.step_id, 32, "") || null
      : null;
  const ts = nowSec();
  const id = `act-${Math.round(ts * 1000)}-${Math.random().toString(36).slice(2, 6)}`;
  await env.DB.prepare(
    `INSERT INTO agent_activities (id, ts, role, agent, action, status, detail, file, run_id, task_id, workflow_id, step_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      ts,
      role,
      agent,
      action,
      status,
      detail,
      file,
      runId,
      taskId,
      workflowId,
      stepId
    )
    .run();

  let taskSynced = false;
  if (runId && taskId && ["working", "pass", "fail", "veto"].includes(status)) {
    const upd = await env.DB.prepare(
      "UPDATE tasks SET status = ?, summary = ?, updated_at = ? WHERE run_id = ? AND task_id = ?"
    )
      .bind(status, detail || action, ts, runId, taskId)
      .run();
    taskSynced = (upd.meta?.changes ?? 0) > 0;
  }

  const activity = {
    id,
    ts,
    role,
    agent,
    action,
    status,
    detail,
    file,
    run: runId,
    task: taskId,
    workflow_id: workflowId,
    step_id: stepId,
  };
  await emitEvent(
    env,
    "agent_activity",
    {
      id,
      role,
      agent,
      action,
      status,
      summary: detail
        ? `[${agent}] ${action} — ${detail}`
        : `[${agent}] ${action}`,
      file,
      run: runId,
      task: taskId,
      workflow_id: workflowId,
      step_id: stepId,
    },
    runId,
    role
  );
  return { ok: true, activity, task_synced: taskSynced };
}

export async function listAgentActivities(env: Env, limit: number) {
  const cap = Math.min(200, Math.max(1, Number(limit) || 50));
  const { results } = await env.DB.prepare(
    "SELECT id, ts, role, agent, action, status, detail, file, run_id, task_id, workflow_id, step_id FROM agent_activities ORDER BY ts DESC LIMIT ?"
  )
    .bind(cap)
    .all<{
      id: string;
      ts: number;
      role: string;
      agent: string;
      action: string;
      status: string;
      detail: string;
      file: string | null;
      run_id: string | null;
      task_id: string | null;
      workflow_id: string | null;
      step_id: string | null;
    }>();
  const activities = (results ?? []).map((r) => ({
    id: r.id,
    ts: r.ts,
    role: r.role,
    agent: r.agent,
    action: r.action,
    status: r.status,
    detail: r.detail,
    file: r.file,
    run: r.run_id,
    task: r.task_id,
    workflow_id: r.workflow_id,
    step_id: r.step_id,
  }));
  const liveAgents: Record<string, (typeof activities)[number]> = {};
  for (const a of activities) {
    if (!liveAgents[a.role]) liveAgents[a.role] = a;
  }
  return { live_agents: liveAgents, activities };
}
