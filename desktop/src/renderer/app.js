"use strict";

const api = window.kakuinDesktop;

let state = {
  workspaces: [],
  activeWorkspace: null,
  bridge: { online: false, url: null, port: null, workdir: null },
  connectors: [],
  sessions: [],
  activities: [],
  activeWorkflows: [],
  worktreesCount: 0,
  runningJobsCount: 0,
  pendingInbox: 0,
  vsixAvailable: false,
  cloudUrl: "https://kakuin.nguyentnhuy2k5.workers.dev",
  hasCloudToken: false,
  view: "connect",
};

const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $("connectToast");
  el.textContent = msg;
  el.classList.remove("hidden", "error");
  if (isError) el.classList.add("error");
}

function baseName(p) {
  if (!p) return "";
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

function renderTopbar() {
  const dot = $("bridgeDot");
  const label = $("bridgeLabel");
  if (state.bridge.online) {
    dot.classList.add("online");
    label.textContent = `${state.activeWorkspace} · ${state.bridge.url}`;
  } else {
    dot.classList.remove("online");
    label.textContent = state.activeWorkspace
      ? `${state.activeWorkspace} (bridge offline)`
      : "No workspace selected";
  }
}

function renderWorkspaces() {
  const list = $("wsList");
  list.innerHTML = "";
  if (state.workspaces.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted small";
    empty.style.padding = "4px 6px";
    empty.textContent = "Click + Add to pick a repo.";
    list.appendChild(empty);
    return;
  }
  for (const dir of state.workspaces) {
    const row = document.createElement("div");
    row.className = `ws-item${dir === state.activeWorkspace ? " active" : ""}`;
    row.addEventListener("click", () => selectWorkspace(dir));

    const meta = document.createElement("div");
    meta.className = "ws-meta";
    const name = document.createElement("div");
    name.className = "ws-name";
    name.textContent = baseName(dir);
    const sub = document.createElement("div");
    sub.className = "ws-path";
    sub.textContent = dir;
    meta.append(name, sub);

    const del = document.createElement("button");
    del.className = "ws-del";
    del.type = "button";
    del.textContent = "×";
    del.title = "Remove from list";
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      const res = await api.removeWorkspace(dir);
      state.workspaces = res.workspaces || [];
      state.activeWorkspace = res.activeWorkspace || null;
      state.bridge = res.bridge || state.bridge;
      renderAll();
      await refreshBridgeData();
    });

    row.append(meta, del);
    list.appendChild(row);
  }
}

