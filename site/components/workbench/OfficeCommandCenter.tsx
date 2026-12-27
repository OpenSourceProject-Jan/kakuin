"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AgentSprite from "@/components/ui/AgentSprite";
import BackendOfflineCard from "@/components/ui/BackendOfflineCard";
import {
  KakuinSelect,
  KakuinSwitch,
  type SelectOption,
} from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import { CORE_ROLES } from "@/lib/engine/kakuin";
import {
  kakuinApi,
  subscribeLiveEvents,
  type AgentActivityItem,
  type AgentWorkflow,
  type EvidenceType,
  type GitDiffResponse,
  type IdeSessionInfo,
  type LiveEvent,
  type RunDetail,
  type RunSummary,
  type RunnerJob,
  type Tier,
  type VerdictStatus,
  type WorktreeItem,
} from "@/lib/kakuinApi";
import { OFFICE_COPY } from "@/lib/content/subpages";

const STATUS_OPTIONS: SelectOption[] = [
  {
    value: "pass",
    label: "pass",
    dotColor: "#5a9f4a",
    badge: "ok",
    badgeTone: "ok",
  },
  {
    value: "fail",
    label: "fail",
    dotColor: "#d8412f",
    badge: "fail",
    badgeTone: "veto",
  },
  {
    value: "veto",
    label: "veto",
    dotColor: "#c026d3",
    badge: "VETO",
    badgeTone: "veto",
  },
  {
    value: "needs_info",
    label: "needs_info",
    dotColor: "#d99b00",
    badge: "hold",
    badgeTone: "warn",
  },
];
const EVIDENCE_OPTIONS: SelectOption[] = [
  { value: "test", label: "test", dotColor: "#5a9f4a" },
  { value: "log", label: "log", dotColor: "#1d70d9" },
  { value: "note", label: "note", dotColor: "#d8412f" },
];

type InspectorTab = "agent" | "feed" | "diff" | "workflows" | "spec";
type StageMode = "floor" | "kanban" | "worktrees";

