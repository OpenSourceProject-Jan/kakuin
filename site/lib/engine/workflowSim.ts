/**
 * Dynamic Main Agent <-> Sub-Agent workflow simulator for Kakuin's interactive
 * Command Center (/office). Ported from tiers.json, gates.json & src/engine.rs.
 */
import {
  computeWaves,
  CORE_ROLES,
  TIER_CHECKS,
  TIER_PLANS,
  VETO_ROLES,
  type Tier,
} from "./kakuin";

export type StepPhase =
  | "intake"
  | "triage"
  | "spec"
  | "dispatch"
  | "work"
  | "gate"
  | "veto"
  | "rework"
  | "trace"
  | "seal"
  | "directive";

export interface ToolCallLog {
  name: string;
  detail: string;
  ms: number;
  rc: number;
}

export interface WorkflowStep {
  id: number;
  ts: string;
  phase: StepPhase;
  fromRole: string; // "user" | "main" | role id
  toRole: string;   // "main" | role id
  wave?: number;
  taskId?: string;
  tool?: ToolCallLog;
  summary: { en: string; vi: string };
  artifact?: string;
  acSealed?: string[];
  requiresUserAction?: "clarify" | "veto-rework";
}

export interface DirectiveRecord {
  id: string;
  ts: string;
  toRole: string;
  text: string;
  reply: { en: string; vi: string };
}

export interface RoleLiveState {
  status: "idle" | "assigned" | "working" | "pass" | "veto" | "rework";
  taskId: string | null;
  bubble: string | null;
  activeTool: ToolCallLog | null;
  tools: ToolCallLog[];
  artifacts: string[];
  lastSummary: { en: string; vi: string } | null;
}

export interface ActiveBeam {
  from: string;
  to: string;
  kind: "dispatch" | "return" | "veto" | "rework";
}

export interface GateCheckState {
  key: string;
  status: "pending" | "pass" | "fail";
  rc?: number;
}

export interface FoldedWorkflow {
  mainStatus: "idle" | "triage" | "dispatching" | "waiting_user" | "veto_locked" | "sealed";
  mainBubble: { en: string; vi: string };
  activeWave: number;
  activeBeams: ActiveBeam[];
  roomStates: Record<string, RoleLiveState>;
  vetoActive: boolean;
  vetoRole: string | null;
  vetoDetail: { en: string; vi: string } | null;
  waitingForVetoDecision: boolean;
  reworkCount: number;
  sealedAcs: Set<string>;
  evidenceMap: Record<string, string>;
  gateChecks: GateCheckState[];
  runSealed: boolean;
  specLines: { ac: string; text: { en: string; vi: string } }[];
}

