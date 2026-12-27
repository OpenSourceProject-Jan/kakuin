/** Typed REST + SSE client for the real Kakuin Rust backend (zero mockdata). */

export type Tier = "low" | "standard" | "high";
export type CheckKey = "build" | "lint" | "test" | "coverage" | "sast" | "sca";
export type VerdictStatus = "pass" | "fail" | "veto" | "needs_info";
export type EvidenceType = "test" | "log" | "note";

export interface IdeSessionInfo {
  id: string;
  client: string;
  name: string;
  version: string;
  workspace: string;
  active_file?: string | null;
  diagnostics?: { errors?: number; warnings?: number };
}

export interface IdeConnectorItem {
  id: string;
  label: string;
  scope: "workspace" | "user";
  format: "json" | "toml";
  config_path: string;
  connected: boolean;
  supports_hooks: boolean;
  vsix_compatible: boolean;
  status: "connected" | "disconnected" | "unconfigured";
}

export interface IdeConnectorsResponse {
  ok: boolean;
  mode?: "local" | "desktop-required";
  cloud_url?: string;
  message?: string;
  workdir?: string;
  binary?: string;
  summary: { connected: number; total: number };
  connectors: IdeConnectorItem[];
}

export interface DownloadArtifact {
  id: string;
  label: string;
  platform: string;
  arch: string;
  format: string;
  filename: string;
  url: string;
  notes: string;
}

export interface DownloadsResponse {
  ok: boolean;
  version: string;
  cloud_url: string;
  artifacts: DownloadArtifact[];
}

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

export interface GitDiffFile {
  path: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked";
  additions: number;
  deletions: number;
}

export interface GitCheckpoint {
  id: string;
  label: string;
  role: string;
  run?: string | null;
  ref: string;
  sha: string;
  clean: boolean;
  ts: number;
}

export interface ScopeViolation {
  path: string;
  reason: "forbidden" | "out_of_scope";
  rule: string;
}

export interface ScopeCheckResult {
  configured: boolean;
  ok: boolean;
  status: "unconfigured" | "pass" | "fail";
  allowed_paths: string[];
  forbidden_paths: string[];
  changed_files: string[];
  in_scope: string[];
  violations: ScopeViolation[];
}

export interface GitDiffResponse {
  is_git: boolean;
  mode?: "desktop-required";
  message?: string;
  branch: string | null;
  head: string | null;
  files: GitDiffFile[];
  untracked: string[];
  patch: string;
  truncated: boolean;
  checkpoints: GitCheckpoint[];
  scope?: ScopeCheckResult;
}

export interface WorktreeItem {
  id: string;
  path: string;
  branch: string;
  head: string;
  managed: boolean;
  dirty_files: number;
  last_gate?: {
    tier: string;
    time: string;
    results: Record<string, GateCheckResult>;
  } | null;
}

export interface WorktreesResponse {
  is_git: boolean;
  mode?: "desktop-required";
  message?: string;
  worktrees: WorktreeItem[];
}

export interface RunnerJob {
  id: string;
  cli: string;
  role: string;
  prompt: string;
  worktree_id?: string | null;
  workdir: string;
  auto_gate: boolean;
  gate_tier: Tier;
  status: "running" | "completed" | "failed" | "gate_failed" | "cancelled";
  exit_code?: number | null;
  log_tail: string;
  gate?: { ok?: boolean; exit_code?: number } | null;
  started_at: number;
  finished_at?: number | null;
}

export interface RunnerJobsResponse {
  mode?: "desktop-required";
  available_clis: string[];
  jobs: RunnerJob[];
  message?: string;
}

export interface WorkflowsResponse {
  workflows: AgentWorkflow[];
  active_workflows: AgentWorkflow[];
}

export interface AgentActivityItem {
  id: string;
  ts: number;
  role: string;
  agent: string;
  action: string;
  status: "working" | "idle" | "pass" | "fail" | "veto" | "blocked";
  detail: string;
  file?: string | null;
  run?: string | null;
  task?: string | null;
  workflow_id?: string | null;
  step_id?: string | null;
}