const CORE_ROLE_IDS = new Set(CORE_ROLES.map((r) => r.id));

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export default function OfficeCommandCenter() {
  const { locale, textures } = useSite();
  const c = OFFICE_COPY[locale];
  const isVi = locale === "vi";

  const [online, setOnline] = useState<boolean | null>(null);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [sseOpen, setSseOpen] = useState(false);
  const [ideSessions, setIdeSessions] = useState<IdeSessionInfo[]>([]);

  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [activeRunId, setActiveRunId] = useState<string>("");
  const [detail, setDetail] = useState<RunDetail | null>(null);

  const [workflows, setWorkflows] = useState<AgentWorkflow[]>([]);
  const [liveAgents, setLiveAgents] = useState<
    Record<string, AgentActivityItem>
  >({});
  const [activities, setActivities] = useState<AgentActivityItem[]>([]);
  const [feedRoleFilter, setFeedRoleFilter] = useState<string>("all");
  const [gitDiff, setGitDiff] = useState<GitDiffResponse | null>(null);
  const [cpLabel, setCpLabel] = useState("");
  const [diffBusy, setDiffBusy] = useState(false);

  const [stageMode, setStageMode] = useState<StageMode>("floor");
  const [worktrees, setWorktrees] = useState<WorktreeItem[]>([]);
  const [wtIsGit, setWtIsGit] = useState(false);
  const [wtMode, setWtMode] = useState<"local" | "desktop-required">("local");
  const [wtIdInput, setWtIdInput] = useState("");
  const [wtBaseInput, setWtBaseInput] = useState("HEAD");
  const [wtMergeMsg, setWtMergeMsg] = useState<Record<string, string>>({});
  const [wtBusy, setWtBusy] = useState(false);

  const [availableClis, setAvailableClis] = useState<string[]>(["mock"]);
  const [runnerJobs, setRunnerJobs] = useState<RunnerJob[]>([]);
  const [runCli, setRunCli] = useState("mock");
  const [runRole, setRunRole] = useState("implementer");
  const [runWtId, setRunWtId] = useState("");
  const [runPrompt, setRunPrompt] = useState("");
  const [runAutoGate, setRunAutoGate] = useState(true);
  const [runGateTier, setRunGateTier] = useState<Tier>("standard");
  const [runBusy, setRunBusy] = useState(false);

  const [newTask, setNewTask] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedRole, setSelectedRole] = useState<string>("main");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("agent");

  const [directiveText, setDirectiveText] = useState("");
  const [specDraft, setSpecDraft] = useState("");
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState<LiveEvent[]>([]);

  // Verdict quick form
  const [vStatus, setVStatus] = useState<VerdictStatus>("pass");
  const [vSummary, setVSummary] = useState("");
  const [vAc, setVAc] = useState("AC-1");
  const [vEvType, setVEvType] = useState<EvidenceType>("test");
  const [vEvRef, setVEvRef] = useState("");

  // New Workflow composer
  const [showNewWf, setShowNewWf] = useState(false);
  const [wfName, setWfName] = useState("");
  const [wfTier, setWfTier] = useState<Tier>("standard");
  const [wfDesc, setWfDesc] = useState("");
  const [wfStepsText, setWfStepsText] = useState(
    "requirements: Draft SPEC & AC\ntest-engineer: Write failing tests\nimplementer: Implement minimal fix\nverifier: Run gate & verify"
  );
  const [wfRulesText, setWfRulesText] = useState(
    "Report each step via kakuin_report_activity\nRun kakuin_gate before finishing"
  );
  const [wfAllowedText, setWfAllowedText] = useState("");
  const [wfForbiddenText, setWfForbiddenText] = useState("");
  const [wfSaving, setWfSaving] = useState(false);

  const loadGitDiff = useCallback(async (runId?: string) => {
    const res = await kakuinApi.gitDiff(runId || undefined);
    if (res.ok && res.data) setGitDiff(res.data);
  }, []);

  const loadWorktreesAndRunner = useCallback(async () => {
    const [wtRes, rRes] = await Promise.all([
      kakuinApi.listWorktrees(),
      kakuinApi.listRunnerJobs(),
    ]);
    if (wtRes.ok && wtRes.data) {
      setWorktrees(wtRes.data.worktrees || []);
      setWtIsGit(Boolean(wtRes.data.is_git));
      setWtMode(
        wtRes.data.mode === "desktop-required" ? "desktop-required" : "local"
      );
    }
    if (rRes.ok && rRes.data) {
      setAvailableClis(rRes.data.available_clis || ["mock"]);
      setRunnerJobs(rRes.data.jobs || []);
    }
  }, []);

  const loadWorkflowsAndActivity = useCallback(async () => {
    const [wfRes, actRes] = await Promise.all([
      kakuinApi.getWorkflows(),
      kakuinApi.getActivity(60),
    ]);
    if (wfRes.ok && wfRes.data) setWorkflows(wfRes.data.workflows);
    if (actRes.ok && actRes.data) {
      setLiveAgents(actRes.data.live_agents || {});
      setActivities(actRes.data.activities || []);
    }
  }, []);

  const loadRunsAndDetail = useCallback(
    async (preferredRunId?: string) => {
      const [runsRes, ideRes, wfRes, actRes] = await Promise.all([
        kakuinApi.listRuns(),
        kakuinApi.ideSessions(),
        kakuinApi.getWorkflows(),
        kakuinApi.getActivity(60),
      ]);
      if (!runsRes.ok || !runsRes.data) {
        setOnline(false);
        setOfflineErr(runsRes.error ?? null);
        return;
      }
      setOnline(true);
      setOfflineErr(null);
      setRuns(runsRes.data.runs);
      if (ideRes.ok && ideRes.data) setIdeSessions(ideRes.data.sessions);
      if (wfRes.ok && wfRes.data) setWorkflows(wfRes.data.workflows);
      if (actRes.ok && actRes.data) {
        setLiveAgents(actRes.data.live_agents || {});
        setActivities(actRes.data.activities || []);
      }

      const chosen =
        preferredRunId && runsRes.data.runs.some((r) => r.id === preferredRunId)
          ? preferredRunId
          : (runsRes.data.runs[0]?.id ?? "");
      setActiveRunId(chosen);
      if (chosen) {
        const detRes = await kakuinApi.getRun(chosen);
        if (detRes.ok && detRes.data) {
          setDetail(detRes.data);
          setSpecDraft(detRes.data.run.spec_md);
          if (detRes.data.acs[0]) setVAc(detRes.data.acs[0]);
        }
      } else {
        setDetail(null);
      }
      loadGitDiff(chosen || undefined);
      loadWorktreesAndRunner();
    },
    [loadGitDiff, loadWorktreesAndRunner]
  );

  const refreshDetail = useCallback(async (id: string) => {
    if (!id) return;
    const res = await kakuinApi.getRun(id);
    if (res.ok && res.data) {
      setDetail(res.data);
      setSpecDraft(res.data.run.spec_md);
    }
  }, []);

  useEffect(() => {
    const params =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search)
        : null;
    const fromUrl = params?.get("run") ?? undefined;
    loadRunsAndDetail(fromUrl);
  }, [loadRunsAndDetail]);

  // Real-time SSE sync
  useEffect(() => {
    if (online !== true) return;
    return subscribeLiveEvents(
      (ev) => {
        setLiveEvents((prev) => [ev, ...prev].slice(0, 40));
        if (ev.type === "ide_connected") {
          kakuinApi.ideSessions().then((r) => {
            if (r.ok && r.data) setIdeSessions(r.data.sessions);
          });
        } else if (
          ev.type === "agent_activity" ||
          ev.type === "workflow_updated" ||
          ev.type === "workflow_applied" ||
          ev.type === "checkpoint_created" ||
          ev.type === "checkpoint_restored" ||
          ev.type === "worktree_created" ||
          ev.type === "worktree_merged" ||
          ev.type === "worktree_removed" ||
          ev.type === "runner_started" ||
          ev.type === "runner_finished" ||
          ev.type === "runner_cancelled" ||
          ev.type === "tool"
        ) {
          loadWorkflowsAndActivity();
          loadGitDiff(activeRunId || undefined);
          loadWorktreesAndRunner();
          if (activeRunId) refreshDetail(activeRunId);
        } else if (
          ev.type === "run_start" ||
          ev.type === "task_start" ||
          ev.type === "task_end" ||
          ev.type === "rework" ||
          ev.type === "gate" ||
          ev.type === "trace" ||
          ev.type === "user_message" ||
          ev.type === "inbox_ack"
        ) {
          if (activeRunId) refreshDetail(activeRunId);
          kakuinApi.listRuns().then((r) => {
            if (r.ok && r.data) setRuns(r.data.runs);
          });
        }
      },
      (st) => setSseOpen(st === "open")
    );
  }, [
    online,
    activeRunId,
    refreshDetail,
    loadWorkflowsAndActivity,
    loadGitDiff,
    loadWorktreesAndRunner,
  ]);

  const handleCreateRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTask.trim();
    if (!cleaned) return;
    setCreating(true);
    setActionMsg(null);
    const res = await kakuinApi.createRun({ task: cleaned });
    setCreating(false);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Create run failed");
      return;
    }
    setNewTask("");
    await loadRunsAndDetail(res.data.run);
  };

  const handleStartTask = async (taskId: string) => {
    if (!activeRunId) return;
    const res = await kakuinApi.updateTask(
      activeRunId,
      taskId,
      "working",
      "Started from /office"
    );
    setActionMsg(res.ok ? `${taskId} → working` : (res.error ?? "Error"));
    refreshDetail(activeRunId);
  };

  const handleSubmitVerdict = async (
    e: React.FormEvent,
    taskId: string,
    role: string
  ) => {
    e.preventDefault();
    if (!activeRunId) return;
    const res = await kakuinApi.submitVerdict(activeRunId, {
      task_id: taskId,
      role,
      status: vStatus,
      summary: vSummary || `${role} → ${vStatus}`,
      evidence: vEvRef.trim()
        ? [{ ac: vAc, type: vEvType, ref: vEvRef.trim() }]
        : [],
    });
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Verdict rejected");
      return;
    }
    setVSummary("");
    setVEvRef("");
    setActionMsg(`${taskId} verdict=${vStatus} (run=${res.data.run_status})`);
    loadRunsAndDetail(activeRunId);
  };

  const handleTriggerRework = async () => {
    if (!activeRunId) return;
    const res = await kakuinApi.triggerRework(
      activeRunId,
      "Rework approved from /office"
    );
    setActionMsg(
      res.ok
        ? `Rework round ${res.data?.round} started`
        : (res.error ?? "Rework error")
    );
    loadRunsAndDetail(activeRunId);
  };

  const handleRunGate = async () => {
    if (!activeRunId || !detail) return;
    setActionMsg(isVi ? "Đang chạy gate..." : "Running gate...");
    const res = await kakuinApi.runGate({
      tier: detail.run.tier,
      run_id: activeRunId,
    });
    setActionMsg(
      res.ok && res.data
        ? `Gate exit ${res.data.exit_code} (#${res.data.gate_run_id})`
        : (res.error ?? "Gate error")
    );
    refreshDetail(activeRunId);
  };

  const handleSaveSpec = async () => {
    if (!activeRunId) return;
    const res = await kakuinApi.updateSpec(activeRunId, specDraft);
    setActionMsg(
      res.ok ? "SPEC.md saved & traced" : (res.error ?? "SPEC error")
    );
    refreshDetail(activeRunId);
  };

  const handleSendDirective = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = directiveText.trim();
    if (!txt) return;
    setDirectiveText("");
    const res = await kakuinApi.sendMessage(
      selectedRole,
      txt,
      activeRunId || undefined
    );
    setActionMsg(
      res.ok
        ? `Directive sent to @${selectedRole} (${res.data?.id ?? "ok"})`
        : (res.error ?? "Send failed")
    );
    if (activeRunId) refreshDetail(activeRunId);
  };

  const handleToggleWorkflow = async (wf: AgentWorkflow, active: boolean) => {
    const res = await kakuinApi.toggleWorkflow(wf.id, active);
    if (!res.ok) {
      setActionMsg(res.error ?? "Workflow toggle failed");
      return;
    }
    setActionMsg(
      isVi
        ? `Workflow '${wf.name}' → ${active ? "BẬT" : "TẮT"}`
        : `Workflow '${wf.name}' → ${active ? "ACTIVE" : "OFF"}`
    );
    loadWorkflowsAndActivity();
  };

  const handleApplyWorkflow = async (wf: AgentWorkflow) => {
    const res = await kakuinApi.applyWorkflow(wf.id);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Apply workflow failed");
      return;
    }
    setActionMsg(
      isVi
        ? `Đã áp dụng '${wf.name}' → gửi chỉ thị vào Inbox/MCP (${res.data.inbox_message.id})`
        : `Applied '${wf.name}' → dispatched directive to Inbox/MCP (${res.data.inbox_message.id})`
    );
    loadWorkflowsAndActivity();
    if (activeRunId) refreshDetail(activeRunId);
  };

  const handleDeleteWorkflow = async (wf: AgentWorkflow) => {
    const res = await kakuinApi.deleteWorkflow(wf.id);
    if (!res.ok) {
      setActionMsg(res.error ?? "Delete workflow failed");
      return;
    }
    setActionMsg(
      isVi ? `Đã xóa workflow '${wf.id}'` : `Deleted workflow '${wf.id}'`
    );
    loadWorkflowsAndActivity();
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = slugifyId(wfName);
    if (!id) {
      setActionMsg(
        isVi ? "Tên workflow không hợp lệ" : "Invalid workflow name"
      );
      return;
    }
    const steps = wfStepsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, i) => {
        const idx = line.indexOf(":");
        if (idx > 0) {
          return {
            id: `s${i + 1}`,
            role: line.slice(0, idx).trim() || "implementer",
            title: line.slice(idx + 1).trim() || `Step ${i + 1}`,
            required: true,
          };
        }
        return {
          id: `s${i + 1}`,
          role: "implementer",
          title: line,
          required: true,
        };
      });
    const rules = wfRulesText
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);
    const parseCsv = (raw: string) =>
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    setWfSaving(true);
    const res = await kakuinApi.saveWorkflow({
      id,
      name: wfName.trim(),
      description: wfDesc.trim(),
      tier: wfTier,
      active: true,
      apply_to: ["all"],
      allowed_paths: parseCsv(wfAllowedText),
      forbidden_paths: parseCsv(wfForbiddenText),
      rules,
      steps,
    });
    setWfSaving(false);
    if (!res.ok) {
      setActionMsg(res.error ?? "Save workflow failed");
      return;
    }
    setWfName("");
    setWfDesc("");
    setWfAllowedText("");
    setWfForbiddenText("");
    setShowNewWf(false);
    setActionMsg(
      isVi
        ? `Đã lưu workflow '${id}' (ACTIVE)`
        : `Saved workflow '${id}' (ACTIVE)`
    );
    loadWorkflowsAndActivity();
    loadGitDiff(activeRunId || undefined);
  };

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setDiffBusy(true);
    const res = await kakuinApi.createCheckpoint({
      label: cpLabel.trim() || `manual-${Date.now()}`,
      role: selectedRole,
      run: activeRunId || undefined,
    });
    setDiffBusy(false);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Checkpoint failed");
      return;
    }
    setCpLabel("");
    setActionMsg(
      isVi
        ? `Đã tạo checkpoint ${res.data.checkpoint.id} (${res.data.checkpoint.sha})`
        : `Created checkpoint ${res.data.checkpoint.id} (${res.data.checkpoint.sha})`
    );
    loadGitDiff(activeRunId || undefined);
  };

  const handleRollback = async (cpId: string) => {
    setDiffBusy(true);
    const res = await kakuinApi.rollbackCheckpoint(cpId);
    setDiffBusy(false);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Rollback failed");
      return;
    }
    setActionMsg(
      isVi
        ? `Đã rollback về ${res.data.checkpoint_id}${res.data.safety_backup ? ` (đã lưu backup ${res.data.safety_backup.id})` : ""}`
        : `Rolled back to ${res.data.checkpoint_id}${res.data.safety_backup ? ` (backup: ${res.data.safety_backup.id})` : ""}`
    );
    loadGitDiff(activeRunId || undefined);
  };

  const handleCreateWorktree = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = slugifyId(wtIdInput);
    if (!cleaned) {
      setActionMsg(isVi ? "ID worktree không hợp lệ" : "Invalid worktree ID");
      return;
    }
    setWtBusy(true);
    const res = await kakuinApi.createWorktree({
      id: cleaned,
      base: wtBaseInput.trim() || "HEAD",
    });
    setWtBusy(false);
    if (!res.ok) {
      setActionMsg(res.error ?? "Create worktree failed");
      return;
    }
    setWtIdInput("");
    setActionMsg(
      isVi
        ? `Đã tạo worktree '${cleaned}' (nhánh kakuin/${cleaned})`
        : `Created worktree '${cleaned}'`
    );
    loadWorktreesAndRunner();
  };

  const handleGateWorktree = async (id: string) => {
    setWtBusy(true);
    const res = await kakuinApi.gateWorktree(id, { tier: runGateTier });
    setWtBusy(false);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Worktree gate failed");
      return;
    }
    setActionMsg(`Worktree '${id}' gate exit=${res.data.exit_code}`);
    loadWorktreesAndRunner();
  };

  const handleMergeWorktree = async (id: string) => {
    setWtBusy(true);
    const res = await kakuinApi.mergeWorktree(id, {
      tier: runGateTier,
      commit_message: wtMergeMsg[id]?.trim() || undefined,
    });
    setWtBusy(false);
    if (!res.ok) {
      setActionMsg(res.error ?? "Gated merge blocked");
      return;
    }
    setActionMsg(
      isVi ? `Đã merge '${id}' (gate passed)` : `Merged '${id}' (gate passed)`
    );
    loadWorktreesAndRunner();
    loadGitDiff(activeRunId || undefined);
  };

  const handleRemoveWorktree = async (id: string) => {
    setWtBusy(true);
    const res = await kakuinApi.removeWorktree(id, true);
    setWtBusy(false);
    if (!res.ok) {
      setActionMsg(res.error ?? "Remove worktree failed");
      return;
    }
    setActionMsg(isVi ? `Đã gỡ worktree '${id}'` : `Removed worktree '${id}'`);
    loadWorktreesAndRunner();
  };

  const handleDispatchRunner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runPrompt.trim()) return;
    setRunBusy(true);
    const res = await kakuinApi.dispatchRunner({
      cli: runCli,
      role: runRole,
      prompt: runPrompt.trim(),
      worktree_id: runWtId || undefined,
      auto_gate: runAutoGate,
      gate_tier: runGateTier,
    });
    setRunBusy(false);
    if (!res.ok || !res.data) {
      setActionMsg(res.error ?? "Dispatch failed");
      return;
    }
    setRunPrompt("");
    setActionMsg(`Dispatched ${res.data.job.cli} → ${res.data.job.id}`);
    loadWorktreesAndRunner();
  };

  const handleCancelJob = async (jobId: string) => {
    const res = await kakuinApi.cancelRunnerJob(jobId);
    setActionMsg(
      res.ok ? `Cancelled ${jobId}` : (res.error ?? "Cancel failed")
    );
    loadWorktreesAndRunner();
  };

  const roomStates = useMemo(() => {
    const map: Record<
      string,
      {
        status: string;
        taskId?: string;
        summary?: string;
        agent?: string;
        file?: string | null;
        count: number;
      }
    > = {};
    for (const r of CORE_ROLES) {
      map[r.id] = { status: "idle", count: 0 };
    }
    if (detail) {
      for (const t of detail.tasks) {
        const prev = map[t.role];
        if (!prev) continue;
        prev.count += 1;
        const st = t.status ?? "pending";
        if (st === "veto" || prev.status !== "veto") {
          prev.status = st === "pending" ? "idle" : st;
          prev.taskId = t.id;
          prev.summary = t.summary;
        }
      }
    }
    // Overlay live MCP agent/sub-agent reports directly on rooms
    for (const [roleId, act] of Object.entries(liveAgents)) {
      const target = map[roleId];
      if (!target) continue;
      if (target.status !== "veto" || act.status === "veto") {
        target.status = act.status === "blocked" ? "fail" : act.status;
      }
      target.agent = act.agent;
      target.file = act.file ?? null;
      const msg = act.detail
        ? `[${act.agent}] ${act.action} — ${act.detail}`
        : `[${act.agent}] ${act.action}`;
      target.summary = msg;
    }
    return map;
  }, [detail, liveAgents]);

  const extraLiveAgents = useMemo(
    () =>
      Object.entries(liveAgents).filter(([role]) => !CORE_ROLE_IDS.has(role)),
    [liveAgents]
  );

  const activeWorkflows = useMemo(
    () => workflows.filter((w) => w.active),
    [workflows]
  );

  const filteredActivities = useMemo(() => {
    if (feedRoleFilter === "all") return activities;
    return activities.filter((a) => a.role === feedRoleFilter);
  }, [activities, feedRoleFilter]);

  const feedRoles = useMemo(() => {
    const s = new Set<string>();
    activities.forEach((a) => s.add(a.role));
    return Array.from(s);
  }, [activities]);

  const sealedAcs = useMemo(() => {
    const s = new Set<string>();
    const missing = new Set(detail?.trace?.missing ?? []);
    const vetoed = new Set(detail?.trace?.vetoed ?? []);
    if (detail && detail.trace?.ok) {
      detail.acs.forEach((a) => s.add(a));
    } else if (detail) {
      detail.acs.forEach((a) => {
        if (!missing.has(a) && !vetoed.has(a) && detail.verdicts.length > 0)
          s.add(a);
      });
    }
    return s;
  }, [detail]);

  const vetoActive = detail?.run.status === "vetoed";
  const selectedRoleDef = CORE_ROLES.find((r) => r.id === selectedRole);
  const selectedLive = liveAgents[selectedRole];
  const roleTasks = useMemo(
    () => (detail?.tasks ?? []).filter((t) => t.role === selectedRole),
    [detail, selectedRole]
  );

  if (online === false) {
    return (
      <section className="workbench-section">
        <div className="wrap">
          <BackendOfflineCard
            locale={locale}
            error={offlineErr}
            onRetry={() => loadRunsAndDetail()}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="workbench-section">
      <div className="wrap">
        {/* Top Real Dispatch & Run Selector Bar */}
        <div
          className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
          style={{
            marginBottom: 14,
            ...(textures.tornLight
              ? { backgroundImage: `url("${textures.tornLight}")` }
              : {}),
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <span className="eyebrow" style={{ margin: 0 }}>
                {c.dispatchLabel}
              </span>
              {runs.length > 0 && (
                <select
                  className="wb-input"
                  style={{
                    width: "auto",
                    minWidth: 220,
                    padding: "5px 9px",
                    fontSize: 11.5,
                  }}
                  value={activeRunId}
                  onChange={(e) => loadRunsAndDetail(e.target.value)}
                >
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} · {r.tier} · {r.status}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span
                className="k-status-pill"
                style={{
                  background: "rgba(14,159,142,0.16)",
                  color: "#09665b",
                }}
              >
                <span
                  className="k-dot"
                  style={{ backgroundColor: sseOpen ? "#0e9f8e" : "#d99b00" }}
                />
                LIVE DB{sseOpen ? " · SSE" : ""}
                {ideSessions.length > 0
                  ? ` · IDE: ${ideSessions.map((s) => s.name).join(", ")}`
                  : ""}
              </span>
              <button
                type="button"
                className="preset-chip"
                onClick={() => setInspectorTab("workflows")}
              >
                {activeWorkflows.length}{" "}
                {isVi ? "Workflow active" : "Active Workflows"}
              </button>
              {detail && (
                <button
                  type="button"
                  className="btn sm btn-dark"
                  onClick={handleRunGate}
                >
                  Run Gate
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleCreateRun} className="dispatch-form">
            <input
              id="office-task-input"
              className="dispatch-input"
              value={newTask}
              placeholder={
                isVi
                  ? "Tạo Run thật mới (vd: Thêm xác thực HMAC <= 20ms)..."
                  : "Create a real new Run (e.g. Add HMAC auth <= 20ms)..."
              }
              onChange={(e) => setNewTask(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-dark"
              disabled={creating || !newTask.trim()}
            >
              {creating ? "..." : isVi ? "Tạo Run" : "Create Run"}
            </button>
          </form>

          {actionMsg && (
            <div
              style={{
                marginTop: 8,
                fontFamily: "var(--mono)",
                fontSize: 11.5,
                color: "#09665b",
              }}
            >
              {actionMsg}
            </div>
          )}
        </div>

        {/* Active Sub-Agents & MCP Live Bar */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "9px 13px",
            marginBottom: 16,
            borderRadius: 10,
            background: "rgba(21,23,28,0.94)",
            color: "#e6edf6",
            border: "1px solid rgba(255,255,255,0.08)",
            fontFamily: "var(--mono)",
            fontSize: 11,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ color: "#93a3b8" }}>MCP LIVE:</span>
            {activeWorkflows.length === 0 ? (
              <span style={{ color: "#fbbf24" }}>
                {isVi ? "Chưa bật workflow" : "No active workflows"}
              </span>
            ) : (
              activeWorkflows.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setInspectorTab("workflows")}
                  style={{
                    border: "1px solid rgba(14,159,142,0.5)",
                    background: "rgba(14,159,142,0.16)",
                    color: "#6ef5e3",
                    borderRadius: 99,
                    padding: "2px 9px",
                    fontSize: 10.5,
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  ● {wf.name} ({wf.tier})
                </button>
              ))
            )}
            {extraLiveAgents.map(([role, act]) => (
              <span
                key={role}
                style={{
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "rgba(255,255,255,0.07)",
                  color: "#fff",
                  borderRadius: 99,
                  padding: "2px 9px",
                  fontSize: 10.5,
                }}
              >
                @{role}: {act.agent} · {act.status}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span style={{ color: "#93a3b8" }}>
              {activities.length} {isVi ? "hoạt động" : "events"}
            </span>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setInspectorTab("feed")}
            >
              {isVi ? "Xem Live Feed" : "Live Feed"}
            </button>
          </div>
        </div>

        {/* VETO / Sealed Real DB Banners */}
        {vetoActive && detail && (
          <div className="veto-checkpoint">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  fontWeight: 600,
                  marginBottom: 4,
                }}
              >
                ⚠ VETO ACTIVE · {detail.trace?.vetoed?.join(", ")}
              </div>
              <div style={{ fontSize: 13.5 }}>
                {isVi
                  ? `Rework hiện tại: ${detail.run.rework_count}/${detail.run.max_rework}. Nhấn duyệt để mở vòng sửa mới.`
                  : `Rework round: ${detail.run.rework_count}/${detail.run.max_rework}. Trigger rework to unblock.`}
              </div>
            </div>
            <button
              type="button"
              className="btn sm btn-seal"
              disabled={detail.run.rework_count >= detail.run.max_rework}
              onClick={handleTriggerRework}
            >
              {c.vetoReworkBtn}
            </button>
          </div>
        )}

        {detail?.run.status === "sealed" && (
          <div
            className="sealed-banner"
            style={{ color: "#215a18", background: "#f1fbf0" }}
          >
            ✓ SEALED · {detail.run.id} · {detail.run.tier.toUpperCase()}
          </div>
        )}

        {/* Always render 8-room floor plan / Kanban / Worktrees+Runner + 5-tab live inspector */}
        <div className="office-cmd-grid">
          {/* Left: 3-Mode Stage */}
          <div>
            <div
              style={{
                display: "flex",
                gap: 6,
                marginBottom: 10,
                flexWrap: "wrap",
              }}
            >
              {(
                [
                  [
                    "floor",
                    isVi ? "Office Floor (8 phòng)" : "Office Floor (8 Rooms)",
                  ],
                  ["kanban", isVi ? "Kanban Board" : "Kanban Board"],
                  [
                    "worktrees",
                    isVi
                      ? `Worktrees (${worktrees.filter((w) => w.managed).length}) & Runner (${runnerJobs.filter((j) => j.status === "running").length})`
                      : `Worktrees (${worktrees.filter((w) => w.managed).length}) & Runner (${runnerJobs.filter((j) => j.status === "running").length})`,
                  ],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`preset-chip${stageMode === mode ? " active" : ""}`}
                  onClick={() => {
                    setStageMode(mode);
                    if (mode === "worktrees") loadWorktreesAndRunner();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {stageMode === "kanban" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: 10,
                  padding: 12,
                  borderRadius: 14,
                  background: "var(--paper, #fffdf8)",
                  border: "1px solid var(--line)",
                  minHeight: 380,
                }}
              >
                {(
                  [
                    [
                      "pending",
                      isVi ? "Pending" : "Pending",
                      (st: string) => st === "pending" || st === "idle",
                    ],
                    [
                      "working",
                      isVi ? "Working" : "Working",
                      (st: string) => st === "working",
                    ],
                    [
                      "veto",
                      isVi ? "VETO / Rework" : "VETO / Rework",
                      (st: string) =>
                        st === "veto" || st === "fail" || st === "rework",
                    ],
                    [
                      "pass",
                      isVi ? "Pass / Sealed" : "Pass / Sealed",
                      (st: string) => st === "pass",
                    ],
                  ] as const
                ).map(([colKey, colTitle, matchFn]) => {
                  const items = (detail?.tasks ?? []).filter((t) =>
                    matchFn(t.status ?? "pending")
                  );
                  return (
                    <div
                      key={colKey}
                      style={{
                        background: "rgba(24,24,27,0.03)",
                        borderRadius: 10,
                        padding: 8,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        border: "1px solid var(--line)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontFamily: "var(--mono)",
                          fontSize: 10.5,
                          fontWeight: 700,
                          color:
                            colKey === "veto"
                              ? "var(--seal)"
                              : "var(--ink-soft)",
                        }}
                      >
                        <span>{colTitle}</span>
                        <span>{items.length}</span>
                      </div>
                      {items.length === 0 ? (
                        <div
                          style={{
                            fontSize: 10.5,
                            color: "var(--ink-mute)",
                            fontFamily: "var(--mono)",
                          }}
                        >
                          —
                        </div>
                      ) : (
                        items.map((t) => (
                          <div
                            key={t.id}
                            style={{
                              background: "#fff",
                              border: `1px solid ${selectedRole === t.role ? "var(--seal)" : "var(--line)"}`,
                              borderRadius: 8,
                              padding: 8,
                              display: "grid",
                              gap: 5,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 4,
                              }}
                            >
                              <span
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                }}
                              >
                                {t.id} · W{t.wave}
                              </span>
                              <span
                                className="preset-chip"
                                style={{ fontSize: 9.5, padding: "1px 5px" }}
                              >
                                {t.mode}
                              </span>
                            </div>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <AgentSprite
                                roleId={t.role}
                                alt={t.role}
                                size="sm"
                                speed="calm"
                              />
                              <span
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 10.5,
                                }}
                              >
                                @{t.role}
                              </span>
                            </div>
                            {t.summary && (
                              <div
                                style={{
                                  fontSize: 10.5,
                                  color: "var(--ink-soft)",
                                  lineHeight: 1.35,
                                }}
                              >
                                {t.summary}
                              </div>
                            )}
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="preset-chip"
                                style={{ fontSize: 10, padding: "2px 6px" }}
                                onClick={() => {
                                  setSelectedRole(t.role);
                                  setInspectorTab("agent");
                                }}
                              >
                                Inspect
                              </button>
                              {colKey === "pending" && (
                                <button
                                  type="button"
                                  className="preset-chip"
                                  style={{ fontSize: 10, padding: "2px 6px" }}
                                  onClick={() => handleStartTask(t.id)}
                                >
                                  Start
                                </button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {stageMode === "worktrees" && (
              <div style={{ display: "grid", gap: 14 }}>
                {/* Isolated Git Worktrees */}
                <div
                  className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                  style={
                    textures.tornLight
                      ? { backgroundImage: `url("${textures.tornLight}")` }
                      : undefined
                  }
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 10,
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <span className="wb-label" style={{ margin: 0 }}>
                      {isVi
                        ? "Git Worktrees cô lập (.team/worktrees/)"
                        : "Isolated Git Worktrees (.team/worktrees/)"}
                    </span>
                    <button
                      type="button"
                      className="preset-chip"
                      onClick={loadWorktreesAndRunner}
                    >
                      Refresh
                    </button>
                  </div>

                  {wtMode === "desktop-required" ? (
                    <div
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "var(--ink-mute)",
                      }}
                    >
                      {isVi
                        ? "Chế độ Web: cần mở Kakuin Desktop hoặc chạy `kakuin worktree` cục bộ."
                        : "Web mode: open Kakuin Desktop or run `kakuin worktree` locally."}
                    </div>
                  ) : !wtIsGit ? (
                    <div
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "var(--ink-mute)",
                      }}
                    >
                      {isVi
                        ? "Workspace hiện tại chưa khởi tạo Git repo."
                        : "Workspace is not a Git repository."}
                    </div>
                  ) : (
                    <>
                      <form
                        onSubmit={handleCreateWorktree}
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                          marginBottom: 12,
                        }}
                      >
                        <input
                          className="wb-input"
                          style={{ flex: 1, minWidth: 150, fontSize: 11.5 }}
                          placeholder="worktree id (e.g. feat-auth)"
                          value={wtIdInput}
                          onChange={(e) => setWtIdInput(e.target.value)}
                        />
                        <input
                          className="wb-input"
                          style={{ width: 110, fontSize: 11.5 }}
                          placeholder="base (HEAD)"
                          value={wtBaseInput}
                          onChange={(e) => setWtBaseInput(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="btn sm btn-dark"
                          disabled={wtBusy}
                        >
                          {isVi ? "+ Tạo Worktree" : "+ Create Worktree"}
                        </button>
                      </form>

                      <div style={{ display: "grid", gap: 8 }}>
                        {worktrees.filter((w) => w.managed).length === 0 ? (
                          <div
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 11,
                              color: "var(--ink-mute)",
                            }}
                          >
                            {isVi
                              ? "Chưa có worktree cô lập nào."
                              : "No managed worktrees yet."}
                          </div>
                        ) : (
                          worktrees
                            .filter((w) => w.managed)
                            .map((wt) => (
                              <div
                                key={wt.id}
                                style={{
                                  padding: 10,
                                  borderRadius: 9,
                                  background: "#fff",
                                  border: "1px solid var(--line)",
                                  display: "grid",
                                  gap: 8,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    flexWrap: "wrap",
                                    gap: 6,
                                  }}
                                >
                                  <div
                                    style={{
                                      fontFamily: "var(--mono)",
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                    }}
                                  >
                                    {wt.id} ·{" "}
                                    <span style={{ color: "#09665b" }}>
                                      {wt.branch}
                                    </span>
                                    <span
                                      style={{
                                        color: "var(--ink-mute)",
                                        fontWeight: 400,
                                      }}
                                    >
                                      {" "}
                                      @{wt.head} · dirty={wt.dirty_files}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      display: "flex",
                                      gap: 6,
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="preset-chip"
                                      disabled={wtBusy}
                                      onClick={() => handleGateWorktree(wt.id)}
                                    >
                                      Run Gate
                                    </button>
                                    <button
                                      type="button"
                                      className="btn sm btn-seal"
                                      disabled={wtBusy}
                                      onClick={() => handleMergeWorktree(wt.id)}
                                    >
                                      Gated Merge
                                    </button>
                                    <button
                                      type="button"
                                      className="preset-chip"
                                      disabled={wtBusy}
                                      onClick={() =>
                                        handleRemoveWorktree(wt.id)
                                      }
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                                {wt.dirty_files > 0 && (
                                  <input
                                    className="wb-input"
                                    style={{ fontSize: 11 }}
                                    placeholder={
                                      isVi
                                        ? "Commit message trước khi gated merge..."
                                        : "Commit message for dirty changes before merge..."
                                    }
                                    value={wtMergeMsg[wt.id] ?? ""}
                                    onChange={(e) =>
                                      setWtMergeMsg((prev) => ({
                                        ...prev,
                                        [wt.id]: e.target.value,
                                      }))
                                    }
                                  />
                                )}
                              </div>
                            ))
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Active Headless Agent Runner */}
                <div
                  className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                  style={
                    textures.tornDark
                      ? { backgroundImage: `url("${textures.tornDark}")` }
                      : undefined
                  }
                >
                  <div className="nw-head" style={{ marginBottom: 10 }}>
                    <span>
                      {isVi
                        ? "Active Headless Agent Runner"
                        : "Active Headless Agent Runner"}
                    </span>
                    <span className="badge-dark ok">
                      {availableClis.join(" · ")}
                    </span>
                  </div>

                  <form
                    onSubmit={handleDispatchRunner}
                    style={{ display: "grid", gap: 8, marginBottom: 12 }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 1fr",
                        gap: 6,
                      }}
                    >
                      <select
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 11,
                        }}
                        value={runCli}
                        onChange={(e) => setRunCli(e.target.value)}
                      >
                        {["mock", "claude", "codex", "opencode", "aider"].map(
                          (cli) => (
                            <option key={cli} value={cli}>
                              {cli}
                              {availableClis.includes(cli)
                                ? " (ready)"
                                : " (not in PATH)"}
                            </option>
                          )
                        )}
                      </select>
                      <select
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 11,
                        }}
                        value={runRole}
                        onChange={(e) => setRunRole(e.target.value)}
                      >
                        {CORE_ROLES.map((r) => (
                          <option key={r.id} value={r.id}>
                            @{r.id}
                          </option>
                        ))}
                      </select>
                      <select
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 11,
                        }}
                        value={runWtId}
                        onChange={(e) => setRunWtId(e.target.value)}
                      >
                        <option value="">
                          {isVi ? "Main workspace" : "Main workspace"}
                        </option>
                        {worktrees
                          .filter((w) => w.managed)
                          .map((wt) => (
                            <option key={wt.id} value={wt.id}>
                              wt: {wt.id}
                            </option>
                          ))}
                      </select>
                    </div>

                    <textarea
                      className="wb-textarea"
                      style={{
                        minHeight: 62,
                        background: "#0b0d10",
                        color: "#e9ecf1",
                        borderColor: "var(--dl)",
                        fontSize: 11.5,
                      }}
                      placeholder={
                        isVi
                          ? "Giao việc trực tiếp cho CLI agent (vd: Viết unit test cho scope.rs)..."
                          : "Prompt for headless CLI agent..."
                      }
                      value={runPrompt}
                      onChange={(e) => setRunPrompt(e.target.value)}
                      required
                    />

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <KakuinSwitch
                          size="sm"
                          checked={runAutoGate}
                          onChange={setRunAutoGate}
                          label="auto-gate"
                        />
                        <select
                          className="wb-input"
                          style={{
                            width: 98,
                            background: "#0b0d10",
                            color: "#fff",
                            borderColor: "var(--dl)",
                            fontSize: 11,
                            padding: "4px 6px",
                          }}
                          value={runGateTier}
                          onChange={(e) =>
                            setRunGateTier(e.target.value as Tier)
                          }
                        >
                          <option value="low">low</option>
                          <option value="standard">standard</option>
                          <option value="high">high</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        className="btn sm btn-seal"
                        disabled={runBusy}
                      >
                        {runBusy
                          ? "..."
                          : isVi
                            ? "Dispatch Agent"
                            : "Dispatch Agent"}
                      </button>
                    </div>
                  </form>

                  <div
                    style={{
                      display: "grid",
                      gap: 8,
                      maxHeight: 240,
                      overflowY: "auto",
                    }}
                  >
                    {runnerJobs.length === 0 ? (
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--dm)",
                        }}
                      >
                        {isVi
                          ? "Chưa có job nào được dispatch."
                          : "No runner jobs yet."}
                      </div>
                    ) : (
                      runnerJobs.slice(0, 8).map((job) => (
                        <div
                          key={job.id}
                          style={{
                            padding: 9,
                            borderRadius: 7,
                            background: "rgba(255,255,255,0.04)",
                            border: "1px solid var(--dl)",
                            fontFamily: "var(--mono)",
                            fontSize: 10.5,
                            display: "grid",
                            gap: 4,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 6,
                              alignItems: "center",
                            }}
                          >
                            <span>
                              <strong style={{ color: "#6ef5e3" }}>
                                {job.cli}
                              </strong>{" "}
                              · @{job.role}
                              {job.worktree_id
                                ? ` · wt:${job.worktree_id}`
                                : ""}
                            </span>
                            <div
                              style={{
                                display: "flex",
                                gap: 6,
                                alignItems: "center",
                              }}
                            >
                              <span
                                className={`k-status-pill ${
                                  job.status === "completed"
                                    ? "dark-ok"
                                    : job.status === "failed" ||
                                        job.status === "gate_failed"
                                      ? "dark-veto"
                                      : ""
                                }`}
                              >
                                {job.status}
                              </span>
                              {job.status === "running" && (
                                <button
                                  type="button"
                                  className="chip-btn"
                                  onClick={() => handleCancelJob(job.id)}
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </div>
                          <div style={{ color: "#cbd5e1" }}>{job.prompt}</div>
                          {job.log_tail && (
                            <pre
                              style={{
                                margin: 0,
                                padding: 6,
                                borderRadius: 5,
                                background: "#0b0d10",
                                color: "#9fb0c4",
                                fontSize: 10,
                                maxHeight: 90,
                                overflow: "auto",
                              }}
                            >
                              {job.log_tail}
                            </pre>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {stageMode === "floor" && (
              <div
                className={`office-floor floor-stage${vetoActive ? " veto-locked" : ""}`}
              >
                <div className="office-rooms-grid">
                  {CORE_ROLES.slice(0, 4).map((role) => {
                    const rs = roomStates[role.id];
                    const doorOpen =
                      !vetoActive &&
                      (rs.status === "pass" || rs.status === "working");
                    return (
                      <button
                        key={role.id}
                        type="button"
                        className={`office-room st-${rs.status}${selectedRole === role.id ? " selected" : ""}`}
                        onClick={() => {
                          setSelectedRole(role.id);
                          setInspectorTab("agent");
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 9.5,
                              letterSpacing: "0.04em",
                              color: "var(--ink-mute)",
                            }}
                          >
                            {role.short}
                          </span>
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 9.5,
                              textTransform: "uppercase",
                              color: "var(--ink-mute)",
                            }}
                          >
                            {rs.taskId ? `${rs.taskId} · ` : ""}
                            {rs.status}
                          </span>
                        </div>
                        <div className="office-room-hero">
                          <span className="agent-avatar-frame md">
                            <AgentSprite
                              roleId={role.id}
                              alt={role.name[locale]}
                              size="md"
                              speed={
                                rs.status === "working" ||
                                rs.status === "rework" ||
                                rs.status === "veto"
                                  ? "fast"
                                  : "calm"
                              }
                              phaseIndex={role.roomOrder}
                            />
                          </span>
                          <div
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                              fontWeight: 500,
                              lineHeight: 1.25,
                            }}
                          >
                            {role.name[locale]}
                          </div>
                        </div>
                        {rs.summary && (
                          <div className="speech-bubble">{rs.summary}</div>
                        )}
                        <span
                          className={`door-hinge${vetoActive ? " veto" : doorOpen ? " open" : ""}`}
                        />
                      </button>
                    );
                  })}

                  <div className="office-hallway">
                    <button
                      type="button"
                      className={`main-hub-card${selectedRole === "main" ? " selected" : ""}${vetoActive ? " veto" : ""}`}
                      onClick={() => {
                        setSelectedRole("main");
                        setInspectorTab("agent");
                      }}
                    >
                      <span className="hanko sm solid" aria-hidden="true">
                        印
                      </span>
                      <div style={{ textAlign: "left", minWidth: 0 }}>
                        <div
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          {detail
                            ? `${detail.run.id} · ${detail.run.status.toUpperCase()}`
                            : isVi
                              ? "MCP BRIDGE · STANDBY"
                              : "MCP BRIDGE · STANDBY"}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: "#c8d2e0",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            maxWidth: 320,
                          }}
                        >
                          {detail
                            ? detail.run.task
                            : liveAgents.main
                              ? `[${liveAgents.main.agent}] ${liveAgents.main.action}`
                              : isVi
                                ? "Sẵn sàng nhận hoạt động từ IDE Agent qua MCP"
                                : "Listening for IDE agent activity via MCP"}
                        </div>
                      </div>
                    </button>

                    {detail && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 10.5,
                            color: "var(--ink-soft)",
                          }}
                        >
                          tier: {detail.run.tier} · rework:{" "}
                          {detail.run.rework_count}/{detail.run.max_rework}
                        </span>
                        {detail.acs.map((ac) => (
                          <span
                            key={ac}
                            className="badge-dark"
                            style={{
                              background: sealedAcs.has(ac)
                                ? "var(--seal)"
                                : "#2f333d",
                              color: "#fff",
                            }}
                          >
                            {ac} {sealedAcs.has(ac) ? "印" : "·"}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {CORE_ROLES.slice(4, 8).map((role) => {
                    const rs = roomStates[role.id];
                    const doorOpen =
                      !vetoActive &&
                      (rs.status === "pass" || rs.status === "working");
                    return (
                      <button
                        key={role.id}
                        type="button"
                        className={`office-room st-${rs.status}${selectedRole === role.id ? " selected" : ""}`}
                        onClick={() => {
                          setSelectedRole(role.id);
                          setInspectorTab("agent");
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 9.5,
                              letterSpacing: "0.04em",
                              color: role.veto
                                ? "var(--seal)"
                                : "var(--ink-mute)",
                            }}
                          >
                            {role.short}
                          </span>
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 9.5,
                              textTransform: "uppercase",
                              color:
                                rs.status === "veto"
                                  ? "var(--veto)"
                                  : "var(--ink-mute)",
                            }}
                          >
                            {rs.status === "veto"
                              ? "VETO!"
                              : `${rs.taskId ? `${rs.taskId} · ` : ""}${rs.status}`}
                          </span>
                        </div>
                        <div className="office-room-hero">
                          <span
                            className={`agent-avatar-frame md${role.veto ? " veto" : ""}`}
                          >
                            <AgentSprite
                              roleId={role.id}
                              alt={role.name[locale]}
                              size="md"
                              speed={
                                rs.status === "working" ||
                                rs.status === "rework" ||
                                rs.status === "veto"
                                  ? "fast"
                                  : "calm"
                              }
                              phaseIndex={role.roomOrder}
                            />
                          </span>
                          <div
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                              fontWeight: 500,
                              lineHeight: 1.25,
                            }}
                          >
                            {role.name[locale]}
                          </div>
                        </div>
                        {rs.summary && (
                          <div className="speech-bubble">{rs.summary}</div>
                        )}
                        <span
                          className={`door-hinge${vetoActive ? " veto" : doorOpen ? " open" : ""}`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Dark OS 5-Tab Real Inspector */}
          <div
            className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
            style={
              textures.tornDark
                ? { backgroundImage: `url("${textures.tornDark}")` }
                : undefined
            }
          >
            <div className="inspector-tabs" role="tablist">
              {(
                [
                  ["agent", "Agent"],
                  ["feed", "Live Feed"],
                  ["diff", "Diff"],
                  ["workflows", "Workflows"],
                  ["spec", "SPEC & Trace"],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tab}
                  className={`inspector-tab-btn${inspectorTab === tab ? " active" : ""}`}
                  onClick={() => setInspectorTab(tab)}
                >
                  {label}
                </button>
              ))}
            </div>

            {inspectorTab === "agent" && (
              <div>
                <div className="nw-head">
                  <span>
                    {selectedRole === "main"
                      ? "@main · Orchestrator"
                      : `@${selectedRole} · ${selectedRoleDef?.name[locale]}`}
                  </span>
                  <span
                    className={`badge-dark ${
                      detail?.run.status === "vetoed"
                        ? "veto"
                        : detail?.run.status === "sealed"
                          ? "ok"
                          : ""
                    }`}
                  >
                    {selectedLive
                      ? selectedLive.status
                      : (detail?.run.status ?? "standby")}
                  </span>
                </div>

                {selectedLive && (
                  <div
                    style={{
                      padding: "9px 11px",
                      borderRadius: 8,
                      background: "rgba(14,159,142,0.12)",
                      border: "1px solid rgba(14,159,142,0.35)",
                      marginBottom: 12,
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ color: "#6ef5e3", fontWeight: 600 }}>
                      {selectedLive.agent} · {selectedLive.action}
                    </div>
                    {selectedLive.detail && (
                      <div style={{ color: "#d5e5e3", marginTop: 3 }}>
                        {selectedLive.detail}
                      </div>
                    )}
                    {selectedLive.file && (
                      <div style={{ color: "#93a3b8", marginTop: 3 }}>
                        file: {selectedLive.file}
                      </div>
                    )}
                  </div>
                )}

                {selectedRole === "main" ? (
                  <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                    <div className="dossier-k">
                      Inbox ({detail?.inbox.length ?? 0})
                    </div>
                    {!detail || detail.inbox.length === 0 ? (
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--dm)",
                        }}
                      >
                        {isVi
                          ? "Chưa có chỉ thị nào. Gửi directive hoặc Apply Workflow ở tab Workflows."
                          : "No directives yet. Send a directive or apply a workflow from the Workflows tab."}
                      </div>
                    ) : (
                      detail.inbox.slice(0, 6).map((m) => (
                        <div
                          key={m.id}
                          style={{
                            padding: "7px 9px",
                            borderRadius: 6,
                            background: "rgba(255,255,255,0.04)",
                            fontSize: 11.5,
                            fontFamily: "var(--mono)",
                          }}
                        >
                          <span style={{ color: "#9ec5ff" }}>@{m.role}</span>:{" "}
                          {m.text}{" "}
                          <span
                            style={{
                              color:
                                m.status === "acked" ? "#96e086" : "#ffd98a",
                            }}
                          >
                            [{m.status}]
                          </span>
                          {m.reply && (
                            <div style={{ color: "#96e086", marginTop: 2 }}>
                              ↳ {m.acked_by}: {m.reply}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        marginBottom: 12,
                      }}
                    >
                      <span
                        className={`agent-avatar-frame dark lg${selectedRoleDef?.veto ? " veto" : ""}`}
                      >
                        <AgentSprite
                          roleId={selectedRole}
                          alt={selectedRoleDef?.name[locale] ?? selectedRole}
                          size="lg"
                          speed="normal"
                        />
                      </span>
                      <p
                        style={{
                          fontSize: 12.5,
                          color: "#c4cedb",
                          lineHeight: 1.5,
                          margin: 0,
                        }}
                      >
                        {selectedRoleDef?.mission[locale]}
                      </p>
                    </div>

                    {roleTasks.length === 0 ? (
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--dm)",
                          marginBottom: 12,
                        }}
                      >
                        {detail
                          ? `No tasks assigned to @${selectedRole} in tier ${detail.run.tier}.`
                          : isVi
                            ? "Chưa có Run. Agent vẫn có thể báo live qua MCP kakuin_report_activity."
                            : "No active Run. IDE agents can still report live via MCP kakuin_report_activity."}
                      </div>
                    ) : (
                      roleTasks.map((t) => (
                        <div
                          key={t.id}
                          style={{
                            padding: 10,
                            borderRadius: 8,
                            background: "rgba(255,255,255,0.04)",
                            border: "1px solid var(--dl)",
                            marginBottom: 10,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              marginBottom: 6,
                            }}
                          >
                            <span
                              style={{
                                fontFamily: "var(--mono)",
                                fontSize: 11.5,
                                color: "#fff",
                              }}
                            >
                              {t.id} · {t.mode} (W{t.wave})
                            </span>
                            <span
                              className={`k-status-pill ${t.status === "pass" ? "dark-ok" : t.status === "veto" || t.status === "fail" ? "dark-veto" : ""}`}
                            >
                              {t.status}
                            </span>
                          </div>
                          <div
                            style={{ display: "flex", gap: 6, marginBottom: 8 }}
                          >
                            <button
                              type="button"
                              className="chip-btn"
                              onClick={() => handleStartTask(t.id)}
                            >
                              Start Task
                            </button>
                          </div>
                          <form
                            onSubmit={(e) =>
                              handleSubmitVerdict(e, t.id, t.role)
                            }
                            style={{ display: "grid", gap: 6 }}
                          >
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "1fr 1fr",
                                gap: 6,
                              }}
                            >
                              <KakuinSelect
                                value={vStatus}
                                options={STATUS_OPTIONS}
                                fullWidth
                                onChange={(v) => setVStatus(v as VerdictStatus)}
                              />
                              <KakuinSelect
                                value={vEvType}
                                options={EVIDENCE_OPTIONS}
                                fullWidth
                                onChange={(v) => setVEvType(v as EvidenceType)}
                              />
                            </div>
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "74px 1fr",
                                gap: 6,
                              }}
                            >
                              <input
                                className="wb-input"
                                style={{
                                  background: "#0b0d10",
                                  color: "#fff",
                                  borderColor: "var(--dl)",
                                  fontSize: 11,
                                }}
                                value={vAc}
                                onChange={(e) => setVAc(e.target.value)}
                                placeholder="AC-1"
                              />
                              <input
                                className="wb-input"
                                style={{
                                  background: "#0b0d10",
                                  color: "#fff",
                                  borderColor: "var(--dl)",
                                  fontSize: 11,
                                }}
                                value={vEvRef}
                                onChange={(e) => setVEvRef(e.target.value)}
                                placeholder="evidence ref (tests/...)"
                              />
                            </div>
                            <input
                              className="wb-input"
                              style={{
                                background: "#0b0d10",
                                color: "#fff",
                                borderColor: "var(--dl)",
                                fontSize: 11,
                              }}
                              value={vSummary}
                              onChange={(e) => setVSummary(e.target.value)}
                              placeholder="verdict summary"
                            />
                            <button type="submit" className="btn sm btn-seal">
                              Submit Verdict
                            </button>
                          </form>
                        </div>
                      ))
                    )}
                  </>
                )}

                <form
                  onSubmit={handleSendDirective}
                  style={{ display: "flex", gap: 6, marginTop: 8 }}
                >
                  <input
                    id="office-directive-input"
                    name="directive"
                    className="wb-input"
                    style={{
                      background: "#0b0d10",
                      color: "#fff",
                      borderColor: "var(--dl)",
                    }}
                    placeholder={c.directivePlaceholder}
                    value={directiveText}
                    onChange={(e) => setDirectiveText(e.target.value)}
                  />
                  <button type="submit" className="btn sm btn-seal">
                    {c.directiveSend}
                  </button>
                </form>
              </div>
            )}

            {inspectorTab === "feed" && (
              <div style={{ display: "grid", gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    gap: 5,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    className={`chip-btn${feedRoleFilter === "all" ? " active" : ""}`}
                    onClick={() => setFeedRoleFilter("all")}
                  >
                    all ({activities.length})
                  </button>
                  {feedRoles.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`chip-btn${feedRoleFilter === r ? " active" : ""}`}
                      onClick={() => setFeedRoleFilter(r)}
                    >
                      @{r}
                    </button>
                  ))}
                </div>

                <div
                  style={{
                    maxHeight: 410,
                    overflowY: "auto",
                    display: "grid",
                    gap: 6,
                  }}
                >
                  {filteredActivities.map((act) => (
                    <div
                      key={act.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 7,
                        background: "rgba(255,255,255,0.04)",
                        border: "1px solid var(--dl)",
                        fontFamily: "var(--mono)",
                        fontSize: 11,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <span>
                          <span style={{ color: "#6ef5e3" }}>@{act.role}</span>{" "}
                          <span style={{ color: "#93a3b8" }}>
                            ({act.agent})
                          </span>
                        </span>
                        <span
                          className={`k-status-pill ${
                            act.status === "pass"
                              ? "dark-ok"
                              : act.status === "veto" ||
                                  act.status === "fail" ||
                                  act.status === "blocked"
                                ? "dark-veto"
                                : ""
                          }`}
                        >
                          {act.status}
                        </span>
                      </div>
                      <div style={{ color: "#fff", marginTop: 3 }}>
                        {act.action}
                      </div>
                      {act.detail && (
                        <div style={{ color: "#b6c0cf", marginTop: 2 }}>
                          {act.detail}
                        </div>
                      )}
                      <div
                        style={{ color: "#7f8ea3", fontSize: 10, marginTop: 3 }}
                      >
                        {act.file ? `file: ${act.file}` : ""}
                        {act.workflow_id
                          ? `${act.file ? " · " : ""}wf: ${act.workflow_id}`
                          : ""}
                        {act.step_id ? `/${act.step_id}` : ""}
                      </div>
                    </div>
                  ))}

                  {filteredActivities.length === 0 &&
                    [...liveEvents, ...(detail?.events ?? [])]
                      .slice(0, 20)
                      .map((ev, i) => (
                        <div
                          key={i}
                          style={{
                            padding: "7px 9px",
                            borderRadius: 6,
                            background: "rgba(255,255,255,0.04)",
                            fontFamily: "var(--mono)",
                            fontSize: 11,
                          }}
                        >
                          <span style={{ color: "#9ec5ff" }}>{ev.type}</span>
                          {ev.role ? ` · @${ev.role}` : ""}
                          {ev.task ? ` · ${ev.task}` : ""}
                          {ev.summary ? (
                            <div style={{ color: "#b6c0cf", marginTop: 2 }}>
                              {ev.summary}
                            </div>
                          ) : null}
                        </div>
                      ))}

                  {filteredActivities.length === 0 &&
                    liveEvents.length === 0 &&
                    (detail?.events.length ?? 0) === 0 && (
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--dm)",
                        }}
                      >
                        {isVi
                          ? "Chưa có hoạt động MCP. Khi IDE agent gọi kakuin_report_activity, sự kiện sẽ hiện ngay tại đây."
                          : "No MCP agent activity yet. Reports sent via kakuin_report_activity appear here in real time."}
                      </div>
                    )}
                </div>
              </div>
            )}

            {inspectorTab === "diff" && (
              <div
                style={{
                  display: "grid",
                  gap: 10,
                  maxHeight: 490,
                  overflowY: "auto",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                      color: "#d6e2f0",
                    }}
                  >
                    {gitDiff?.is_git
                      ? `${gitDiff.branch ?? "HEAD"} @ ${gitDiff.head ?? "n/a"} · ${gitDiff.files.length} file(s)`
                      : gitDiff?.mode === "desktop-required"
                        ? isVi
                          ? "Chế độ Web (cần Desktop App cho Git)"
                          : "Web mode (Desktop App required for Git)"
                        : isVi
                          ? "Không phải Git repository"
                          : "Not a Git repository"}
                  </div>
                  <div
                    style={{ display: "flex", gap: 6, alignItems: "center" }}
                  >
                    {gitDiff?.scope && (
                      <span
                        className={`k-status-pill ${
                          gitDiff.scope.status === "pass"
                            ? "dark-ok"
                            : gitDiff.scope.status === "fail"
                              ? "dark-veto"
                              : ""
                        }`}
                      >
                        {gitDiff.scope.status === "fail"
                          ? `DRIFT: ${gitDiff.scope.violations.length}`
                          : gitDiff.scope.status === "pass"
                            ? "SCOPE OK"
                            : "SCOPE UNSET"}
                      </span>
                    )}
                    <button
                      type="button"
                      className="chip-btn"
                      onClick={() => loadGitDiff(activeRunId || undefined)}
                    >
                      Refresh
                    </button>
                  </div>
                </div>

                {gitDiff?.scope && gitDiff.scope.violations.length > 0 && (
                  <div
                    style={{
                      padding: "8px 10px",
                      borderRadius: 7,
                      background: "rgba(216,65,47,0.16)",
                      border: "1px solid rgba(216,65,47,0.5)",
                      fontFamily: "var(--mono)",
                      fontSize: 10.5,
                      color: "#fecaca",
                      display: "grid",
                      gap: 3,
                    }}
                  >
                    <strong>
                      {isVi
                        ? "Cảnh báo Spec Scope Guard:"
                        : "Spec Scope Guard Violations:"}
                    </strong>
                    {gitDiff.scope.violations.map((v, i) => (
                      <div key={i}>
                        • {v.path} — {v.reason} ({v.rule})
                      </div>
                    ))}
                  </div>
                )}

                {gitDiff?.is_git && (
                  <>
                    <div style={{ display: "grid", gap: 4 }}>
                      {gitDiff.files.length === 0 ? (
                        <div
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 11,
                            color: "var(--dm)",
                          }}
                        >
                          {isVi ? "Working tree sạch." : "Clean working tree."}
                        </div>
                      ) : (
                        gitDiff.files.map((f) => {
                          const bad = gitDiff.scope?.violations.some(
                            (v) => v.path === f.path
                          );
                          return (
                            <div
                              key={f.path}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 6,
                                padding: "5px 8px",
                                borderRadius: 6,
                                background: bad
                                  ? "rgba(216,65,47,0.18)"
                                  : "rgba(255,255,255,0.04)",
                                fontFamily: "var(--mono)",
                                fontSize: 10.5,
                              }}
                            >
                              <span
                                style={{
                                  color: bad ? "#fca5a5" : "#e2e8f0",
                                  wordBreak: "break-all",
                                }}
                              >
                                {f.path}
                              </span>
                              <span style={{ flexShrink: 0, color: "#93a3b8" }}>
                                {f.status} +{f.additions}/-{f.deletions}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {gitDiff.patch && (
                      <pre
                        style={{
                          margin: 0,
                          padding: 10,
                          borderRadius: 7,
                          background: "#0b0d10",
                          border: "1px solid var(--dl)",
                          fontFamily: "var(--mono)",
                          fontSize: 10,
                          maxHeight: 190,
                          overflow: "auto",
                          lineHeight: 1.45,
                        }}
                      >
                        {gitDiff.patch.split("\n").map((line, i) => {
                          const color =
                            line.startsWith("+") && !line.startsWith("+++")
                              ? "#86efac"
                              : line.startsWith("-") && !line.startsWith("---")
                                ? "#fca5a5"
                                : line.startsWith("@@")
                                  ? "#67e8f9"
                                  : "#cbd5e1";
                          return (
                            <div key={i} style={{ color, whiteSpace: "pre" }}>
                              {line || " "}
                            </div>
                          );
                        })}
                        {gitDiff.truncated && (
                          <div style={{ color: "#fbbf24", marginTop: 4 }}>
                            … (truncated at 48 KiB)
                          </div>
                        )}
                      </pre>
                    )}

                    <div
                      style={{
                        borderTop: "1px dashed var(--dl)",
                        paddingTop: 10,
                        display: "grid",
                        gap: 8,
                      }}
                    >
                      <div className="dossier-k" style={{ margin: 0 }}>
                        Checkpoints ({gitDiff.checkpoints.length})
                      </div>
                      <form
                        onSubmit={handleSaveCheckpoint}
                        style={{ display: "flex", gap: 6 }}
                      >
                        <input
                          className="wb-input"
                          style={{
                            background: "#0b0d10",
                            color: "#fff",
                            borderColor: "var(--dl)",
                            fontSize: 11,
                          }}
                          placeholder={
                            isVi
                              ? "Tên checkpoint (vd: before-refactor)"
                              : "Checkpoint label (e.g. before-refactor)"
                          }
                          value={cpLabel}
                          onChange={(e) => setCpLabel(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="btn sm btn-seal"
                          disabled={diffBusy}
                        >
                          {isVi ? "Lưu" : "Save"}
                        </button>
                      </form>
                      <div style={{ display: "grid", gap: 5 }}>
                        {gitDiff.checkpoints.slice(0, 6).map((cp) => (
                          <div
                            key={cp.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "rgba(255,255,255,0.04)",
                              fontFamily: "var(--mono)",
                              fontSize: 10.5,
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ color: "#fff" }}>{cp.label}</div>
                              <div style={{ color: "#8da2b8", fontSize: 9.5 }}>
                                {cp.id} · {cp.sha}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="chip-btn"
                              disabled={diffBusy}
                              onClick={() => handleRollback(cp.id)}
                            >
                              Rollback
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {inspectorTab === "workflows" && (
              <div
                style={{
                  display: "grid",
                  gap: 10,
                  maxHeight: 480,
                  overflowY: "auto",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <span className="dossier-k" style={{ margin: 0 }}>
                    {isVi
                      ? `Workflow cho Agent (${activeWorkflows.length}/${workflows.length} bật)`
                      : `Agent Workflows (${activeWorkflows.length}/${workflows.length} active)`}
                  </span>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => setShowNewWf((v) => !v)}
                  >
                    {showNewWf
                      ? isVi
                        ? "Đóng"
                        : "Close"
                      : isVi
                        ? "+ Tạo Workflow"
                        : "+ New Workflow"}
                  </button>
                </div>

                {showNewWf && (
                  <form
                    onSubmit={handleCreateWorkflow}
                    style={{
                      display: "grid",
                      gap: 8,
                      padding: 10,
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.05)",
                      border: "1px solid var(--dl)",
                    }}
                  >
                    <input
                      className="wb-input"
                      style={{
                        background: "#0b0d10",
                        color: "#fff",
                        borderColor: "var(--dl)",
                        fontSize: 11.5,
                      }}
                      placeholder={
                        isVi
                          ? "Tên workflow (vd: PR Security Gate)"
                          : "Workflow name (e.g. PR Security Gate)"
                      }
                      value={wfName}
                      onChange={(e) => setWfName(e.target.value)}
                      required
                    />
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 120px",
                        gap: 6,
                      }}
                    >
                      <input
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 11,
                        }}
                        placeholder={isVi ? "Mô tả ngắn" : "Short description"}
                        value={wfDesc}
                        onChange={(e) => setWfDesc(e.target.value)}
                      />
                      <select
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 11,
                        }}
                        value={wfTier}
                        onChange={(e) => setWfTier(e.target.value as Tier)}
                      >
                        <option value="low">low</option>
                        <option value="standard">standard</option>
                        <option value="high">high</option>
                      </select>
                    </div>
                    <textarea
                      className="wb-textarea"
                      style={{
                        minHeight: 74,
                        background: "#0b0d10",
                        color: "#e9ecf1",
                        borderColor: "var(--dl)",
                        fontFamily: "var(--mono)",
                        fontSize: 10.5,
                      }}
                      value={wfStepsText}
                      onChange={(e) => setWfStepsText(e.target.value)}
                      placeholder="role: Step title (one per line)"
                    />
                    <textarea
                      className="wb-textarea"
                      style={{
                        minHeight: 52,
                        background: "#0b0d10",
                        color: "#e9ecf1",
                        borderColor: "var(--dl)",
                        fontFamily: "var(--mono)",
                        fontSize: 10.5,
                      }}
                      value={wfRulesText}
                      onChange={(e) => setWfRulesText(e.target.value)}
                      placeholder="Mandatory rules (one per line)"
                    />
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 6,
                      }}
                    >
                      <input
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 10.5,
                        }}
                        placeholder="allowed_paths: src/**, tests/**"
                        value={wfAllowedText}
                        onChange={(e) => setWfAllowedText(e.target.value)}
                      />
                      <input
                        className="wb-input"
                        style={{
                          background: "#0b0d10",
                          color: "#fff",
                          borderColor: "var(--dl)",
                          fontSize: 10.5,
                        }}
                        placeholder="forbidden_paths: .env, Cargo.lock"
                        value={wfForbiddenText}
                        onChange={(e) => setWfForbiddenText(e.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn sm btn-seal"
                      disabled={wfSaving}
                    >
                      {wfSaving
                        ? "..."
                        : isVi
                          ? "Lưu & Bật Workflow"
                          : "Save & Enable Workflow"}
                    </button>
                  </form>
                )}

                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: wf.active
                        ? "rgba(14,159,142,0.1)"
                        : "rgba(255,255,255,0.04)",
                      border: `1px solid ${wf.active ? "rgba(14,159,142,0.45)" : "var(--dl)"}`,
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: "#fff",
                          }}
                        >
                          {wf.name}{" "}
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 10,
                              color: "#93a3b8",
                            }}
                          >
                            ({wf.tier})
                          </span>
                        </div>
                        {wf.description && (
                          <div
                            style={{
                              fontSize: 11,
                              color: "#b6c0cf",
                              marginTop: 2,
                            }}
                          >
                            {wf.description}
                          </div>
                        )}
                      </div>
                      <KakuinSwitch
                        size="sm"
                        checked={wf.active}
                        onChange={(v) => handleToggleWorkflow(wf, v)}
                        label=""
                      />
                    </div>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {wf.steps.map((s) => (
                        <span
                          key={s.id}
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 10,
                            padding: "2px 6px",
                            borderRadius: 5,
                            background: "rgba(0,0,0,0.35)",
                            color: "#d6e2f0",
                          }}
                          title={s.title}
                        >
                          {s.id.toUpperCase()} @{s.role}
                        </span>
                      ))}
                    </div>

                    {wf.rules.length > 0 && (
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 16,
                          fontSize: 10.5,
                          color: "#9fb0c4",
                          display: "grid",
                          gap: 2,
                        }}
                      >
                        {wf.rules.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}

                    {((wf.allowed_paths?.length ?? 0) > 0 ||
                      (wf.forbidden_paths?.length ?? 0) > 0) && (
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 4,
                          fontFamily: "var(--mono)",
                          fontSize: 10,
                        }}
                      >
                        {wf.allowed_paths?.map((p) => (
                          <span
                            key={`a-${p}`}
                            style={{
                              padding: "1px 6px",
                              borderRadius: 4,
                              background: "rgba(14,159,142,0.18)",
                              color: "#6ef5e3",
                            }}
                          >
                            +{p}
                          </span>
                        ))}
                        {wf.forbidden_paths?.map((p) => (
                          <span
                            key={`f-${p}`}
                            style={{
                              padding: "1px 6px",
                              borderRadius: 4,
                              background: "rgba(216,65,47,0.22)",
                              color: "#fca5a5",
                            }}
                          >
                            −{p}
                          </span>
                        ))}
                      </div>
                    )}

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn sm btn-seal"
                        onClick={() => handleApplyWorkflow(wf)}
                      >
                        {isVi ? "Áp dụng cho Agent" : "Apply to Agent"}
                      </button>
                      {!wf.builtin && (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={() => handleDeleteWorkflow(wf)}
                        >
                          {isVi ? "Xóa" : "Delete"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {inspectorTab === "spec" && (
              <div style={{ display: "grid", gap: 10 }}>
                {detail ? (
                  <>
                    <textarea
                      className="wb-textarea"
                      style={{
                        minHeight: 150,
                        background: "#0b0d10",
                        color: "#e9ecf1",
                        borderColor: "var(--dl)",
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                      }}
                      value={specDraft}
                      onChange={(e) => setSpecDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn sm btn-seal"
                      onClick={handleSaveSpec}
                    >
                      {isVi
                        ? "Lưu SPEC.md & chạy Trace"
                        : "Save SPEC.md & Trace"}
                    </button>
                    <pre className="json-pre" style={{ fontSize: 11 }}>
                      {JSON.stringify(detail.trace, null, 2)}
                    </pre>
                  </>
                ) : (
                  <div
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                      color: "var(--dm)",
                    }}
                  >
                    {isVi
                      ? "Tạo một Run ở thanh trên để chỉnh SPEC.md và xem AC Trace."
                      : "Create a Run above to edit SPEC.md and inspect AC Trace."}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