function renderIdeGrid() {
  const grid = $("ideGrid");
  grid.innerHTML = "";
  const connectedCount = state.connectors.filter((c) => c.connected).length;
  $("kpiConnected").textContent =
    `${connectedCount} / ${state.connectors.length || 6}`;
  $("kpiSessions").textContent = String(state.sessions.length);
  $("kpiInbox").textContent = String(state.pendingInbox);
  $("kpiVsix").textContent = state.vsixAvailable ? "ready" : "missing";

  if (!state.bridge.online) {
    const msg = document.createElement("div");
    msg.className = "card";
    msg.style.gridColumn = "1 / -1";
    msg.innerHTML =
      "<strong>Select a workspace first.</strong> Add a project folder in the sidebar to inspect and configure IDE MCP bridges.";
    grid.appendChild(msg);
    return;
  }

  for (const item of state.connectors) {
    const card = document.createElement("div");
    card.className = `ide-card${item.connected ? " connected" : ""}`;

    const head = document.createElement("div");
    head.className = "ide-head";
    const title = document.createElement("div");
    title.className = "ide-title";
    title.textContent = item.label;
    const pill = document.createElement("span");
    pill.className = `pill${item.connected ? " on" : ""}`;
    pill.textContent = item.connected
      ? "CONNECTED"
      : `${item.scope} · ${item.format}`;
    head.append(title, pill);

    const cfgPath = document.createElement("div");
    cfgPath.className = "ide-path";
    cfgPath.textContent = item.config_path;

    const actions = document.createElement("div");
    actions.className = "ide-actions";

    const btnConn = document.createElement("button");
    btnConn.type = "button";
    btnConn.className = item.connected ? "btn-ghost" : "btn-seal";
    btnConn.textContent = item.connected ? "Disconnect" : "Connect MCP";
    btnConn.addEventListener("click", () => toggleIde(item, false));
    actions.appendChild(btnConn);

    if (item.supports_hooks) {
      const btnHooks = document.createElement("button");
      btnHooks.type = "button";
      btnHooks.className = "btn-dark";
      btnHooks.textContent = item.connected
        ? "Re-install Hooks"
        : "Connect + Hooks";
      btnHooks.addEventListener("click", () => toggleIde(item, true));
      actions.appendChild(btnHooks);
    }

    if ((item.id === "vscode" || item.id === "cursor") && state.vsixAvailable) {
      const btnVsix = document.createElement("button");
      btnVsix.type = "button";
      btnVsix.className = "btn-ghost";
      btnVsix.textContent = "Install .vsix";
      btnVsix.addEventListener("click", async () => {
        btnVsix.disabled = true;
        const res = await api.installVsix(
          item.id === "cursor" ? "cursor" : "code"
        );
        btnVsix.disabled = false;
        showToast(
          res.ok
            ? `${item.label}: installed kakuin-ide-bridge.vsix`
            : `${item.label}: ${res.error || res.output || "failed"}`,
          !res.ok
        );
      });
      actions.appendChild(btnVsix);
    }

    card.append(head, cfgPath, actions);
    grid.appendChild(card);
  }
}

function renderSessions() {
  const box = $("sessionsList");
  box.innerHTML = "";
  if (state.sessions.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted small";
    empty.textContent = "No active IDE extension sessions registered yet.";
    box.appendChild(empty);
    return;
  }
  for (const s of state.sessions) {
    const row = document.createElement("div");
    row.className = "sess-row";
    const left = document.createElement("div");
    left.textContent = `${s.name || s.client} (${s.version || "n/a"}) — ${s.active_file || "idle"}`;
    const right = document.createElement("span");
    right.className = "mono small muted";
    right.textContent = s.workspace || "";
    row.append(left, right);
    box.appendChild(row);
  }
}

function renderViews() {
  for (const btn of document.querySelectorAll(".nav-item")) {
    btn.classList.toggle("active", btn.dataset.view === state.view);
  }
  $("view-connect").classList.toggle("hidden", state.view !== "connect");
  $("view-sync").classList.toggle("hidden", state.view !== "sync");
  const isWorkbench = ["office", "triage", "gates", "roles", "setup"].includes(
    state.view
  );
  $("view-empty").classList.toggle(
    "hidden",
    !(isWorkbench && !state.bridge.online)
  );
}