export interface ActivityResponse {
  live_agents: Record<string, AgentActivityItem>;
  activities: AgentActivityItem[];
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface HealthInfo {
  ok: boolean;
  version: string;
  protocol: string;
  pid: number;
  workdir: string;
  db_path: string;
  ide_sessions: number;
  pending_inbox: number;
}

export interface JevQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface PlanTask {
  id: string;
  role: string;
  mode: string;
  depends_on: string[];
  wave?: number;
  status?: string;
  summary?: string;
  updated_at?: number;
}

export interface JevResponse {
  decisions: Record<string, { answer: string; source: string }>;
  handoff: JevQuestion[];
  ambiguous: { dim: string }[];
  tier: Tier | null;
  active_tier: Tier;
  plan: PlanTask[];
  waves: string[][];
  checks: CheckKey[];
  veto_roles: string[];
}

export interface RunSummary {
  id: string;
  task: string;
  tier: Tier;
  status: "active" | "vetoed" | "sealed";
  rework_count: number;
  created_at: number;
  updated_at: number;
  task_count: number;
  passed_count: number;
  veto_count: number;
}

export interface VerdictEvidence {
  ac: string;
  type: EvidenceType;
  ref: string;
}

export interface VerdictItem {
  task_id: string;
  role: string;
  status: VerdictStatus;
  summary: string;
  evidence: VerdictEvidence[];
  created_at?: number;
}

export interface TraceResult {
  ok: boolean;
  run?: string;
  acs?: string[];
  missing?: string[];
  vetoed?: string[];
  invalid?: { task_id?: string; ac?: string; reason?: string }[];
  matrix?: Record<
    string,
    { role: string; task_id: string; type: string; ref: string }[]
  >;
}

export interface GateCheckResult {
  status: "pass" | "fail" | "unverified";
  cmd?: string;
  exit_code?: number;
  duration_ms?: number;
  output?: string;
}

export interface GateRunRecord {
  id: number;
  run_id: string | null;
  tier: Tier;
  allow_unverified: boolean;
  ok: boolean;
  exit_code: number;
  results: Record<string, GateCheckResult>;
  created_at: number;
}

export interface InboxItem {
  id: string;
  run: string | null;
  role: string;
  kind: string;
  text: string;
  source: string;
  status: "pending" | "acked";
  acked_by?: string | null;
  acked_at?: string | null;
  reply?: string | null;
  ts: number;
}

export interface LiveEvent {
  type: string;
  ts?: number;
  run?: string;
  task?: string;
  role?: string;
  id?: string;
  status?: string;
  summary?: string;
  acked_by?: string;
  reply?: string | null;
  file?: string;
  [key: string]: unknown;
}

export interface RunDetail {
  run: {
    id: string;
    task: string;
    tier: Tier;
    status: "active" | "vetoed" | "sealed";
    jev: Record<string, unknown>;
    spec_md: string;
    report_md: string;
    rework_count: number;
    max_rework: number;
    created_at: number;
    updated_at: number;
  };
  tasks: PlanTask[];
  verdicts: VerdictItem[];
  verdicts_map: Record<string, VerdictItem>;
  acs: string[];
  trace: TraceResult;
  gate_runs: GateRunRecord[];
  inbox: InboxItem[];
  events: LiveEvent[];
}

export interface RoleStats {
  total_tasks: number;
  passed: number;
  vetoes: number;
  working: number;
  last_active: number | null;
}

export interface ApiRoleItem {
  id: string;
  model: "pro" | "flash" | "flash_lite";
  veto: boolean;
  prompt: string;
  experimental: boolean;
  custom?: boolean;
  enabled?: boolean;
  customized?: boolean;
  display_name?: string | null;
  description?: string;
  custom_instructions?: string;
  stats: RoleStats;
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

export interface UserSubagentConfigResponse {
  ok?: boolean;
  reset?: boolean;
  user: string;
  users: string[];
  overrides: Record<string, SubagentOverride>;
  custom_roles: CustomSubagent[];
  updated_at: number | null;
  effective_roles: ApiRoleItem[];
  max_rework: number;
}

export interface DoctorCheck {
  id: string;
  label: string;
  status: "OK" | "WARN" | "FAIL";
  ok: boolean;
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  fails: number;
  warns: number;
  checks: DoctorCheck[];
  hooks: Record<string, string>;
  db_path: string;
}

export function resolveApiBaseUrl(): string {
  if (typeof window === "undefined") return "";
  const envUrl = process.env.NEXT_PUBLIC_KAKUIN_API_URL;
  if (envUrl && envUrl.trim()) return envUrl.trim().replace(/\/+$/, "");
  try {
    const saved = window.localStorage.getItem("kakuin_api_url");
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
  } catch {
    // ignore storage errors
  }
  const port = window.location.port;
  const host = window.location.hostname;
  if ((host === "127.0.0.1" || host === "localhost") && port === "3001") {
    return "http://127.0.0.1:8765";
  }
  return "";
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    timeoutMs?: number;
    baseUrl?: string;
  } = {}
): Promise<ApiResult<T>> {
  const base = options.baseUrl ?? resolveApiBaseUrl();
  const method = options.method ?? "GET";
  const timeoutMs = options.timeoutMs ?? (path === "/api/gate" ? 60_000 : 4000);
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    const headers: Record<string, string> = {};
    if (method !== "GET") {
      headers["Content-Type"] = "application/json";
      headers["X-Kakuin-UI"] = "1";
      try {
        const apiToken = window.localStorage
          .getItem("kakuin_api_token")
          ?.trim();
        if (apiToken) headers["Authorization"] = `Bearer ${apiToken}`;
      } catch {
        // ignore storage errors
      }
    }
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
      signal: ctrl.signal,
    });
    window.clearTimeout(timer);
    const ct = res.headers.get("content-type") || "";
    const json = ct.includes("application/json")
      ? await res.json().catch(() => null)
      : null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: json as T,
        error: json?.error || `HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status, data: json as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Backend unreachable",
    };
  }
}

export const kakuinApi = {
  health: (baseUrl?: string) =>
    apiRequest<HealthInfo>("/api/health", { baseUrl, timeoutMs: 1200 }),
  state: (run?: string, baseUrl?: string) =>
    apiRequest<Record<string, unknown>>(
      `/api/state${run ? `?run=${encodeURIComponent(run)}` : ""}`,
      { baseUrl }
    ),
  jev: (task: string, answers: Record<string, string> = {}) =>
    apiRequest<JevResponse>("/api/jev", {
      method: "POST",
      body: { task, answers },
    }),
  listRuns: () => apiRequest<{ runs: RunSummary[] }>("/api/runs"),
  getRun: (runId: string) =>
    apiRequest<RunDetail>(`/api/runs/${encodeURIComponent(runId)}`),
  createRun: (payload: {
    task: string;
    tier?: Tier;
    answers?: Record<string, string>;
    spec_md?: string;
  }) =>
    apiRequest<{
      run: string;
      tier: Tier;
      spec_md: string;
      plan: PlanTask[];
      jev: JevResponse;
    }>("/api/runs", { method: "POST", body: payload }),
  updateSpec: (runId: string, spec_md: string) =>
    apiRequest<{
      ok: boolean;
      acs: string[];
      trace: TraceResult;
      spec_md: string;
    }>(`/api/runs/${encodeURIComponent(runId)}/spec`, {
      method: "PATCH",
      body: { spec_md },
    }),
  updateTask: (runId: string, taskId: string, status: string, summary = "") =>
    apiRequest<{ ok: boolean; status: string }>(
      `/api/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(taskId)}`,
      { method: "PATCH", body: { status, summary } }
    ),
  submitVerdict: (
    runId: string,
    payload: {
      task_id: string;
      role: string;
      status: VerdictStatus;
      summary: string;
      evidence: VerdictEvidence[];
    }
  ) =>
    apiRequest<{
      ok: boolean;
      verdict: VerdictItem;
      run_status: string;
      trace: TraceResult;
    }>(`/api/runs/${encodeURIComponent(runId)}/verdicts`, {
      method: "POST",
      body: payload,
    }),
  triggerRework: (runId: string, reason: string) =>
    apiRequest<{
      ok: boolean;
      round: number;
      max_rework: number;
      reset: string[];
    }>(`/api/runs/${encodeURIComponent(runId)}/rework`, {
      method: "POST",
      body: { reason },
    }),
  getProjectChecks: () =>
    apiRequest<{
      commands: Partial<Record<CheckKey, string>>;
      tiers: Record<Tier, { checks: CheckKey[] }>;
    }>("/api/project/checks"),
  saveProjectChecks: (commands: Partial<Record<CheckKey, string>>) =>
    apiRequest<{ ok: boolean; commands: Partial<Record<CheckKey, string>> }>(
      "/api/project/checks",
      { method: "PUT", body: { commands } }
    ),
  runGate: (payload: {
    tier: Tier;
    allow_unverified?: boolean;
    run_id?: string;
  }) =>
    apiRequest<{
      ok: boolean;
      gate_run_id: number;
      exit_code: number;
      results: Record<string, GateCheckResult>;
    }>("/api/gate", { method: "POST", body: payload }),
  gateHistory: (limit = 20) =>
    apiRequest<{ history: GateRunRecord[] }>(
      `/api/gates/history?limit=${limit}`
    ),
  runTrace: (run?: string) =>
    apiRequest<TraceResult>("/api/trace", {
      method: "POST",
      body: run ? { run } : {},
    }),
  getRoles: (user?: string) =>
    apiRequest<{
      user?: string;
      users?: string[];
      core: ApiRoleItem[];
      experimental: ApiRoleItem[];
      custom?: ApiRoleItem[];
      max_rework: number;
    }>(`/api/roles${user ? `?user=${encodeURIComponent(user)}` : ""}`),
  getSubagentConfig: (user?: string) =>
    apiRequest<UserSubagentConfigResponse>(
      `/api/subagents/config${user ? `?user=${encodeURIComponent(user)}` : ""}`
    ),
  saveSubagentConfig: (payload: {
    user: string;
    overrides: Record<string, SubagentOverride>;
    custom_roles: CustomSubagent[];
  }) =>
    apiRequest<UserSubagentConfigResponse>("/api/subagents/config", {
      method: "PUT",
      body: payload,
    }),
  resetSubagentConfig: (user: string) =>
    apiRequest<UserSubagentConfigResponse>(
      `/api/subagents/config?user=${encodeURIComponent(user)}`,
      { method: "DELETE" }
    ),
  checkRolePair: (maker: string, checker: string) =>
    apiRequest<{
      ok: boolean;
      status: "ok" | "warn" | "blocked";
      checker_veto: boolean;
      message: string;
    }>("/api/roles/check-pair", { method: "POST", body: { maker, checker } }),
  doctor: () => apiRequest<DoctorReport>("/api/doctor"),
  initProject: (payload: { ai: string; force?: boolean; dry_run?: boolean }) =>
    apiRequest<{
      ok: boolean;
      dry_run: boolean;
      targets: string[];
      counts: Record<string, number>;
      items: { path: string; action: string }[];
    }>("/api/init", { method: "POST", body: payload }),
  hooksAction: (payload: {
    action: "install" | "uninstall" | "status";
    ai: string;
    shared?: boolean;
    dry_run?: boolean;
  }) =>
    apiRequest<{
      ok: boolean;
      action: string;
      results: Record<string, string>;
    }>("/api/hooks", {
      method: "POST",
      body: payload,
    }),
  sendMessage: (role: string, text: string, run?: string) =>
    apiRequest<{ ok: boolean; id: string }>("/api/message", {
      method: "POST",
      body: { role, text, kind: "directive", ...(run ? { run } : {}) },
    }),
  ideSessions: () =>
    apiRequest<{ sessions: IdeSessionInfo[] }>("/api/ide/sessions"),
  ideConnectors: () => apiRequest<IdeConnectorsResponse>("/api/ide/connectors"),
  connectIde: (payload: {
    ide: string;
    disconnect?: boolean;
    dry_run?: boolean;
    with_hooks?: boolean;
  }) =>
    apiRequest<{
      ok: boolean;
      ide: string;
      action: string;
      config_path: string;
      connected: boolean;
      hook_result?: string;
    }>("/api/ide/connect", { method: "POST", body: payload }),
  downloads: () => apiRequest<DownloadsResponse>("/api/downloads"),
  getWorkflows: () => apiRequest<WorkflowsResponse>("/api/workflows"),
  saveWorkflow: (wf: {
    id: string;
    name: string;
    description?: string;
    tier: Tier;
    active?: boolean;
    apply_to?: string[];
    allowed_paths?: string[];
    forbidden_paths?: string[];
    rules?: string[];
    steps: WorkflowStep[];
  }) =>
    apiRequest<{ ok: boolean; workflow: AgentWorkflow }>("/api/workflows", {
      method: "PUT",
      body: wf,
    }),
  toggleWorkflow: (id: string, active: boolean) =>
    apiRequest<{ ok: boolean; workflow: AgentWorkflow }>(
      `/api/workflows/${encodeURIComponent(id)}/toggle`,
      { method: "PATCH", body: { active } }
    ),
  deleteWorkflow: (id: string) =>
    apiRequest<{ ok: boolean; deleted: string }>(
      `/api/workflows/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    ),
  applyWorkflow: (id: string) =>
    apiRequest<{
      ok: boolean;
      workflow: AgentWorkflow;
      inbox_message: InboxItem;
    }>(`/api/workflows/${encodeURIComponent(id)}/apply`, {
      method: "POST",
      body: {},
    }),
  getActivity: (limit = 50) =>
    apiRequest<ActivityResponse>(`/api/activity?limit=${limit}`),
  reportActivity: (payload: {
    role: string;
    agent?: string;
    action: string;
    status?: AgentActivityItem["status"];
    detail?: string;
    file?: string;
    run?: string;
    task?: string;
    workflow_id?: string;
    step_id?: string;
  }) =>
    apiRequest<{
      ok: boolean;
      activity: AgentActivityItem;
      task_synced: boolean;
    }>("/api/activity", { method: "POST", body: payload }),
  gitDiff: (run?: string) =>
    apiRequest<GitDiffResponse>(
      `/api/git/diff${run ? `?run=${encodeURIComponent(run)}` : ""}`
    ),
  createCheckpoint: (payload: { label: string; role?: string; run?: string }) =>
    apiRequest<{ ok: boolean; checkpoint: GitCheckpoint }>(
      "/api/git/checkpoint",
      {
        method: "POST",
        body: payload,
      }
    ),
  rollbackCheckpoint: (id: string) =>
    apiRequest<{
      ok: boolean;
      checkpoint_id: string;
      restored_ref: string;
      safety_backup?: GitCheckpoint | null;
    }>("/api/git/rollback", { method: "POST", body: { id } }),
  checkScope: (payload: { run?: string; files?: string[] }) =>
    apiRequest<ScopeCheckResult>("/api/scope/check", {
      method: "POST",
      body: payload,
    }),
  listWorktrees: () => apiRequest<WorktreesResponse>("/api/worktrees"),
  createWorktree: (payload: { id: string; base?: string }) =>
    apiRequest<{ ok: boolean; worktree: WorktreeItem }>("/api/worktrees", {
      method: "POST",
      body: payload,
    }),
  gateWorktree: (
    id: string,
    payload: { tier: Tier; allow_unverified?: boolean }
  ) =>
    apiRequest<{
      ok: boolean;
      exit_code: number;
      worktree_id: string;
      results: Record<string, GateCheckResult>;
    }>(`/api/worktrees/${encodeURIComponent(id)}/gate`, {
      method: "POST",
      body: payload,
    }),
  mergeWorktree: (
    id: string,
    payload: { tier: Tier; allow_unverified?: boolean; commit_message?: string }
  ) =>
    apiRequest<{
      ok: boolean;
      worktree_id: string;
      branch: string;
      merged: boolean;
    }>(`/api/worktrees/${encodeURIComponent(id)}/merge`, {
      method: "POST",
      body: payload,
    }),
  removeWorktree: (id: string, force = false) =>
    apiRequest<{ ok: boolean; removed: string }>(
      `/api/worktrees/${encodeURIComponent(id)}${force ? "?force=1" : ""}`,
      { method: "DELETE" }
    ),
  listRunnerJobs: () => apiRequest<RunnerJobsResponse>("/api/runner/jobs"),
  dispatchRunner: (payload: {
    cli: string;
    role: string;
    prompt: string;
    worktree_id?: string;
    auto_gate?: boolean;
    gate_tier?: Tier;
  }) =>
    apiRequest<{ ok: boolean; job: RunnerJob }>("/api/runner/dispatch", {
      method: "POST",
      body: payload,
    }),
  cancelRunnerJob: (id: string) =>
    apiRequest<{ ok: boolean; job: RunnerJob }>(
      `/api/runner/jobs/${encodeURIComponent(id)}/cancel`,
      { method: "POST", body: {} }
    ),
};

