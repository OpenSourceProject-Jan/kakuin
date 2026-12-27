/** L3 write routes (POST / PUT / PATCH /api/*). Never imports routes/reads.ts. */
import {
  ALLOWED_CHECKS,
  MAX_REWORK,
  TIER_CHECKS,
  TIER_PLANS,
  VETO_ROLES,
  computeWaves,
  evalJevWithAnswers,
  evalTrace,
  evaluateScope,
  extractAcs,
  makeStamp,
  type CheckKey,
  type Tier,
  type VerdictEvidence,
} from "../domain/engine.ts";
import { IDE_KV_PREFIX, IDE_TTL_SECS, nowSec, type Env } from "../env.ts";
import { jsonResp, safeIdent, safeRunId } from "../http/security.ts";
import {
  buildRolesPayload,
  deleteUserSubagentConfig,
  deleteWorkflow,
  emitEvent,
  getProjectCommands,
  listWorkflows,
  loadVerdictsForRun,
  recordAgentActivity,
  saveUserSubagentConfig,
  toggleWorkflow,
  upsertWorkflow,
} from "../infra/store.ts";

const MAX_BODY_BYTES = 128 * 1024;

export async function handleWriteApi(
  request: Request,
  env: Env,
  url: URL,
  authSource: "bearer" | "ui"
): Promise<Response> {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  const clHeader = request.headers.get("content-length");
  if (clHeader && Number(clHeader) > MAX_BODY_BYTES) {
    return jsonResp({ error: "Payload quá lớn" }, 413, request, url);
  }
  let body: Record<string, unknown> = {};
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return jsonResp({ error: "Payload quá lớn" }, 413, request, url);
  }
  if (rawBody.trim()) {
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResp({ error: "JSON không hợp lệ" }, 400, request, url);
    }
  }

  // Dynamic /api/runs/:id/... routes
  if (path.startsWith("/api/runs/")) {
    let segs: string[];
    try {
      segs = path
        .slice("/api/runs/".length)
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
    } catch {
      return jsonResp({ error: "Mã run không hợp lệ" }, 400, request, url);
    }
    if (segs.length > 0 && !safeRunId(segs[0])) {
      return jsonResp({ error: "Mã run không hợp lệ" }, 400, request, url);
    }

    if (segs.length === 2 && segs[1] === "spec" && method === "PATCH") {
      const runId = segs[0];
      const specMd = typeof body.spec_md === "string" ? body.spec_md : "";
      const ts = nowSec();
      const upd = await env.DB.prepare(
        "UPDATE runs SET spec_md = ?, updated_at = ? WHERE id = ?"
      )
        .bind(specMd, ts, runId)
        .run();
      if ((upd.meta?.changes ?? 0) === 0) {
        return jsonResp({ error: "Không tìm thấy run" }, 404, request, url);
      }
      if (env.ARTIFACTS) {
        await env.ARTIFACTS.put(`runs/${runId}/SPEC.md`, specMd).catch(
          () => {}
        );
      }
      const verdicts = await loadVerdictsForRun(env, runId);
      return jsonResp(
        {
          ok: true,
          run_id: runId,
          spec_md: specMd,
          acs: extractAcs(specMd),
          trace: evalTrace(specMd, verdicts, runId),
        },
        200,
        request,
        url
      );
    }

    if (segs.length === 3 && segs[1] === "tasks" && method === "PATCH") {
      const [runId, , rawTaskId] = segs;
      const taskId = safeIdent(rawTaskId, 40, "");
      if (!taskId) {
        return jsonResp({ error: "Mã task không hợp lệ" }, 400, request, url);
      }
      const status = typeof body.status === "string" ? body.status : "";
      const summary =
        typeof body.summary === "string"
          ? body.summary.trim().slice(0, 500)
          : "";
      if (
        !["pending", "working", "pass", "fail", "veto", "rework"].includes(
          status
        )
      ) {
        return jsonResp(
          { error: "Trạng thái task không hợp lệ" },
          400,
          request,
          url
        );
      }
      const taskRow = await env.DB.prepare(
        "SELECT role FROM tasks WHERE run_id = ? AND task_id = ?"
      )
        .bind(runId, taskId)
        .first<{ role: string }>();
      if (!taskRow)
        return jsonResp({ error: "Không tìm thấy task" }, 404, request, url);
      const ts = nowSec();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE tasks SET status = ?, summary = ?, updated_at = ? WHERE run_id = ? AND task_id = ?"
        ).bind(status, summary, ts, runId, taskId),
        env.DB.prepare("UPDATE runs SET updated_at = ? WHERE id = ?").bind(
          ts,
          runId
        ),
      ]);
      const evType = status === "working" ? "task_start" : "task_end";
      await emitEvent(
        env,
        evType,
        { run: runId, task: taskId, role: taskRow.role, status, summary },
        runId,
        taskRow.role
      );
      return jsonResp(
        {
          ok: true,
          run_id: runId,
          task_id: taskId,
          role: taskRow.role,
          status,
          summary,
        },
        200,
        request,
        url
      );
    }

    if (segs.length === 2 && segs[1] === "verdicts" && method === "POST") {
      const runId = segs[0];
      const taskId = safeIdent(body.task_id, 40, "");
      const role = safeIdent(body.role, 40, "");
      const status = typeof body.status === "string" ? body.status : "";
      const summary =
        typeof body.summary === "string"
          ? body.summary.trim().slice(0, 500)
          : "";
      const evidence = Array.isArray(body.evidence)
        ? (body.evidence as VerdictEvidence[])
        : [];

      if (
        !taskId ||
        !role ||
        !["pass", "fail", "veto", "needs_info"].includes(status)
      ) {
        return jsonResp(
          { error: "task_id, role hoặc status không hợp lệ" },
          400,
          request,
          url
        );
      }
      if (status === "veto" && !VETO_ROLES.has(role)) {
        return jsonResp(
          { error: `Role '${role}' không có quyền VETO.` },
          409,
          request,
          url
        );
      }
      const runRow = await env.DB.prepare(
        "SELECT spec_md FROM runs WHERE id = ?"
      )
        .bind(runId)
        .first<{ spec_md: string }>();
      if (!runRow)
        return jsonResp({ error: "Không tìm thấy run" }, 404, request, url);

      const ts = nowSec();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO verdicts (run_id, task_id, role, status, summary, evidence_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(run_id, task_id) DO UPDATE SET
             role = excluded.role,
             status = excluded.status,
             summary = excluded.summary,
             evidence_json = excluded.evidence_json,
             created_at = excluded.created_at`
        ).bind(
          runId,
          taskId,
          role,
          status,
          summary,
          JSON.stringify(evidence),
          ts
        ),
        env.DB.prepare(
          "UPDATE tasks SET status = ?, summary = ?, updated_at = ? WHERE run_id = ? AND task_id = ?"
        ).bind(status, summary, ts, runId, taskId),
      ]);

      const verdicts = await loadVerdictsForRun(env, runId);
      const trace = evalTrace(runRow.spec_md, verdicts, runId);
      const nextStatus =
        trace.vetoed.length > 0 ? "vetoed" : trace.ok ? "sealed" : "active";
      await env.DB.prepare(
        "UPDATE runs SET status = ?, updated_at = ? WHERE id = ?"
      )
        .bind(nextStatus, ts, runId)
        .run();
      await emitEvent(
        env,
        "task_end",
        { run: runId, task: taskId, role, status, summary },
        runId,
        role
      );

      return jsonResp(
        {
          ok: true,
          verdict: {
            task_id: taskId,
            role,
            status,
            summary,
            evidence,
            created_at: ts,
          },
          run_status: nextStatus,
          trace,
        },
        200,
        request,
        url
      );
    }

    if (segs.length === 2 && segs[1] === "rework" && method === "POST") {
      const runId = segs[0];
      const reason =
        typeof body.reason === "string"
          ? body.reason.trim().slice(0, 300)
          : "Rework requested via UI";
      const runRow = await env.DB.prepare(
        "SELECT rework_count FROM runs WHERE id = ?"
      )
        .bind(runId)
        .first<{ rework_count: number }>();
      if (!runRow)
        return jsonResp({ error: "Không tìm thấy run" }, 404, request, url);
      if (runRow.rework_count >= MAX_REWORK) {
        return jsonResp(
          {
            error: `Đã chạm giới hạn rework (${runRow.rework_count}/${MAX_REWORK}).`,
          },
          409,
          request,
          url
        );
      }

      const nextRound = runRow.rework_count + 1;
      const ts = nowSec();
      const resetRes = await env.DB.prepare(
        "SELECT task_id FROM tasks WHERE run_id = ? AND (role IN ('implementer','verifier') OR status IN ('fail','veto'))"
      )
        .bind(runId)
        .all<{ task_id: string }>();
      const resetIds = (resetRes.results ?? []).map((r) => r.task_id);

      await env.DB.batch([
        env.DB.prepare(
          "UPDATE tasks SET status = 'rework', summary = ?, updated_at = ? WHERE run_id = ? AND (role IN ('implementer','verifier') OR status IN ('fail','veto'))"
        ).bind(reason, ts, runId),
        env.DB.prepare(
          "DELETE FROM verdicts WHERE run_id = ? AND status IN ('fail','veto')"
        ).bind(runId),
        env.DB.prepare(
          "UPDATE runs SET rework_count = ?, status = 'active', updated_at = ? WHERE id = ?"
        ).bind(nextRound, ts, runId),
      ]);
      await emitEvent(
        env,
        "rework",
        { run: runId, round: nextRound, reset: resetIds, reason },
        runId,
        "main"
      );
      return jsonResp(
        {
          ok: true,
          run_id: runId,
          round: nextRound,
          max_rework: MAX_REWORK,
          reset: resetIds,
        },
        200,
        request,
        url
      );
    }
  }

  if (method === "POST" && path === "/api/jev") {
    const task = typeof body.task === "string" ? body.task.trim() : "";
    const answers =
      body.answers && typeof body.answers === "object"
        ? (body.answers as Record<string, string>)
        : {};
    return jsonResp(evalJevWithAnswers(task, answers), 200, request, url);
  }

  if (method === "POST" && path === "/api/runs") {
    const task =
      typeof body.task === "string" ? body.task.trim().slice(0, 2000) : "";
    if (!task)
      return jsonResp(
        { error: "Thiếu mô tả yêu cầu (task)" },
        400,
        request,
        url
      );
    const answers =
      body.answers && typeof body.answers === "object"
        ? (body.answers as Record<string, string>)
        : {};
    const jev = evalJevWithAnswers(task, answers);
    const reqTier = body.tier;
    const tier: Tier =
      reqTier === "low" || reqTier === "standard" || reqTier === "high"
        ? reqTier
        : (jev.tier ?? "standard");
    const plan = TIER_PLANS[tier];
    const waves = computeWaves(plan);
    const waveMap = new Map<string, number>();
    waves.forEach((group, idx) =>
      group.forEach((tid) => waveMap.set(tid, idx + 1))
    );

    let runId = makeStamp();
    const exists = await env.DB.prepare("SELECT id FROM runs WHERE id = ?")
      .bind(runId)
      .first();
    if (exists) runId = `${runId}-${Math.floor(Math.random() * 900 + 100)}`;

    const specMd =
      typeof body.spec_md === "string" && body.spec_md.trim()
        ? body.spec_md
        : `# ${task}\n- AC-1: Yêu cầu cốt lõi hoàn tất và có bằng chứng kiểm thử\n`;
    const ts = nowSec();
    const jevJson = JSON.stringify({ ...jev, task, tier });

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        "INSERT INTO runs (id, task, tier, status, jev_json, spec_md, report_md, rework_count, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, '', 0, ?, ?)"
      ).bind(runId, task, tier, jevJson, specMd, ts, ts),
      ...plan.map((t) =>
        env.DB.prepare(
          "INSERT INTO tasks (run_id, task_id, role, mode, depends_on, wave, status, summary, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?)"
        ).bind(
          runId,
          t.id,
          t.role,
          t.mode,
          JSON.stringify(t.depends_on),
          waveMap.get(t.id) ?? 1,
          ts
        )
      ),
    ];
    await env.DB.batch(stmts);

    if (env.ARTIFACTS) {
      await env.ARTIFACTS.put(`runs/${runId}/SPEC.md`, specMd).catch(() => {});
    }
    await emitEvent(
      env,
      "run_start",
      { run: runId, task, tier },
      runId,
      "main"
    );
    return jsonResp(
      {
        run: runId,
        tier,
        jev: { ...jev, task, tier },
        plan,
        spec_md: specMd,
        command: `/team-dev ${task}`,
      },
      200,
      request,
      url
    );
  }

  if (method === "PUT" && path === "/api/project/checks") {
    const cmds = body.commands;
    if (!cmds || typeof cmds !== "object") {
      return jsonResp({ error: "Thiếu object commands" }, 400, request, url);
    }
    const ts = nowSec();
    const clean: Partial<Record<CheckKey, string>> = {};
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare("DELETE FROM project_checks"),
    ];
    for (const [k, v] of Object.entries(cmds as Record<string, unknown>)) {
      if (!ALLOWED_CHECKS.includes(k as CheckKey)) continue;
      if (typeof v === "string" && v.trim()) {
        const cmd = v.trim().slice(0, 300);
        clean[k as CheckKey] = cmd;
        stmts.push(
          env.DB.prepare(
            "INSERT INTO project_checks (check_key, command, updated_at) VALUES (?, ?, ?)"
          ).bind(k, cmd, ts)
        );
      }
    }
    await env.DB.batch(stmts);
    return jsonResp({ ok: true, commands: clean }, 200, request, url);
  }

  if (
    method === "POST" &&
    (path === "/api/gate" || path === "/api/gate/report")
  ) {
    const rawTier = typeof body.tier === "string" ? body.tier : "standard";
    const tier: Tier =
      rawTier === "low" || rawTier === "standard" || rawTier === "high"
        ? rawTier
        : "standard";
    const allowUnverified = body.allow_unverified === true;
    const runId =
      typeof body.run_id === "string" && safeRunId(body.run_id)
        ? body.run_id
        : null;
    const reqChecks = TIER_CHECKS[tier];
    const cmds = await getProjectCommands(env);

    const providedResults =
      body.results && typeof body.results === "object"
        ? (body.results as Record<
            string,
            {
              status?: string;
              exit_code?: number;
              cmd?: string;
              output?: string;
              duration_ms?: number;
            }
          >)
        : {};
    const results: Record<
      string,
      {
        status: string;
        cmd?: string;
        exit_code?: number;
        duration_ms?: number;
        output?: string;
      }
    > = {};
    let hasFail = false;
    let hasUnverified = false;
    for (const ck of reqChecks) {
      const p = providedResults[ck];
      if (
        p &&
        (p.status === "pass" ||
          p.status === "fail" ||
          p.status === "unverified")
      ) {
        results[ck] = p as {
          status: string;
          cmd?: string;
          exit_code?: number;
          duration_ms?: number;
          output?: string;
        };
        if (p.status === "fail") hasFail = true;
        if (p.status === "unverified") hasUnverified = true;
      } else {
        hasUnverified = true;
        results[ck] = {
          status: "unverified",
          cmd: cmds[ck],
          output:
            "Edge Worker cannot execute local shell commands. Push real results via POST /api/gate/report or run `kakuin gate` locally.",
        };
      }
    }

    const ok = !hasFail && (!hasUnverified || allowUnverified);
    const exitCode = ok ? 0 : 1;
    const ts = nowSec();
    const ins = await env.DB.prepare(
      "INSERT INTO gate_runs (run_id, tier, allow_unverified, ok, exit_code, results_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        runId,
        tier,
        allowUnverified ? 1 : 0,
        ok ? 1 : 0,
        exitCode,
        JSON.stringify(results),
        ts
      )
      .run();
    const gid = Number(ins.meta?.last_row_id ?? 0);

    if (env.ARTIFACTS) {
      await env.ARTIFACTS.put(
        `gates/${gid}.json`,
        JSON.stringify({ tier, ok, exit_code: exitCode, results }, null, 2)
      ).catch(() => {});
    }
    await emitEvent(
      env,
      "gate",
      { run: runId, tier, ok, exit_code: exitCode, gate_run_id: gid, results },
      runId,
      "verifier"
    );
    return jsonResp(
      { ok, tier, gate_run_id: gid, exit_code: exitCode, results },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/trace") {
    const reqRun = typeof body.run === "string" ? body.run : "";
    let runId = reqRun;
    if (!runId) {
      const latest = await env.DB.prepare(
        "SELECT id FROM runs ORDER BY created_at DESC LIMIT 1"
      ).first<{ id: string }>();
      runId = latest?.id ?? "";
    }
    if (!runId)
      return jsonResp(
        { error: "Chưa có run nào để trace." },
        404,
        request,
        url
      );
    const runRow = await env.DB.prepare("SELECT spec_md FROM runs WHERE id = ?")
      .bind(runId)
      .first<{ spec_md: string }>();
    if (!runRow)
      return jsonResp({ error: "Không tìm thấy run." }, 404, request, url);
    const verdicts = await loadVerdictsForRun(env, runId);
    const trace = evalTrace(runRow.spec_md, verdicts, runId);
    await emitEvent(
      env,
      "trace",
      {
        run: runId,
        ok: trace.ok,
        missing: trace.missing,
        vetoed: trace.vetoed,
      },
      runId,
      "verifier"
    );
    return jsonResp(trace, 200, request, url);
  }

  if (method === "PUT" && path === "/api/subagents/config") {
    const saved = await saveUserSubagentConfig(
      env,
      body.user ?? "default",
      body.overrides ?? {},
      body.custom_roles ?? []
    );
    if (!saved.ok)
      return jsonResp({ error: saved.error }, saved.status, request, url);
    const full = await buildRolesPayload(env, saved.config.user);
    if (!full.ok)
      return jsonResp({ error: full.error }, full.status, request, url);
    return jsonResp(
      {
        ok: true,
        user: full.config.user,
        users: full.payload.users,
        overrides: full.config.overrides,
        custom_roles: full.config.custom_roles,
        updated_at: full.config.updated_at,
        effective_roles: [
          ...full.payload.core,
          ...full.payload.experimental,
          ...full.payload.custom,
        ],
        max_rework: full.payload.max_rework,
      },
      200,
      request,
      url
    );
  }

  if (method === "DELETE" && path === "/api/subagents/config") {
    const uid =
      url.searchParams.get("user") ??
      (typeof body.user === "string" ? body.user : "default");
    const del = await deleteUserSubagentConfig(env, uid);
    if (!del.ok)
      return jsonResp({ error: del.error }, del.status, request, url);
    const full = await buildRolesPayload(env, del.user);
    if (!full.ok)
      return jsonResp({ error: full.error }, full.status, request, url);
    return jsonResp(
      {
        ok: true,
        reset: true,
        user: full.config.user,
        users: full.payload.users,
        overrides: full.config.overrides,
        custom_roles: full.config.custom_roles,
        updated_at: full.config.updated_at,
        effective_roles: [
          ...full.payload.core,
          ...full.payload.experimental,
          ...full.payload.custom,
        ],
        max_rework: full.payload.max_rework,
      },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/roles/check-pair") {
    const maker = typeof body.maker === "string" ? body.maker : "";
    const checker = typeof body.checker === "string" ? body.checker : "";
    const same = Boolean(maker) && maker === checker;
    const checkerVeto = VETO_ROLES.has(checker);
    const status = same ? "blocked" : checkerVeto ? "ok" : "warn";
    const message = same
      ? "Vi phạm Maker ≠ Checker: một role không được tự kiểm tra bài mình làm."
      : checkerVeto
        ? "Hợp lệ: người kiểm độc lập và có quyền VETO."
        : "Khác role nhưng người kiểm chưa có quyền VETO.";
    return jsonResp(
      { ok: !same, status, maker, checker, checker_veto: checkerVeto, message },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/init") {
    const ai = typeof body.ai === "string" ? body.ai : "auto";
    return jsonResp(
      {
        ok: true,
        dry_run: true,
        targets: ai
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        counts: { create: 1 },
        items: [{ path: `kakuin init --ai ${ai}`, action: "create" }],
      },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/hooks") {
    const action = typeof body.action === "string" ? body.action : "status";
    return jsonResp(
      {
        ok: true,
        action,
        dry_run: true,
        results: {
          claude: `Run locally: kakuin hooks ${action} --ai claude`,
          antigravity: `Run locally: kakuin hooks ${action} --ai antigravity`,
        },
      },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/message") {
    const text =
      typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
    if (!text)
      return jsonResp(
        { error: "Nội dung tin nhắn đang trống." },
        400,
        request,
        url
      );
    const role = safeIdent(body.role, 40, "main");
    const kind =
      body.kind === "reply" || body.kind === "note" ? body.kind : "directive";
    const runId =
      typeof body.run === "string" && safeRunId(body.run) ? body.run : null;
    const id = `msg-${makeStamp()}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const ts = nowSec();
    await env.DB.prepare(
      "INSERT INTO inbox_messages (id, run_id, role, kind, text, source, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)"
    )
      .bind(id, runId, role, kind, text, authSource, ts)
      .run();
    await emitEvent(
      env,
      "user_message",
      { id, role, text, kind, run: runId, source: authSource },
      runId,
      role
    );
    return jsonResp(
      {
        ok: true,
        id,
        role,
        text,
        kind,
        run: runId,
        inbox: "cloudflare:d1/inbox_messages",
      },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/inbox/ack") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return jsonResp({ error: "Thiếu message id." }, 400, request, url);
    const existing = await env.DB.prepare(
      "SELECT id, run_id, role, kind, text, source, status, acked_by, acked_at, reply, created_at FROM inbox_messages WHERE id = ?"
    )
      .bind(id)
      .first<{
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
    if (!existing)
      return jsonResp(
        { error: "Không tìm thấy message id trong hàng đợi." },
        404,
        request,
        url
      );
    if (existing.status === "acked") {
      return jsonResp(
        {
          ok: true,
          message: {
            ...existing,
            run: existing.run_id,
            ts: existing.created_at,
            already_acked: true,
          },
        },
        200,
        request,
        url
      );
    }
    const ackedBy = safeIdent(body.client, 40, "ide");
    const ackedAt = makeStamp();
    const reply =
      typeof body.reply === "string" && body.reply.trim()
        ? body.reply.trim().slice(0, 500)
        : null;
    await env.DB.prepare(
      "UPDATE inbox_messages SET status = 'acked', acked_by = ?, acked_at = ?, reply = ? WHERE id = ?"
    )
      .bind(ackedBy, ackedAt, reply, id)
      .run();
    await emitEvent(
      env,
      "inbox_ack",
      { id, role: existing.role, acked_by: ackedBy, reply },
      existing.run_id,
      existing.role
    );
    return jsonResp(
      {
        ok: true,
        message: {
          id,
          run: existing.run_id,
          role: existing.role,
          kind: existing.kind,
          text: existing.text,
          status: "acked",
          acked_by: ackedBy,
          acked_at: ackedAt,
          reply,
          ts: existing.created_at,
        },
      },
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/events") {
    const rawType = typeof body.type === "string" ? body.type.trim() : "";
    if (!rawType || rawType.length > 40 || !/^[a-zA-Z0-9_-]+$/.test(rawType)) {
      return jsonResp(
        { error: "Loại sự kiện (type) không hợp lệ." },
        400,
        request,
        url
      );
    }
    const data: Record<string, unknown> =
      body.data && typeof body.data === "object"
        ? { ...(body.data as Record<string, unknown>) }
        : {};
    for (const k of [
      "role",
      "task",
      "status",
      "summary",
      "run",
      "source",
      "file",
    ]) {
      if (typeof body[k] === "string" && (body[k] as string).trim()) {
        data[k] = (body[k] as string).trim().slice(0, 240);
      }
    }
    if (!data.source) data.source = authSource;
    await emitEvent(
      env,
      rawType,
      data,
      typeof data.run === "string" ? data.run : null,
      typeof data.role === "string" ? data.role : null
    );
    const last = await env.DB.prepare("SELECT MAX(id) AS m FROM events").first<{
      m: number;
    }>();
    return jsonResp(
      { ok: true, type: rawType, next_offset: Number(last?.m ?? 0) },
      200,
      request,
      url
    );
  }

  if (method === "PUT" && path === "/api/workflows") {
    const res = await upsertWorkflow(env, body);
    if (!res.ok)
      return jsonResp({ error: res.error }, res.status, request, url);
    return jsonResp({ ok: true, workflow: res.workflow }, 200, request, url);
  }

  if (path.startsWith("/api/workflows/")) {
    const segs = path
      .slice("/api/workflows/".length)
      .split("/")
      .filter(Boolean);
    if (segs.length === 2 && segs[1] === "toggle" && method === "PATCH") {
      const res = await toggleWorkflow(env, segs[0], body.active !== false);
      if (!res.ok)
        return jsonResp({ error: res.error }, res.status, request, url);
      return jsonResp({ ok: true, workflow: res.workflow }, 200, request, url);
    }
    if (segs.length === 2 && segs[1] === "apply" && method === "POST") {
      const res = await toggleWorkflow(env, segs[0], true);
      if (!res.ok)
        return jsonResp({ error: res.error }, res.status, request, url);
      const wf = res.workflow;
      const stepsTxt = wf.steps
        .map((s) => `${s.id} (@${s.role}: ${s.title})`)
        .join(" -> ");
      const directive = `Apply workflow '${wf.name}' [${wf.id}] (tier=${wf.tier}). Steps: ${stepsTxt}. Rules: ${wf.rules.join("; ")}.`;
      const msgId = `msg-${Math.round(nowSec() * 1000)}-${Math.random().toString(36).slice(2, 6)}`;
      const ts = nowSec();
      await env.DB.prepare(
        `INSERT INTO inbox_messages (id, run_id, role, kind, text, source, status, created_at)
         VALUES (?, ?, 'main', 'workflow', ?, ?, 'pending', ?)`
      )
        .bind(msgId, null, directive, authSource, ts)
        .run();
      await emitEvent(
        env,
        "workflow_applied",
        { workflow_id: wf.id, name: wf.name, tier: wf.tier, inbox_id: msgId },
        null,
        "main"
      );
      return jsonResp(
        {
          ok: true,
          workflow: wf,
          inbox_message: {
            id: msgId,
            role: "main",
            kind: "workflow",
            text: directive,
            status: "pending",
            ts,
          },
        },
        200,
        request,
        url
      );
    }
    if (segs.length === 1 && method === "DELETE") {
      const res = await deleteWorkflow(env, segs[0]);
      if (!res.ok)
        return jsonResp({ error: res.error }, res.status, request, url);
      return jsonResp(res, 200, request, url);
    }
  }

  if (method === "POST" && path === "/api/activity") {
    const res = await recordAgentActivity(env, body);
    if (!res.ok)
      return jsonResp({ error: res.error }, res.status, request, url);
    return jsonResp(res, 200, request, url);
  }

  if (method === "POST" && path === "/api/scope/check") {
    const files = Array.isArray(body.files)
      ? body.files.filter((v): v is string => typeof v === "string")
      : [];
    const { active_workflows } = await listWorkflows(env);
    const allowed: string[] = [];
    const forbidden: string[] = [];
    for (const wf of active_workflows) {
      for (const p of wf.allowed_paths ?? [])
        if (!allowed.includes(p)) allowed.push(p);
      for (const p of wf.forbidden_paths ?? [])
        if (!forbidden.includes(p)) forbidden.push(p);
    }
    if (Array.isArray(body.allowed_paths)) {
      for (const p of body.allowed_paths) {
        if (typeof p === "string" && p.trim() && !allowed.includes(p.trim()))
          allowed.push(p.trim());
      }
    }
    if (Array.isArray(body.forbidden_paths)) {
      for (const p of body.forbidden_paths) {
        if (typeof p === "string" && p.trim() && !forbidden.includes(p.trim()))
          forbidden.push(p.trim());
      }
    }
    return jsonResp(
      evaluateScope(files, allowed, forbidden),
      200,
      request,
      url
    );
  }

  if (method === "POST" && path === "/api/ide/register") {
    const client = safeIdent(body.client, 32, "vscode");
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 64)
        : client;
    const version =
      typeof body.version === "string" ? body.version.trim().slice(0, 32) : "";
    const workspace =
      typeof body.workspace === "string"
        ? body.workspace.trim().slice(0, 240)
        : "";
    const capabilities = Array.isArray(body.capabilities)
      ? body.capabilities
          .filter((v): v is string => typeof v === "string")
          .slice(0, 16)
      : [];
    const ts = nowSec();
    const id = `ide-${client}-${encodeURIComponent(workspace || "default").slice(0, 48)}`;
    const session = {
      id,
      client,
      name,
      version,
      workspace,
      capabilities,
      active_file: null,
      diagnostics: { errors: 0, warnings: 0 },
      connected_at: ts,
      last_seen: ts,
    };
    await env.IDE_KV.put(`${IDE_KV_PREFIX}${id}`, JSON.stringify(session), {
      expirationTtl: IDE_TTL_SECS,
    });
    await emitEvent(
      env,
      "ide_connected",
      { session_id: id, client, name },
      null,
      "main"
    );
    return jsonResp({ ok: true, session }, 200, request, url);
  }

  if (method === "POST" && path === "/api/ide/heartbeat") {
    const id =
      typeof body.session_id === "string"
        ? body.session_id
        : typeof body.id === "string"
          ? body.id
          : "";
    if (!id)
      return jsonResp({ error: "Missing session_id" }, 400, request, url);
    const existing = await env.IDE_KV.get(`${IDE_KV_PREFIX}${id}`, "json");
    if (!existing || typeof existing !== "object") {
      return jsonResp(
        { error: "Phiên IDE không tồn tại hoặc đã hết hạn." },
        404,
        request,
        url
      );
    }
    const updated = {
      ...(existing as Record<string, unknown>),
      last_seen: nowSec(),
      ...(typeof body.active_file === "string"
        ? { active_file: body.active_file.slice(0, 200) }
        : {}),
      ...(body.diagnostics && typeof body.diagnostics === "object"
        ? { diagnostics: body.diagnostics }
        : {}),
    };
    await env.IDE_KV.put(`${IDE_KV_PREFIX}${id}`, JSON.stringify(updated), {
      expirationTtl: IDE_TTL_SECS,
    });
    return jsonResp({ ok: true }, 200, request, url);
  }

  return jsonResp({ error: "not found" }, 404, request, url);
}