function renderActivityAndWorkflows() {
  const badge = $("wtRunnerBadge");
  if (badge) {
    badge.textContent = `${state.worktreesCount} wt · ${state.runningJobsCount} running`;
  }
  const wfBar = $("activeWfBar");
  const feed = $("activityFeed");
  if (!wfBar || !feed) return;
  wfBar.innerHTML = "";
  for (const wf of state.activeWorkflows) {
    const pill = document.createElement("span");
    pill.className = "wf-pill";
    pill.textContent = `● ${wf.name} (${wf.tier})`;
    wfBar.appendChild(pill);
  }
  if (state.activeWorkflows.length === 0) {
    const none = document.createElement("span");
    none.className = "muted small mono";
    none.textContent = state.bridge.online ? "No active workflows." : "";
    wfBar.appendChild(none);
  }

  feed.innerHTML = "";
  if (state.activities.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted small";
    empty.textContent =
      "Waiting for IDE agent activity via MCP (kakuin_report_activity)…";
    feed.appendChild(empty);
    return;
  }
  for (const act of state.activities.slice(0, 6)) {
    const row = document.createElement("div");
    row.className = "act-row";
    const left = document.createElement("div");
    const title = document.createElement("div");
    title.textContent = `@${act.role} (${act.agent}): ${act.action}`;
    const sub = document.createElement("div");
    sub.className = "act-meta";
    sub.textContent = [
      act.detail,
      act.file ? `file: ${act.file}` : "",
      act.workflow_id ? `wf: ${act.workflow_id}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    left.append(title, sub);
    const pill = document.createElement("span");
    pill.className = `pill${act.status === "pass" || act.status === "working" ? " on" : ""}`;
    pill.textContent = act.status;
    row.append(left, pill);
    feed.appendChild(row);
  }
}

function renderAll() {
  renderTopbar();
  renderWorkspaces();
  renderIdeGrid();
  renderActivityAndWorkflows();
  renderSessions();
  renderViews();
}

async function refreshBridgeData() {
  if (!state.bridge.online) {
    state.connectors = [];
    state.sessions = [];
    state.activities = [];
    state.activeWorkflows = [];
    state.pendingInbox = 0;
    renderAll();
    return;
  }
  const [connRes, sessRes, healthRes, actRes, wfRes, wtRes, jobRes] =
    await Promise.all([
      api.apiProxy({ method: "GET", path: "/api/ide/connectors" }),
      api.apiProxy({ method: "GET", path: "/api/ide/sessions" }),
      api.apiProxy({ method: "GET", path: "/api/health" }),
      api.apiProxy({ method: "GET", path: "/api/activity?limit=10" }),
      api.apiProxy({ method: "GET", path: "/api/workflows" }),
      api.apiProxy({ method: "GET", path: "/api/worktrees" }),
      api.apiProxy({ method: "GET", path: "/api/runner/jobs" }),
    ]);
  if (wtRes.ok && Array.isArray(wtRes.data?.worktrees)) {
    state.worktreesCount = wtRes.data.worktrees.filter((w) => w.managed).length;
  }
  if (jobRes.ok && Array.isArray(jobRes.data?.jobs)) {
    state.runningJobsCount = jobRes.data.jobs.filter(
      (j) => j.status === "running"
    ).length;
  }
  if (connRes.ok && connRes.data?.connectors) {
    state.connectors = connRes.data.connectors;
  }
  if (sessRes.ok && sessRes.data?.sessions) {
    state.sessions = sessRes.data.sessions;
  }
  if (actRes.ok && actRes.data?.activities) {
    state.activities = actRes.data.activities;
  }
  if (wfRes.ok && wfRes.data?.active_workflows) {
    state.activeWorkflows = wfRes.data.active_workflows;
  }
  if (healthRes.ok && healthRes.data) {
    state.pendingInbox = healthRes.data.pending_inbox || 0;
  }
  renderAll();
}

async function toggleIde(item, withHooks) {
  const res = await api.apiProxy({
    method: "POST",
    path: "/api/ide/connect",
    body: {
      ide: item.id,
      disconnect: withHooks ? false : item.connected,
      dry_run: false,
      with_hooks: withHooks,
    },
  });
  if (!res.ok) {
    showToast(`${item.label}: ${res.error || "failed"}`, true);
    return;
  }
  const hookNote = res.data?.hook_result
    ? ` | hooks: ${res.data.hook_result}`
    : "";
  showToast(
    `${item.label}: ${res.data.action} → ${res.data.config_path}${hookNote}`
  );
  await refreshBridgeData();
}

async function selectWorkspace(dir) {
  const res = await api.selectWorkspace(dir);
  state.activeWorkspace = dir;
  if (res.bridge) state.bridge = res.bridge;
  if (!res.ok && res.error) showToast(res.error, true);
  await refreshBridgeData();
}

async function boot() {
  const init = await api.init();
  state.workspaces = init.workspaces || [];
  state.activeWorkspace = init.activeWorkspace || null;
  state.bridge = init.bridge || state.bridge;
  state.vsixAvailable = Boolean(init.vsixAvailable);
  state.cloudUrl = init.cloudUrl || state.cloudUrl;
  state.hasCloudToken = Boolean(init.hasCloudToken);
  $("cloudUrlInput").value = state.cloudUrl;
  if (state.hasCloudToken) {
    $("cloudTokenInput").placeholder = "Token saved (leave blank to keep)";
  }

  api.onBridgeStatus((b) => {
    state.bridge = b;
    renderAll();
  });

  $("btnAddWs").addEventListener("click", async () => {
    const res = await api.addWorkspace();
    if (res.canceled) return;
    state.workspaces = res.workspaces || [];
    state.activeWorkspace = res.activeWorkspace || null;
    state.bridge = res.bridge || state.bridge;
    if (res.error) showToast(res.error, true);
    await refreshBridgeData();
  });

  $("btnRefresh").addEventListener("click", refreshBridgeData);

  const btnOpenOffice = $("btnOpenOfficeLive");
  if (btnOpenOffice) {
    btnOpenOffice.addEventListener("click", async () => {
      state.view = "office";
      await api.switchView("office");
      renderViews();
    });
  }

  window.setInterval(() => {
    if (state.view === "connect" && state.bridge.online) {
      refreshBridgeData();
    }
  }, 3000);

  $("btnOpenFolder").addEventListener("click", () => {
    if (state.activeWorkspace) api.openPath(state.activeWorkspace);
  });

  $("btnOpenWeb").addEventListener("click", () => {
    if (state.bridge.online && state.bridge.url)
      api.openExternal(state.bridge.url);
  });

  $("btnConnectAll").addEventListener("click", async () => {
    if (!state.bridge.online) {
      showToast("Select a workspace first.", true);
      return;
    }
    let okCount = 0;
    for (const item of state.connectors) {
      const res = await api.apiProxy({
        method: "POST",
        path: "/api/ide/connect",
        body: {
          ide: item.id,
          disconnect: false,
          with_hooks: item.supports_hooks,
        },
      });
      if (res.ok) okCount += 1;
    }
    showToast(`Connected ${okCount}/${state.connectors.length} IDEs.`);
    await refreshBridgeData();
  });

  for (const btn of document.querySelectorAll(".nav-item")) {
    btn.addEventListener("click", async () => {
      state.view = btn.dataset.view;
      await api.switchView(state.view);
      renderViews();
    });
  }

  $("btnCloudSave").addEventListener("click", async () => {
    const url = $("cloudUrlInput").value.trim();
    const tokRaw = $("cloudTokenInput").value;
    const res = await api.saveCloud({
      cloudUrl: url,
      cloudToken: tokRaw ? tokRaw : "__KEEP__",
    });
    const box = $("cloudHealthOut");
    box.classList.remove("hidden");
    if (!res.ok) {
      box.textContent = `Error: ${res.error}`;
      return;
    }
    state.cloudUrl = res.cloudUrl;
    state.hasCloudToken = res.hasCloudToken;
    $("cloudTokenInput").value = "";
    box.textContent = `Saved: ${res.cloudUrl} (Bearer token configured: ${res.hasCloudToken})`;
  });

  $("btnCloudTest").addEventListener("click", async () => {
    const box = $("cloudHealthOut");
    box.classList.remove("hidden");
    box.textContent = "Testing connection…";
    const res = await api.testCloud($("cloudUrlInput").value.trim());
    box.textContent = JSON.stringify(res, null, 2);
  });

  $("btnCloudOpen").addEventListener("click", () => {
    api.openExternal($("cloudUrlInput").value.trim() || state.cloudUrl);
  });

  $("btnSyncGate").addEventListener("click", async () => {
    const btn = $("btnSyncGate");
    const box = $("syncGateOut");
    btn.disabled = true;
    box.classList.remove("hidden");
    box.textContent =
      "Running deterministic gate locally and pushing to Cloudflare D1…";
    const res = await api.syncGateToCloud($("gateTierSelect").value);
    btn.disabled = false;
    box.textContent = JSON.stringify(res, null, 2);
  });

  renderAll();
  await refreshBridgeData();
}

boot();