export function subscribeLiveEvents(
  onEvent: (ev: LiveEvent) => void,
  onStatus?: (status: "open" | "closed") => void,
  baseUrl?: string
): () => void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return () => {};
  }
  const base = baseUrl ?? resolveApiBaseUrl();
  const es = new EventSource(`${base}/api/stream?since=0`);
  const handle = (raw: MessageEvent) => {
    try {
      const parsed = JSON.parse(raw.data) as LiveEvent;
      if (parsed && typeof parsed === "object") onEvent(parsed);
    } catch {
      // ignore malformed event payload
    }
  };
  es.onopen = () => onStatus?.("open");
  es.onerror = () => onStatus?.("closed");
  es.onmessage = handle;
  for (const evName of [
    "run_start",
    "task_start",
    "task_end",
    "gate",
    "trace",
    "rework",
    "user_message",
    "inbox_ack",
    "ide_connected",
    "ide_configured",
    "ide_disconnected",
    "ide_save",
    "ide_note",
    "agent_activity",
    "workflow_updated",
    "workflow_applied",
    "checkpoint_created",
    "checkpoint_restored",
    "worktree_created",
    "worktree_merged",
    "worktree_removed",
    "runner_started",
    "runner_finished",
    "runner_cancelled",
    "tool",
  ]) {
    es.addEventListener(evName, handle as EventListener);
  }
  return () => es.close();
}
