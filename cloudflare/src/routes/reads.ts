/** L3 read routes (GET /api/*). Never imports routes/writes.ts. */
import {
  TIER_CHECKS,
  TIER_PLANS,
  type CheckKey,
  type Tier,
} from "../domain/engine.ts";
import { IDE_KV_PREFIX, safeParseJson, type Env } from "../env.ts";
import { corsHeaders, jsonResp, safeRunId } from "../http/security.ts";
import {
  buildRolesPayload,
  getPendingInboxCount,
  getProjectCommands,
  getRunDetail,
  listAgentActivities,
  listIdeSessions,
  listWorkflows,
} from "../infra/store.ts";

export async function handleGetApi(
  request: Request,
  env: Env,
  url: URL
): Promise<Response> {
  const path = url.pathname;

  if (path === "/api/health") {
    const [ideSessions, pendingInbox] = await Promise.all([
      listIdeSessions(env),
      getPendingInboxCount(env),
    ]);
    return jsonResp(
      {
        ok: true,
        version: "0.2.0",
        runtime: "cloudflare-workers",
        protocol: "kakuin-bridge/1",
        db: "d1",
        kv: "workers-kv",
        r2_enabled: Boolean(env.ARTIFACTS),
        db_path: "cloudflare:d1/kakuin-db",
        ide_sessions: ideSessions.length,
        pending_inbox: pendingInbox,
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/state") {
    const [runsRes, cmds, ideSessions, pendingInbox] = await Promise.all([
      env.DB.prepare(
        "SELECT id FROM runs ORDER BY created_at ASC, id ASC"
      ).all<{ id: string }>(),
      getProjectCommands(env),
      listIdeSessions(env),
      getPendingInboxCount(env),
    ]);
    const runs = (runsRes.results ?? []).map((r) => r.id);
    const reqRun = url.searchParams.get("run");
    const activeRun =
      reqRun && runs.includes(reqRun)
        ? reqRun
        : (runs[runs.length - 1] ?? null);
    const detail = activeRun ? await getRunDetail(env, activeRun) : null;
    return jsonResp(
      {
        runs,
        run: activeRun,
        tier: detail?.run.tier ?? "standard",
        plan: detail ? TIER_PLANS[detail.run.tier] : TIER_PLANS.standard,
        verdicts: detail?.verdicts_map ?? {},
        acs: detail?.acs ?? [],
        jev: detail?.run.jev ?? null,
        gate: detail?.gate_runs[0] ?? null,
        report: detail?.run.report_md || null,
        spec: detail?.run.spec_md || null,
        trace: detail?.trace ?? null,
        project_cmds: Object.keys(cmds).sort(),
        ide_sessions: ideSessions,
        pending_inbox: pendingInbox,
        db_path: "cloudflare:d1/kakuin-db",
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/runs") {
    const { results } = await env.DB.prepare(
      `SELECT r.id, r.task, r.tier, r.status, r.rework_count, r.created_at, r.updated_at,
              (SELECT COUNT(*) FROM tasks t WHERE t.run_id = r.id) AS task_count,
              (SELECT COUNT(*) FROM verdicts v WHERE v.run_id = r.id AND v.status = 'pass') AS passed_count,
              (SELECT COUNT(*) FROM verdicts v WHERE v.run_id = r.id AND v.status = 'veto') AS veto_count
       FROM runs r
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 50`
    ).all();
    return jsonResp({ runs: results ?? [] }, 200, request, url);
  }

  if (path.startsWith("/api/runs/")) {
    const rawId = path.slice("/api/runs/".length).replace(/\/+$/, "");
    let runId = "";
    try {
      runId = decodeURIComponent(rawId);
    } catch {
      return jsonResp({ error: "Mã run không hợp lệ." }, 400, request, url);
    }
    if (runId && !runId.includes("/")) {
      if (!safeRunId(runId))
        return jsonResp({ error: "Mã run không hợp lệ." }, 400, request, url);
      const detail = await getRunDetail(env, runId);
      if (!detail)
        return jsonResp({ error: "Không tìm thấy run." }, 404, request, url);
      return jsonResp(detail, 200, request, url);
    }
  }

  if (path === "/api/project/checks") {
    const commands = await getProjectCommands(env);
    const tiers = Object.fromEntries(
      Object.entries(TIER_CHECKS).map(([k, checks]) => [k, { checks }])
    );
    return jsonResp({ commands, tiers }, 200, request, url);
  }

  if (path === "/api/gates/history") {
    const limit = Math.min(
      100,
      Math.max(1, Number(url.searchParams.get("limit") ?? 20) || 20)
    );
    const { results } = await env.DB.prepare(
      "SELECT id, run_id, tier, allow_unverified, ok, exit_code, results_json, created_at FROM gate_runs ORDER BY id DESC LIMIT ?"
    )
      .bind(limit)
      .all<{
        id: number;
        run_id: string | null;
        tier: Tier;
        allow_unverified: number;
        ok: number;
        exit_code: number;
        results_json: string;
        created_at: number;
      }>();
    const history = (results ?? []).map((g) => ({
      id: g.id,
      run_id: g.run_id,
      tier: g.tier,
      allow_unverified: g.allow_unverified !== 0,
      ok: g.ok !== 0,
      exit_code: g.exit_code,
      results: safeParseJson(g.results_json, {}),
      created_at: g.created_at,
    }));
    return jsonResp({ history }, 200, request, url);
  }

  if (path === "/api/roles") {
    const res = await buildRolesPayload(env, url.searchParams.get("user"));
    if (!res.ok)
      return jsonResp({ error: res.error }, res.status, request, url);
    return jsonResp(res.payload, 200, request, url);
  }

  if (path === "/api/subagents/config") {
    const res = await buildRolesPayload(env, url.searchParams.get("user"));
    if (!res.ok)
      return jsonResp({ error: res.error }, res.status, request, url);
    return jsonResp(
      {
        user: res.config.user,
        users: res.payload.users,
        overrides: res.config.overrides,
        custom_roles: res.config.custom_roles,
        updated_at: res.config.updated_at,
        effective_roles: [
          ...res.payload.core,
          ...res.payload.experimental,
          ...res.payload.custom,
        ],
        max_rework: res.payload.max_rework,
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/doctor") {
    let d1Ok = false;
    let kvOk = false;
    let cmds: Partial<Record<CheckKey, string>> = {};
    try {
      await env.DB.prepare("SELECT 1").first();
      d1Ok = true;
      cmds = await getProjectCommands(env);
    } catch {
      d1Ok = false;
    }
    try {
      await env.IDE_KV.list({ prefix: IDE_KV_PREFIX, limit: 1 });
      kvOk = true;
    } catch {
      kvOk = false;
    }

    const checks = [
      {
        id: "d1",
        label: "Cloudflare D1 (kakuin-db)",
        status: d1Ok ? "OK" : "FAIL",
        ok: d1Ok,
        detail: d1Ok
          ? "SQLite database ready"
          : "D1 binding unavailable or migrations not applied",
      },
      {
        id: "kv",
        label: "Workers KV (IDE_KV)",
        status: kvOk ? "OK" : "FAIL",
        ok: kvOk,
        detail: kvOk
          ? "Ephemeral IDE session store ready (90s TTL)"
          : "KV binding unavailable",
      },
      {
        id: "r2",
        label: "Cloudflare R2 (ARTIFACTS)",
        status: env.ARTIFACTS ? "OK" : "WARN",
        ok: Boolean(env.ARTIFACTS),
        detail: env.ARTIFACTS
          ? "Artifact bucket bound"
          : "Optional — uncomment r2_buckets in wrangler.jsonc to enable",
      },
      {
        id: "auth",
        label: "KAKUIN_API_TOKEN secret",
        status: env.KAKUIN_API_TOKEN ? "OK" : "WARN",
        ok: Boolean(env.KAKUIN_API_TOKEN),
        detail: env.KAKUIN_API_TOKEN
          ? "Bearer auth active for CI/IDE clients"
          : "Set via `wrangler secret put KAKUIN_API_TOKEN` for remote IDE/CI writes",
      },
      ...(["low", "standard", "high"] as Tier[]).map((tier) => {
        const miss = TIER_CHECKS[tier].filter((c) => !cmds[c]);
        return {
          id: `tier_${tier}`,
          label: `Tier ${tier} checks`,
          status: miss.length === 0 ? "OK" : "WARN",
          ok: miss.length === 0,
          detail:
            miss.length === 0
              ? "All commands configured"
              : `Missing: ${miss.join(", ")}`,
        };
      }),
    ];
    const fails = checks.filter((c) => c.status === "FAIL").length;
    const warns = checks.filter((c) => c.status === "WARN").length;
    return jsonResp(
      {
        ok: fails === 0,
        fails,
        warns,
        checks,
        hooks: {
          mode: "cloudflare-workers",
          note: "Local hooks run on developer machine via `kakuin hooks install` and forward events to POST /api/events.",
        },
        db_path: "cloudflare:d1/kakuin-db",
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/events") {
    const since = Number(url.searchParams.get("since") ?? 0) || 0;
    const { results } = await env.DB.prepare(
      "SELECT id, ts, event_type, payload_json FROM events WHERE id > ? ORDER BY id ASC LIMIT 100"
    )
      .bind(since)
      .all<{
        id: number;
        ts: number;
        event_type: string;
        payload_json: string;
      }>();
    let next = since;
    const events = (results ?? []).map((r) => {
      if (r.id > next) next = r.id;
      return {
        ts: r.ts,
        type: r.event_type,
        ...safeParseJson<Record<string, unknown>>(r.payload_json, {}),
      };
    });
    return jsonResp({ events, next }, 200, request, url);
  }

  if (path === "/api/stream") {
    const sinceRaw =
      url.searchParams.get("since") ??
      request.headers.get("last-event-id") ??
      "0";
    const since = Number(sinceRaw) || 0;
    const { results } = await env.DB.prepare(
      "SELECT id, ts, event_type, payload_json FROM events WHERE id > ? ORDER BY id ASC LIMIT 100"
    )
      .bind(since)
      .all<{
        id: number;
        ts: number;
        event_type: string;
        payload_json: string;
      }>();

    const lines: string[] = [];
    lines.push(
      `retry: 2500\nevent: connected\ndata: ${JSON.stringify({ offset: since, runtime: "cloudflare-workers" })}\n\n`
    );
    for (const r of results ?? []) {
      const data = {
        ts: r.ts,
        type: r.event_type,
        ...safeParseJson<Record<string, unknown>>(r.payload_json, {}),
      };
      lines.push(
        `id: ${r.id}\nevent: ${r.event_type}\ndata: ${JSON.stringify(data)}\n\n`
      );
    }
    return new Response(lines.join(""), {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        ...corsHeaders(request, url),
      },
    });
  }

  if (path === "/api/inbox") {
    const statusFilter = url.searchParams.get("status");
    const roleFilter = url.searchParams.get("role");
    const pending = await getPendingInboxCount(env);
    const { results } = await env.DB.prepare(
      "SELECT id, run_id, role, kind, text, source, status, acked_by, acked_at, reply, created_at FROM inbox_messages ORDER BY created_at ASC LIMIT 200"
    ).all<{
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
    }>();
    const messages = (results ?? [])
      .filter(
        (m) =>
          !statusFilter || statusFilter === "all" || m.status === statusFilter
      )
      .filter(
        (m) => !roleFilter || roleFilter === "all" || m.role === roleFilter
      )
      .map((m) => ({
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
      }));
    return jsonResp({ messages, pending_count: pending }, 200, request, url);
  }

  if (path === "/api/ide/sessions") {
    const sessions = await listIdeSessions(env);
    return jsonResp({ sessions }, 200, request, url);
  }

  if (path === "/api/workflows") {
    const data = await listWorkflows(env);
    return jsonResp(data, 200, request, url);
  }

  if (path === "/api/activity") {
    const limit = Number(url.searchParams.get("limit") ?? 50) || 50;
    const data = await listAgentActivities(env, limit);
    return jsonResp(data, 200, request, url);
  }

  if (path === "/api/git/diff") {
    return jsonResp(
      {
        is_git: false,
        mode: "desktop-required",
        branch: null,
        head: null,
        files: [],
        untracked: [],
        patch: "",
        truncated: false,
        checkpoints: [],
        message:
          "Install Kakuin Desktop App or run `kakuin ui` locally to inspect git diff and roll back checkpoints.",
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/worktrees") {
    return jsonResp(
      {
        is_git: false,
        mode: "desktop-required",
        worktrees: [],
        message:
          "Install Kakuin Desktop App or run `kakuin worktree` locally to manage isolated git worktrees.",
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/runner/jobs") {
    return jsonResp(
      {
        mode: "desktop-required",
        available_clis: [],
        jobs: [],
        message:
          "Install Kakuin Desktop App or run `kakuin ui` locally to dispatch headless coding agents.",
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/downloads") {
    const repo =
      "https://github.com/kakuin-dev/kakuin/releases/latest/download";
    return jsonResp(
      {
        ok: true,
        version: "0.2.0",
        cloud_url: url.origin,
        artifacts: [
          {
            id: "desktop-win-x64",
            label: "Kakuin Desktop (Windows)",
            platform: "windows",
            arch: "x64",
            format: ".exe portable",
            filename: "Kakuin-Desktop-0.2.0-x64.exe",
            url: `${repo}/Kakuin-Desktop-0.2.0-x64.exe`,
            notes:
              "Bundled Rust backend + IDE Connect Hub + Cloudflare D1 Sync",
          },
          {
            id: "desktop-mac-arm64",
            label: "Kakuin Desktop (macOS)",
            platform: "macos",
            arch: "arm64/x64",
            format: ".dmg",
            filename: "Kakuin-Desktop-0.2.0.dmg",
            url: `${repo}/Kakuin-Desktop-0.2.0.dmg`,
            notes:
              "Universal macOS desktop app (built via CI release-desktop workflow)",
          },
          {
            id: "desktop-linux-x64",
            label: "Kakuin Desktop (Linux)",
            platform: "linux",
            arch: "x64",
            format: ".AppImage",
            filename: "Kakuin-Desktop-0.2.0.AppImage",
            url: `${repo}/Kakuin-Desktop-0.2.0.AppImage`,
            notes:
              "Portable Linux desktop app (built via CI release-desktop workflow)",
          },
          {
            id: "ext-vscode-vsix",
            label: "Kakuin IDE Bridge Extension",
            platform: "ide",
            arch: "universal",
            format: ".vsix",
            filename: "kakuin-ide-bridge.vsix",
            url: `${repo}/kakuin-ide-bridge.vsix`,
            notes: "Works in VS Code, Cursor, Antigravity, and Windsurf",
          },
          {
            id: "cli-binary",
            label: "Kakuin CLI Core",
            platform: "cli",
            arch: "multi",
            format: "binary",
            filename: "kakuin",
            url: "https://github.com/kakuin-dev/kakuin/releases/latest",
            notes:
              "Single static Rust binary with embedded MCP & HTTP/SSE bridge",
          },
        ],
      },
      200,
      request,
      url
    );
  }

  if (path === "/api/ide/connectors") {
    return jsonResp(
      {
        ok: true,
        mode: "desktop-required",
        cloud_url: url.origin,
        message:
          "Install Kakuin Desktop App or run `kakuin connect <ide>` locally to write IDE MCP configs.",
        summary: { connected: 0, total: 6 },
        connectors: [
          {
            id: "vscode",
            label: "VS Code",
            scope: "workspace",
            format: "json",
            config_path: ".vscode/mcp.json",
            connected: false,
            supports_hooks: false,
            vsix_compatible: true,
            status: "unconfigured",
          },
          {
            id: "cursor",
            label: "Cursor",
            scope: "workspace",
            format: "json",
            config_path: ".cursor/mcp.json",
            connected: false,
            supports_hooks: false,
            vsix_compatible: true,
            status: "unconfigured",
          },
          {
            id: "claude",
            label: "Claude Code",
            scope: "workspace",
            format: "json",
            config_path: ".mcp.json",
            connected: false,
            supports_hooks: true,
            vsix_compatible: false,
            status: "unconfigured",
          },
          {
            id: "antigravity",
            label: "Antigravity",
            scope: "user",
            format: "json",
            config_path: "~/.gemini/config/mcp_config.json",
            connected: false,
            supports_hooks: true,
            vsix_compatible: true,
            status: "unconfigured",
          },
          {
            id: "windsurf",
            label: "Windsurf",
            scope: "user",
            format: "json",
            config_path: "~/.codeium/windsurf/mcp_config.json",
            connected: false,
            supports_hooks: false,
            vsix_compatible: true,
            status: "unconfigured",
          },
          {
            id: "codex",
            label: "Codex CLI",
            scope: "workspace",
            format: "toml",
            config_path: ".codex/config.toml",
            connected: false,
            supports_hooks: false,
            vsix_compatible: false,
            status: "unconfigured",
          },
        ],
      },
      200,
      request,
      url
    );
  }

  return jsonResp({ error: "not found" }, 404, request, url);
}