function fmtTs(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function inferTargetFile(taskText: string): string {
  const t = taskText.toLowerCase();
  if (t.includes("webhook") || t.includes("hmac")) return "src/webhook_hmac.rs";
  if (t.includes("csv") || t.includes("export")) return "src/csv_export.rs";
  if (t.includes("readme") || t.includes("typo") || t.includes("docs")) return "README.md";
  if (t.includes("auth") || t.includes("jwt") || t.includes("token")) return "src/auth_guard.rs";
  if (t.includes("k8s") || t.includes("kubernetes") || t.includes("deploy")) return "deploy/rollout.yaml";
  return "src/feature_handler.rs";
}

export function buildSpecForTask(taskText: string, tier: Tier) {
  const t = taskText.toLowerCase();
  if (t.includes("webhook") || t.includes("hmac")) {
    return [
      { ac: "AC-1", text: { en: "Reject invalid HMAC signatures with HTTP 401 in ≤ 5 ms", vi: "Từ chối chữ ký HMAC sai với HTTP 401 trong ≤ 5 ms" } },
      { ac: "AC-2", text: { en: "Use constant-time comparison to avoid timing leaks", vi: "So sánh constant-time để tránh rò rỉ timing" } },
      { ac: "AC-3", text: { en: "Handle retried deliveries idempotently via event ID", vi: "Xử lý webhook gửi lặp idempotent theo event ID" } },
      { ac: "AC-4", text: { en: "Pass all tier checks (incl. SAST & SCA) with exit 0", vi: "Pass toàn bộ check tier (gồm SAST & SCA) exit 0" } },
    ];
  }
  if (t.includes("csv") || t.includes("export")) {
    return [
      { ac: "AC-1", text: { en: "Export only rows matching active table filters", vi: "Chỉ xuất các dòng khớp bộ lọc bảng hiện tại" } },
      { ac: "AC-2", text: { en: "Escape CSV formula prefixes & UTF-8 BOM safely", vi: "Escape ký tự công thức CSV & UTF-8 BOM an toàn" } },
      { ac: "AC-3", text: { en: "Stream ≥ 10k rows without exceeding memory cap", vi: "Stream ≥ 10k dòng không vượt ngưỡng bộ nhớ" } },
    ];
  }
  if (tier === "low") {
    return [
      { ac: "AC-1", text: { en: "Apply minimal targeted fix with zero unrelated diff", vi: "Áp dụng bản sửa tối giản, không đụng file ngoài phạm vi" } },
      { ac: "AC-2", text: { en: "Pass build & automated smoke tests with exit 0", vi: "Pass build & test smoke tự động với exit 0" } },
    ];
  }
  return [
    { ac: "AC-1", text: { en: "Satisfy core requirement scoped strictly to SPEC.md", vi: "Đáp ứng yêu cầu lõi bám sát phạm vi SPEC.md" } },
    { ac: "AC-2", text: { en: "Cover happy path and edge cases with independent tests", vi: "Bao phủ luồng chính & biên bằng test độc lập" } },
    { ac: "AC-3", text: { en: "All deterministic gate checks exit 0 with proof", vi: "Mọi cổng kiểm xác định trả exit 0 kèm bằng chứng" } },
  ];
}

export function buildDynamicWorkflow(
  taskText: string,
  tier: Tier,
  answers: Record<string, string>,
  injectVeto: boolean,
): {
  steps: WorkflowStep[];
  specLines: { ac: string; text: { en: string; vi: string } }[];
  targetFile: string;
} {
  const targetFile = inferTargetFile(taskText);
  const testFile = targetFile.startsWith("src/")
    ? targetFile.replace("src/", "tests/").replace(/\.(rs|ts|py)$/, "_test.$1")
    : "tests/smoke_test.rs";
  const specLines = buildSpecForTask(taskText, tier);
  const checks = TIER_CHECKS[tier];
  const waves = computeWaves(TIER_PLANS[tier]);

  const steps: WorkflowStep[] = [];
  let t = 0;
  let id = 1;
  const push = (s: Omit<WorkflowStep, "id" | "ts">) => {
    steps.push({ id: id++, ts: fmtTs(t), ...s });
    t += 5;
  };

  // 1. User -> Main Agent intake & JEV triage
  push({
    phase: "intake",
    fromRole: "user",
    toRole: "main",
    summary: {
      en: `Received requirement: "${taskText.slice(0, 56)}${taskText.length > 56 ? "…" : ""}"`,
      vi: `Tiếp nhận yêu cầu: "${taskText.slice(0, 56)}${taskText.length > 56 ? "…" : ""}"`,
    },
  });

  const answerCount = Object.keys(answers).length;
  push({
    phase: "triage",
    fromRole: "main",
    toRole: "main",
    tool: { name: "kakuin jev", detail: `--tier ${tier} (${answerCount} user answers)`, ms: 14, rc: 0 },
    summary: {
      en: `JEV classified risk tier=${tier}; preparing ${waves.length} DAG waves`,
      vi: `JEV phân loại tier=${tier}; chuẩn bị ${waves.length} sóng DAG`,
    },
    artifact: "jev.json",
  });

  // 2. Main Agent -> Requirements locks SPEC.md
  push({
    phase: "dispatch",
    fromRole: "main",
    toRole: "requirements",
    wave: 0,
    taskId: "SPEC",
    summary: {
      en: `Dispatch Requirements → lock SPEC.md (${specLines.length} ACs)`,
      vi: `Giao Requirements → chốt SPEC.md (${specLines.length} AC)`,
    },
  });
  push({
    phase: "spec",
    fromRole: "requirements",
    toRole: "main",
    wave: 0,
    taskId: "SPEC",
    tool: { name: "write_file", detail: `SPEC.md (AC-1..AC-${specLines.length})`, ms: 380, rc: 0 },
    summary: {
      en: `SPEC.md locked with ${specLines.length} measurable acceptance criteria`,
      vi: `Đã chốt SPEC.md với ${specLines.length} tiêu chí nghiệm thu đo được`,
    },
    artifact: "SPEC.md",
    acSealed: ["AC-1"],
  });

  // 3. Dispatch each DAG wave from Main Agent -> Sub-Agents
  let vetoInserted = false;
  waves.forEach((wave, wi) => {
    const waveNum = wi + 1;
    // Dispatch fan-out beams
    for (const task of wave) {
      push({
        phase: "dispatch",
        fromRole: "main",
        toRole: task.role,
        wave: waveNum,
        taskId: task.id,
        summary: {
          en: `Wave ${waveNum}: dispatch ${task.id} (${task.mode}) → @${task.role}`,
          vi: `Sóng ${waveNum}: giao ${task.id} (${task.mode}) → @${task.role}`,
        },
      });
    }

    // Sub-agents execute concrete work + tool calls
    for (const task of wave) {
      if (task.role === "architect") {
        push({
          phase: "work",
          fromRole: "architect",
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: { name: "write_file", detail: "plan.json · module boundaries", ms: 540, rc: 0 },
          summary: {
            en: `Defined contracts & minimal diff plan around ${targetFile}`,
            vi: `Thiết kế hợp đồng & ranh giới tối giản cho ${targetFile}`,
          },
          artifact: "plan.json",
        });
      } else if (task.role === "implementer") {
        push({
          phase: "work",
          fromRole: "implementer",
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: { name: "edit_file", detail: targetFile, ms: 820, rc: 0 },
          summary: {
            en: `Edited ${targetFile} scoped strictly to SPEC.md`,
            vi: `Đã sửa ${targetFile} đúng phạm vi SPEC.md`,
          },
          artifact: targetFile,
        });
      } else if (task.role === "test-engineer") {
        push({
          phase: "work",
          fromRole: "test-engineer",
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: { name: "write_file", detail: `${testFile} (AC-1..${specLines.length})`, ms: 610, rc: 0 },
          summary: {
            en: `Wrote independent SPEC-derived tests in ${testFile}`,
            vi: `Đã viết test độc lập từ SPEC tại ${testFile}`,
          },
          artifact: testFile,
          acSealed: specLines.length >= 2 ? ["AC-2"] : [],
        });
      } else if (task.role === "verifier") {
        push({
          phase: "gate",
          fromRole: "verifier",
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: { name: "kakuin gate", detail: `--tier ${tier} (${checks.join(",")})`, ms: 1240, rc: 0 },
          summary: {
            en: `Deterministic gate passed: ${checks.join(", ")} (exit 0)`,
            vi: `Gate xác định đạt: ${checks.join(", ")} (exit 0)`,
          },
          artifact: "last-gate.json",
          acSealed: specLines.length >= 3 ? ["AC-3"] : [],
        });
      } else if (
        injectVeto &&
        !vetoInserted &&
        tier !== "low" &&
        ((tier === "high" && task.role === "security" && task.mode === "verify") ||
          (tier === "standard" && task.role === "reviewer"))
      ) {
        vetoInserted = true;
        const finding =
          task.role === "security"
            ? {
                en: `VETO: timing-unsafe == comparison in ${targetFile}. Switch to constant-time eq.`,
                vi: `VETO: so sánh == không constant-time trong ${targetFile}. Đổi sang constant-time eq.`,
              }
            : {
                en: `VETO: missing edge-case guard in ${targetFile} violates AC-2.`,
                vi: `VETO: thiếu xử lý biên trong ${targetFile}, vi phạm AC-2.`,
              };
        push({
          phase: "veto",
          fromRole: task.role,
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: {
            name: task.role === "security" ? "semgrep" : "diff-review",
            detail: `${targetFile} · EXIT 2`,
            ms: 480,
            rc: 2,
          },
          summary: finding,
          artifact: `verdicts/${task.id}-veto.json`,
          requiresUserAction: "veto-rework",
        });

        // Bounded rework loop #1/2 triggered after user approval
        push({
          phase: "rework",
          fromRole: "main",
          toRole: "implementer",
          wave: waveNum,
          taskId: "RW1",
          summary: {
            en: `User approved Bounded Rework #1/2 → @implementer patches ${targetFile}`,
            vi: `Người dùng duyệt Rework #1/2 → @implementer vá ${targetFile}`,
          },
        });
        push({
          phase: "work",
          fromRole: "implementer",
          toRole: "main",
          wave: waveNum,
          taskId: "RW1",
          tool: { name: "edit_file", detail: `${targetFile} (patch finding)`, ms: 530, rc: 0 },
          summary: {
            en: `Patched ${targetFile} & added regression test assertion`,
            vi: `Đã vá ${targetFile} & bổ sung assertion hồi quy`,
          },
          artifact: targetFile,
        });
        push({
          phase: "gate",
          fromRole: "verifier",
          toRole: "main",
          wave: waveNum,
          taskId: "RG1",
          tool: { name: "kakuin gate", detail: `--tier ${tier} (re-verify)`, ms: 1120, rc: 0 },
          summary: {
            en: `Re-gate green: all ${checks.length} checks exit 0`,
            vi: `Re-gate xanh: đủ ${checks.length} lệnh kiểm exit 0`,
          },
          artifact: "last-gate.json",
        });
        push({
          phase: "work",
          fromRole: task.role,
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: {
            name: task.role === "security" ? "semgrep" : "diff-review",
            detail: `${targetFile} · cleared`,
            ms: 390,
            rc: 0,
          },
          summary: {
            en: `VETO cleared — ${task.role} signed pass verdict`,
            vi: `Đã gỡ VETO — ${task.role} ký duyệt pass`,
          },
          artifact: `verdicts/${task.id}.json`,
        });
      } else {
        push({
          phase: "work",
          fromRole: task.role,
          toRole: "main",
          wave: waveNum,
          taskId: task.id,
          tool: {
            name: VETO_ROLES.has(task.role) ? "audit_check" : "analyze",
            detail: `${task.mode} · ${targetFile}`,
            ms: 460,
            rc: 0,
          },
          summary: {
            en: `${task.role} completed ${task.mode} → verdict pass`,
            vi: `${task.role} hoàn tất ${task.mode} → verdict pass`,
          },
          artifact: `verdicts/${task.id}.json`,
        });
      }
    }
  });

  // 4. Final AC Evidence Trace & Seal
  push({
    phase: "trace",
    fromRole: "verifier",
    toRole: "main",
    tool: { name: "kakuin trace", detail: `AC-1..${specLines.length} → exit 0`, ms: 28, rc: 0 },
    summary: {
      en: `All ${specLines.length}/${specLines.length} ACs linked to passing test/log proof`,
      vi: `Đủ ${specLines.length}/${specLines.length} AC gắn với bằng chứng test/log đạt`,
    },
    artifact: "trace.json",
    acSealed: specLines.map((s) => s.ac),
  });

  push({
    phase: "seal",
    fromRole: "main",
    toRole: "main",
    tool: { name: "kakuin seal", detail: `REPORT.md · 角印`, ms: 12, rc: 0 },
    summary: {
      en: `Run sealed with 角印 — verified REPORT.md ready for user`,
      vi: `Đã đóng dấu 角印 — REPORT.md kèm bằng chứng sẵn sàng`,
    },
    artifact: "REPORT.md",
    acSealed: specLines.map((s) => s.ac),
  });

  return { steps, specLines, targetFile };
}

export function foldWorkflowState(
  steps: WorkflowStep[],
  stepIdx: number,
  tier: Tier,
  specLines: { ac: string; text: { en: string; vi: string } }[],
  directives: DirectiveRecord[],
): FoldedWorkflow {
  const roomStates: Record<string, RoleLiveState> = {};
  for (const r of CORE_ROLES) {
    roomStates[r.id] = {
      status: "idle",
      taskId: null,
      bubble: null,
      activeTool: null,
      tools: [],
      artifacts: [],
      lastSummary: null,
    };
  }

  const sealedAcs = new Set<string>();
  const evidenceMap: Record<string, string> = {};
  const gateChecks: GateCheckState[] = TIER_CHECKS[tier].map((key) => ({
    key,
    status: "pending",
  }));

  let mainStatus: FoldedWorkflow["mainStatus"] = "idle";
  let mainBubble = { en: "Ready for requirement", vi: "Sẵn sàng nhận yêu cầu" };
  let activeWave = 0;
  let vetoActive = false;
  let vetoRole: string | null = null;
  let vetoDetail: { en: string; vi: string } | null = null;
  let waitingForVetoDecision = false;
  let reworkCount = 0;
  let runSealed = false;
  const activeBeams: ActiveBeam[] = [];

  const clamped = Math.max(0, Math.min(stepIdx, steps.length - 1));
  const slice = steps.slice(0, clamped + 1);

  for (let i = 0; i < slice.length; i++) {
    const s = slice[i];
    const isLatest = i === slice.length - 1;
    if (s.wave) activeWave = s.wave;

    if (s.phase === "intake") {
      mainStatus = "triage";
      mainBubble = s.summary;
    } else if (s.phase === "triage") {
      mainStatus = "triage";
      mainBubble = s.summary;
    } else if (s.phase === "dispatch") {
      mainStatus = "dispatching";
      mainBubble = s.summary;
      const rs = roomStates[s.toRole];
      if (rs) {
        rs.status = "assigned";
        rs.taskId = s.taskId ?? rs.taskId;
        rs.lastSummary = s.summary;
      }
      if (isLatest) activeBeams.push({ from: "main", to: s.toRole, kind: "dispatch" });
    } else if (s.phase === "spec" || s.phase === "work") {
      const rs = roomStates[s.fromRole];
      if (rs) {
        rs.status = isLatest ? "working" : "pass";
        rs.lastSummary = s.summary;
        if (s.tool) {
          rs.activeTool = s.tool;
          rs.tools.push(s.tool);
        }
        if (s.artifact && !rs.artifacts.includes(s.artifact)) {
          rs.artifacts.push(s.artifact);
        }
      }
      if (s.fromRole === vetoRole && s.phase === "work") {
        vetoActive = false;
        vetoRole = null;
        vetoDetail = null;
      }
      mainBubble = s.summary;
      if (isLatest && s.fromRole !== "main") {
        activeBeams.push({ from: s.fromRole, to: "main", kind: "return" });
      }
    } else if (s.phase === "gate") {
      const rs = roomStates[s.fromRole];
      if (rs) {
        rs.status = "pass";
        if (s.tool) {
          rs.activeTool = s.tool;
          rs.tools.push(s.tool);
        }
        if (s.artifact && !rs.artifacts.includes(s.artifact)) rs.artifacts.push(s.artifact);
        rs.lastSummary = s.summary;
      }
      for (const gc of gateChecks) {
        gc.status = "pass";
        gc.rc = 0;
      }
      mainBubble = s.summary;
      if (isLatest) activeBeams.push({ from: s.fromRole, to: "main", kind: "return" });
    } else if (s.phase === "veto") {
      vetoActive = true;
      vetoRole = s.fromRole;
      vetoDetail = s.summary;
      waitingForVetoDecision = isLatest;
      mainStatus = "veto_locked";
      mainBubble = s.summary;
      const rs = roomStates[s.fromRole];
      if (rs) {
        rs.status = "veto";
        rs.lastSummary = s.summary;
        if (s.tool) {
          rs.activeTool = s.tool;
          rs.tools.push(s.tool);
        }
        if (s.artifact && !rs.artifacts.includes(s.artifact)) rs.artifacts.push(s.artifact);
      }
      if (isLatest) activeBeams.push({ from: s.fromRole, to: "main", kind: "veto" });
    } else if (s.phase === "rework") {
      reworkCount += 1;
      waitingForVetoDecision = false;
      mainStatus = "dispatching";
      mainBubble = s.summary;
      const rs = roomStates[s.toRole];
      if (rs) {
        rs.status = "rework";
        rs.taskId = s.taskId ?? "RW1";
        rs.lastSummary = s.summary;
      }
      if (isLatest) activeBeams.push({ from: "main", to: s.toRole, kind: "rework" });
    } else if (s.phase === "trace") {
      const rs = roomStates[s.fromRole];
      if (rs) {
        rs.status = "pass";
        if (s.tool) {
          rs.activeTool = s.tool;
          rs.tools.push(s.tool);
        }
        if (s.artifact && !rs.artifacts.includes(s.artifact)) rs.artifacts.push(s.artifact);
        rs.lastSummary = s.summary;
      }
      mainBubble = s.summary;
      if (isLatest) activeBeams.push({ from: s.fromRole, to: "main", kind: "return" });
    } else if (s.phase === "seal") {
      runSealed = true;
      vetoActive = false;
      mainStatus = "sealed";
      mainBubble = s.summary;
    }

    if (s.acSealed) {
      for (const ac of s.acSealed) {
        sealedAcs.add(ac);
        evidenceMap[ac] = `${s.fromRole}:${s.artifact || s.tool?.detail || "verified"}`;
      }
    }
  }

  // Apply user direct directives onto room bubbles
  for (const d of directives) {
    if (d.toRole === "main") {
      mainBubble = d.reply;
    } else if (roomStates[d.toRole]) {
      roomStates[d.toRole].lastSummary = d.reply;
    }
  }

  return {
    mainStatus,
    mainBubble,
    activeWave,
    activeBeams,
    roomStates,
    vetoActive,
    vetoRole,
    vetoDetail,
    waitingForVetoDecision,
    reworkCount,
    sealedAcs,
    evidenceMap,
    gateChecks,
    runSealed,
    specLines,
  };
}
