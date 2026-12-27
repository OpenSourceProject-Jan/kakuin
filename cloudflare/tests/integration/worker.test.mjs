import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { after, before, describe, it } from "node:test";

const PORT = 8789;
const BASE = `http://127.0.0.1:${PORT}`;
const UI_HEADERS = {
  "Content-Type": "application/json",
  "X-Kakuin-UI": "1",
  Origin: BASE,
};

function killTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/F", "/T", "/PID", String(pid)], {
      stdio: "ignore",
    });
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already exited
      }
    }
  }
}

async function waitForHealth(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return await r.json();
    } catch {
      // retry until wrangler dev boots
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error("wrangler dev did not become ready in time");
}

async function req(method, path, body, headers = UI_HEADERS) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers:
      body !== undefined ? headers : headers === UI_HEADERS ? {} : headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json")
    ? await res.json()
    : await res.text();
  return { status: res.status, headers: res.headers, data };
}

let proc;
let logs = "";
let sharedRunId;

describe("Cloudflare Worker + D1 + KV + Static Assets integration", () => {
  before(async () => {
    proc = spawn(
      process.platform === "win32" ? "npx.cmd" : "npx",
      [
        "wrangler",
        "dev",
        "--local",
        "--ip",
        "127.0.0.1",
        "--port",
        String(PORT),
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
        detached: process.platform !== "win32",
      }
    );
    proc.stdout.on("data", (c) => (logs += c.toString()));
    proc.stderr.on("data", (c) => (logs += c.toString()));
    await waitForHealth();
  });

  after(() => {
    if (proc) killTree(proc.pid);
  });

  describe("Health & Static Assets CDN", () => {
    it("reports cloudflare-workers runtime, d1, and workers-kv", async () => {
      const res = await req("GET", "/api/health");
      assert.equal(res.status, 200);
      assert.equal(res.data.ok, true);
      assert.equal(res.data.runtime, "cloudflare-workers");
      assert.equal(res.data.db, "d1");
      assert.equal(res.data.kv, "workers-kv");
    });

    it("serves static HTML routes and animated WebP avatars", async () => {
      const home = await req("GET", "/");
      assert.equal(home.status, 200);
      assert.ok(String(home.headers.get("content-type")).includes("text/html"));

      const office = await req("GET", "/office/");
      assert.equal(office.status, 200);

      const sprite = await req("GET", "/avatars/reviewer.webp");
      assert.equal(sprite.status, 200);
      assert.ok(
        String(sprite.headers.get("content-type")).includes("image/webp")
      );
    });
  });

  describe("Security (CORS, CSRF, Bearer Auth)", () => {
    it("rejects missing X-Kakuin-UI, evil origin, and invalid bearer token", async () => {
      const noHeader = await req(
        "POST",
        "/api/jev",
        { task: "hi" },
        { "Content-Type": "application/json" }
      );
      assert.equal(noHeader.status, 403);

      const evilOrigin = await req(
        "POST",
        "/api/jev",
        { task: "hi" },
        {
          "Content-Type": "application/json",
          "X-Kakuin-UI": "1",
          Origin: "https://evil.example",
        }
      );
      assert.equal(evilOrigin.status, 403);

      const badBearer = await req(
        "POST",
        "/api/jev",
        { task: "hi" },
        { "Content-Type": "application/json", Authorization: "Bearer deadbeef" }
      );
      assert.equal(badBearer.status, 401);
    });

    it("handles OPTIONS preflight for allowed vs blocked origins", async () => {
      const okOpt = await fetch(`${BASE}/api/events`, {
        method: "OPTIONS",
        headers: { Origin: "http://localhost:3001" },
      });
      assert.equal(okOpt.status, 204);

      const badOpt = await fetch(`${BASE}/api/events`, {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example" },
      });
      assert.equal(badOpt.status, 403);
    });
  });

  describe("Workflow Engine & D1 Persistence", () => {
    it("runs full lifecycle including Maker!=Checker 409, rework limit 409, and sealed state", async () => {
      const jev = await req("POST", "/api/jev", {
        task: "Add webhook HMAC auth verification",
      });
      assert.equal(jev.status, 200);
      assert.equal(jev.data.tier, "high");

      const created = await req("POST", "/api/runs", {
        task: "Add webhook HMAC auth verification",
        spec_md: "- AC-1: Verify HMAC\n- AC-2: Constant time\n",
      });
      assert.equal(created.status, 200);
      sharedRunId = created.data.run;

      const list = await req("GET", "/api/runs");
      assert.equal(list.status, 200);
      assert.ok(list.data.runs.some((r) => r.id === sharedRunId));

      const detail = await req("GET", `/api/runs/${sharedRunId}`);
      assert.equal(detail.status, 200);
      assert.deepEqual(detail.data.acs, ["AC-1", "AC-2"]);

      const specUpd = await req("PATCH", `/api/runs/${sharedRunId}/spec`, {
        spec_md: "- AC-1: Verify HMAC\n",
      });
      assert.equal(specUpd.status, 200);

      const taskUpd = await req("PATCH", `/api/runs/${sharedRunId}/tasks/T1`, {
        status: "working",
        summary: "drafting",
      });
      assert.equal(taskUpd.status, 200);

      const nonVeto = await req("POST", `/api/runs/${sharedRunId}/verdicts`, {
        task_id: "T4",
        role: "implementer",
        status: "veto",
        summary: "nope",
        evidence: [],
      });
      assert.equal(nonVeto.status, 409);

      const veto = await req("POST", `/api/runs/${sharedRunId}/verdicts`, {
        task_id: "T2",
        role: "security",
        status: "veto",
        summary: "timing leak",
        evidence: [{ ac: "AC-1", type: "log", ref: "sast.json" }],
      });
      assert.equal(veto.status, 200);
      assert.equal(veto.data.run_status, "vetoed");

      const rw1 = await req("POST", `/api/runs/${sharedRunId}/rework`, {
        reason: "use ct_eq",
      });
      assert.equal(rw1.status, 200);
      assert.equal(rw1.data.round, 1);

      const rw2 = await req("POST", `/api/runs/${sharedRunId}/rework`, {
        reason: "add fuzz test",
      });
      assert.equal(rw2.status, 200);
      assert.equal(rw2.data.round, 2);

      const rw3 = await req("POST", `/api/runs/${sharedRunId}/rework`, {
        reason: "blocked",
      });
      assert.equal(rw3.status, 409);

      const sealed = await req("POST", `/api/runs/${sharedRunId}/verdicts`, {
        task_id: "T5",
        role: "test-engineer",
        status: "pass",
        summary: "tests green",
        evidence: [{ ac: "AC-1", type: "test", ref: "tests/hmac.rs" }],
      });
      assert.equal(sealed.status, 200);
      assert.equal(sealed.data.run_status, "sealed");
    });
  });

  describe("Project Checks, Gate Report & History", () => {
    it("saves checks, records pass and fail gate reports, and lists history", async () => {
      const putChk = await req("PUT", "/api/project/checks", {
        commands: { build: "cargo build", test: "cargo test" },
      });
      assert.equal(putChk.status, 200);

      const getChk = await req("GET", "/api/project/checks");
      assert.equal(getChk.status, 200);
      assert.equal(getChk.data.commands.build, "cargo build");

      const passRep = await req("POST", "/api/gate/report", {
        tier: "low",
        run_id: sharedRunId,
        results: {
          build: { status: "pass", exit_code: 0 },
          test: { status: "pass", exit_code: 0 },
        },
      });
      assert.equal(passRep.status, 200);
      assert.equal(passRep.data.ok, true);

      const failRep = await req("POST", "/api/gate/report", {
        tier: "low",
        run_id: sharedRunId,
        results: {
          build: { status: "pass", exit_code: 0 },
          test: { status: "fail", exit_code: 1 },
        },
      });
      assert.equal(failRep.status, 200);
      assert.equal(failRep.data.ok, false);

      const hist = await req("GET", "/api/gates/history");
      assert.equal(hist.status, 200);
      assert.ok(hist.data.history.length >= 2);
    });
  });

  describe("Workers KV IDE Registry & D1 Inbox", () => {
    it("registers IDE session, sends heartbeat, and handles idempotent inbox ack", async () => {
      const reg = await req("POST", "/api/ide/register", {
        client: "vscode",
        name: "VS Code",
        version: "1.95",
        workspace: "kakuin",
        capabilities: ["sse", "inbox"],
      });
      assert.equal(reg.status, 200);
      const sessionId = reg.data.session.id;

      const hb = await req("POST", "/api/ide/heartbeat", {
        session_id: sessionId,
        active_file: "src/index.ts",
        diagnostics: { errors: 0, warnings: 0 },
      });
      assert.equal(hb.status, 200);

      const sessions = await req("GET", "/api/ide/sessions");
      assert.equal(sessions.status, 200);
      assert.ok(sessions.data.sessions.some((s) => s.id === sessionId));

      const msg = await req("POST", "/api/message", {
        role: "security",
        text: "Check JWT exp",
        run: sharedRunId,
      });
      assert.equal(msg.status, 200);

      const pending = await req("GET", "/api/inbox?status=pending");
      assert.equal(pending.status, 200);
      assert.ok(pending.data.messages.some((m) => m.id === msg.data.id));

      const ack1 = await req("POST", "/api/inbox/ack", {
        id: msg.data.id,
        client: "vscode",
        reply: "done",
      });
      assert.equal(ack1.status, 200);
      assert.equal(ack1.data.message.status, "acked");

      const ack2 = await req("POST", "/api/inbox/ack", {
        id: msg.data.id,
        client: "vscode",
      });
      assert.equal(ack2.status, 200);
      assert.equal(ack2.data.message.already_acked, true);

      const missingAck = await req("POST", "/api/inbox/ack", {
        id: "msg-does-not-exist",
        client: "vscode",
      });
      assert.equal(missingAck.status, 404);
    });
  });

  describe("SSE Stream, Doctor & Roles", () => {
    it("streams SSE events, reports doctor ok, and checks role pairs", async () => {
      const sse = await req("GET", "/api/stream?since=0&once=1");
      assert.equal(sse.status, 200);
      assert.ok(
        String(sse.headers.get("content-type")).includes("text/event-stream")
      );
      assert.ok(String(sse.data).includes("event: connected"));
      assert.ok(String(sse.data).includes("event: run_start"));

      const doc = await req("GET", "/api/doctor");
      assert.equal(doc.status, 200);
      assert.equal(doc.data.ok, true);

      const roles = await req("GET", "/api/roles");
      assert.equal(roles.status, 200);
      assert.equal(roles.data.core.length, 8);
      assert.equal(roles.data.experimental.length, 6);

      const pairBlocked = await req("POST", "/api/roles/check-pair", {
        maker: "implementer",
        checker: "implementer",
      });
      assert.equal(pairBlocked.status, 200);
      assert.equal(pairBlocked.data.ok, false);
    });
  });

  describe("Per-User Sub-Agent Configuration (D1)", () => {
    it("isolates configs per user, blocks implementer veto (409), and resets cleanly", async () => {
      const badVeto = await req("PUT", "/api/subagents/config", {
        user: "alice",
        overrides: { implementer: { veto: true } },
        custom_roles: [],
      });
      assert.equal(badVeto.status, 409);

      const saved = await req("PUT", "/api/subagents/config", {
        user: "alice",
        overrides: {
          "red-team": {
            enabled: true,
            model: "pro",
            custom_instructions: "Focus on auth bypass",
          },
        },
        custom_roles: [
          {
            id: "frontend-ux",
            display_name: "Frontend UX",
            model: "flash",
            veto: false,
            enabled: true,
            description: "WCAG checker",
            custom_instructions: "Ensure contrast >= 4.5:1",
          },
        ],
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.data.ok, true);
      assert.equal(saved.data.user, "alice");

      const aliceRoles = await req("GET", "/api/roles?user=alice");
      assert.equal(aliceRoles.status, 200);
      assert.equal(aliceRoles.data.custom.length, 1);
      assert.equal(
        aliceRoles.data.experimental.find((r) => r.id === "red-team").enabled,
        true
      );

      const bobRoles = await req("GET", "/api/roles?user=bob");
      assert.equal(bobRoles.status, 200);
      assert.equal(bobRoles.data.custom.length, 0);
      assert.equal(
        bobRoles.data.experimental.find((r) => r.id === "red-team").enabled,
        false
      );

      const resetRes = await fetch(`${BASE}/api/subagents/config?user=alice`, {
        method: "DELETE",
        headers: UI_HEADERS,
      });
      const reset = { status: resetRes.status, data: await resetRes.json() };
      assert.equal(reset.status, 200);
      assert.equal(reset.data.reset, true);
      assert.equal(reset.data.custom_roles.length, 0);
    });
  });

  describe("Desktop App Downloads & IDE Connectors Parity", () => {
    it("returns downloadable artifacts and 6 IDE connector specs in desktop-required mode", async () => {
      const dl = await req("GET", "/api/downloads");
      assert.equal(dl.status, 200);
      assert.equal(dl.data.ok, true);
      assert.ok(dl.data.artifacts.some((a) => a.id === "desktop-win-x64"));
      assert.ok(dl.data.artifacts.some((a) => a.id === "ext-vscode-vsix"));

      const conn = await req("GET", "/api/ide/connectors");
      assert.equal(conn.status, 200);
      assert.equal(conn.data.mode, "desktop-required");
      assert.equal(conn.data.summary.total, 6);
      assert.equal(conn.data.connectors.length, 6);
    });
  });

  describe("User Workflows & Live MCP Activity (D1)", () => {
    it("seeds builtin workflows, supports custom CRUD/apply, blocks builtin delete (409), and logs live activity", async () => {
      const seeded = await req("GET", "/api/workflows");
      assert.equal(seeded.status, 200);
      assert.equal(seeded.data.workflows.length, 3);

      const saved = await req("PUT", "/api/workflows", {
        id: "cf-perf-guard",
        name: "Edge Perf Guard",
        description: "Verify cold start & payload size",
        tier: "standard",
        active: false,
        rules: ["Keep gzip under 50 KiB"],
        steps: [
          {
            id: "s1",
            title: "Measure bundle",
            role: "verifier",
            required: true,
          },
        ],
      });
      assert.equal(saved.status, 200);

      const toggled = await req(
        "PATCH",
        "/api/workflows/cf-perf-guard/toggle",
        { active: true }
      );
      assert.equal(toggled.status, 200);
      assert.equal(toggled.data.workflow.active, true);

      const applied = await req(
        "POST",
        "/api/workflows/cf-perf-guard/apply",
        {}
      );
      assert.equal(applied.status, 200);
      assert.equal(applied.data.inbox_message.kind, "workflow");

      const act = await req("POST", "/api/activity", {
        role: "verifier",
        agent: "cursor-agent",
        action: "Checking Worker bundle",
        status: "working",
        detail: "16 KiB gzip",
        workflow_id: "cf-perf-guard",
        step_id: "s1",
      });
      assert.equal(act.status, 200);

      const feed = await req("GET", "/api/activity?limit=5");
      assert.equal(feed.status, 200);
      assert.ok(feed.data.activities.length >= 1);
      assert.equal(feed.data.live_agents.verifier.agent, "cursor-agent");

      const delBuiltin = await fetch(`${BASE}/api/workflows/feature-tdd-gate`, {
        method: "DELETE",
        headers: UI_HEADERS,
      });
      assert.equal(delBuiltin.status, 409);

      const delCustom = await fetch(`${BASE}/api/workflows/cf-perf-guard`, {
        method: "DELETE",
        headers: UI_HEADERS,
      });
      assert.equal(delCustom.status, 200);

      const diff = await req("GET", "/api/git/diff");
      assert.equal(diff.status, 200);
      assert.equal(diff.data.mode, "desktop-required");

      const sc = await req("POST", "/api/scope/check", {
        files: ["src/index.ts", ".env"],
        allowed_paths: ["src/**"],
        forbidden_paths: [".env"],
      });
      assert.equal(sc.status, 200);
      assert.equal(sc.data.ok, false);
      assert.equal(sc.data.violations[0].path, ".env");

      const wt = await req("GET", "/api/worktrees");
      assert.equal(wt.status, 200);
      assert.equal(wt.data.mode, "desktop-required");

      const jobs = await req("GET", "/api/runner/jobs");
      assert.equal(jobs.status, 200);
      assert.equal(jobs.data.mode, "desktop-required");
    });
  });
});

process.on("exit", (code) => {
  if (code !== 0 && logs) {
    console.error("--- wrangler dev logs ---\n", logs);
  }
});
