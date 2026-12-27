"use strict";

const {
  app,
  BrowserWindow,
  WebContentsView,
  Tray,
  Menu,
  dialog,
  ipcMain,
  shell,
  nativeImage,
} = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  isSafeExternalUrl,
  isValidCloudUrl,
  isValidBridgeMeta,
  isValidToken,
  isAllowedIdeCli,
  isAllowedView,
  isAllowedApiPath,
  sanitizeWorkspaces,
  resolveKakuinBinary,
  resolveVsixPath,
} = require("./helpers.cjs");

const DEFAULT_CLOUD_URL = "https://kakuin.nguyentnhuy2k5.workers.dev";
const SIDEBAR_WIDTH = 248;
const TOPBAR_HEIGHT = 54;
const WORKBENCH_VIEWS = new Set([
  "office",
  "triage",
  "gates",
  "roles",
  "setup",
]);

let mainWin = null;
let workbenchView = null;
let tray = null;
let backendProc = null;
let activeBridge = null; // { host, port, url, token, workdir }
let currentView = "connect";
let isQuitting = false;

const repoRoot = path.resolve(__dirname, "..", "..");

function configFile() {
  return path.join(app.getPath("userData"), "kakuin-desktop.json");
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configFile(), "utf8");
    const parsed = JSON.parse(raw);
    const workspaces = sanitizeWorkspaces(parsed.workspaces);
    const activeWorkspace = workspaces.includes(parsed.activeWorkspace)
      ? parsed.activeWorkspace
      : workspaces[0] || null;
    return {
      workspaces,
      activeWorkspace,
      cloudUrl: isValidCloudUrl(parsed.cloudUrl)
        ? parsed.cloudUrl.replace(/\/+$/, "")
        : DEFAULT_CLOUD_URL,
      cloudToken:
        typeof parsed.cloudToken === "string" ? parsed.cloudToken : "",
    };
  } catch {
    return {
      workspaces: [],
      activeWorkspace: null,
      cloudUrl: DEFAULT_CLOUD_URL,
      cloudToken: "",
    };
  }
}

function saveConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(configFile()), { recursive: true });
    fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2), "utf8");
  } catch {
    // ignore persistence errors
  }
}

function sendBridgeStatus() {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send("bridge:status", publicBridgeInfo());
  }
}

function publicBridgeInfo() {
  if (!activeBridge)
    return { online: false, url: null, port: null, workdir: null };
  return {
    online: true,
    url: activeBridge.url,
    port: activeBridge.port,
    workdir: activeBridge.workdir,
  };
}

function stopBackend() {
  if (backendProc) {
    try {
      backendProc.kill();
    } catch {
      // ignore
    }
    backendProc = null;
  }
  activeBridge = null;
  sendBridgeStatus();
}

function waitForBridge(workdir, timeoutMs = 12000) {
  const bridgePath = path.join(workdir, ".team", ".bridge.json");
  const tokenPath = path.join(workdir, ".team", ".bridge_token");
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        if (fs.existsSync(bridgePath) && fs.existsSync(tokenPath)) {
          const meta = JSON.parse(fs.readFileSync(bridgePath, "utf8"));
          const token = fs.readFileSync(tokenPath, "utf8").trim();
          if (isValidBridgeMeta(meta) && isValidToken(token)) {
            const url = `http://${meta.host}:${meta.port}`;
            fetch(`${url}/api/health`)
              .then((r) => (r.ok ? r.json() : null))
              .then((health) => {
                if (health && health.ok) {
                  resolve({
                    host: meta.host,
                    port: meta.port,
                    url,
                    token,
                    workdir,
                  });
                  return;
                }
                retry();
              })
              .catch(retry);
            return;
          }
        }
      } catch {
        // file may be mid-write
      }
      retry();
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Kakuin backend did not start in time."));
        return;
      }
      setTimeout(tick, 200);
    };
    tick();
  });
}

async function startBackend(workdir) {
  stopBackend();
  if (!workdir || !fs.existsSync(workdir)) {
    return null;
  }
  // Remove stale discovery file so waitForBridge detects the newly spawned process
  const bridgePath = path.join(workdir, ".team", ".bridge.json");
  try {
    if (fs.existsSync(bridgePath)) fs.unlinkSync(bridgePath);
  } catch {
    // ignore
  }

  const bin = resolveKakuinBinary({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    repoRoot,
    platform: process.platform,
  });

  const proc = spawn(
    bin,
    [
      "ui",
      "--workdir",
      workdir,
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--no-open",
    ],
    {
      cwd: workdir,
      stdio: "ignore",
      windowsHide: true,
      shell: false,
    }
  );
  backendProc = proc;
  proc.on("exit", () => {
    if (backendProc === proc) {
      backendProc = null;
      activeBridge = null;
      sendBridgeStatus();
    }
  });

  try {
    activeBridge = await waitForBridge(workdir);
    sendBridgeStatus();
    return activeBridge;
  } catch (err) {
    stopBackend();
    throw err;
  }
}

function layoutWorkbenchView() {
  if (!mainWin || !workbenchView) return;
  const [w, h] = mainWin.getContentSize();
  const visible = WORKBENCH_VIEWS.has(currentView) && Boolean(activeBridge);
  workbenchView.setVisible(visible);
  if (visible) {
    workbenchView.setBounds({
      x: SIDEBAR_WIDTH,
      y: TOPBAR_HEIGHT,
      width: Math.max(200, w - SIDEBAR_WIDTH),
      height: Math.max(200, h - TOPBAR_HEIGHT),
    });
  }
}

function loadWorkbenchRoute(view) {
  if (!workbenchView || !activeBridge) return;
  const target = `${activeBridge.url}/${view}/`;
  workbenchView.webContents.loadURL(target).catch(() => {});
}

function createTray() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#18181b"/><rect x="3" y="3" width="26" height="26" rx="5" fill="none" stroke="#c8372d" stroke-width="2"/><path d="M8 11h16M11 11v12M21 11v12M9 16h14" stroke="#f7f3ea" stroke-width="2.2" stroke-linecap="square"/></svg>`;
  const img = nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`
  );
  tray = new Tray(img);
  tray.setToolTip("Kakuin Desktop");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Open Kakuin Desktop",
        click: () => {
          if (mainWin) {
            mainWin.show();
            mainWin.focus();
          }
        },
      },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("double-click", () => {
    if (mainWin) {
      mainWin.show();
      mainWin.focus();
    }
  });
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#f7f3ea",
    title: "Kakuin Desktop — IDE Connect Hub",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWin.removeMenu();
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  workbenchView = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  workbenchView.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  workbenchView.webContents.on("will-navigate", (ev, url) => {
    if (!activeBridge || !url.startsWith(activeBridge.url)) {
      ev.preventDefault();
      if (isSafeExternalUrl(url)) shell.openExternal(url);
    }
  });

  mainWin.contentView.addChildView(workbenchView);
  workbenchView.setVisible(false);
  mainWin.on("resize", layoutWorkbenchView);
  mainWin.on("close", (ev) => {
    if (!isQuitting && tray) {
      ev.preventDefault();
      mainWin.hide();
    }
  });

  mainWin.loadFile(path.join(__dirname, "renderer", "index.html"));
}

function registerIpc() {
  ipcMain.handle("desktop:init", async () => {
    const cfg = loadConfig();
    if (cfg.activeWorkspace && !activeBridge) {
      try {
        await startBackend(cfg.activeWorkspace);
      } catch {
        // leave offline so UI shows error cleanly
      }
    }
    return {
      workspaces: cfg.workspaces,
      activeWorkspace: cfg.activeWorkspace,
      bridge: publicBridgeInfo(),
      cloudUrl: cfg.cloudUrl,
      hasCloudToken: Boolean(cfg.cloudToken),
      binary: resolveKakuinBinary({
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        repoRoot,
        platform: process.platform,
      }),
      vsixAvailable: Boolean(
        resolveVsixPath({
          isPackaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          repoRoot,
        })
      ),
    };
  });

  ipcMain.handle("workspace:add", async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      properties: ["openDirectory"],
      title: "Select Project Workspace for Kakuin",
    });
    if (res.canceled || !res.filePaths[0]) return { canceled: true };
    const dir = res.filePaths[0];
    const cfg = loadConfig();
    cfg.workspaces = sanitizeWorkspaces([dir, ...cfg.workspaces]);
    cfg.activeWorkspace = dir;
    saveConfig(cfg);
    let error = null;
    try {
      await startBackend(dir);
    } catch (e) {
      error = e.message;
    }
    layoutWorkbenchView();
    if (WORKBENCH_VIEWS.has(currentView) && activeBridge)
      loadWorkbenchRoute(currentView);
    return {
      canceled: false,
      workspaces: cfg.workspaces,
      activeWorkspace: dir,
      bridge: publicBridgeInfo(),
      error,
    };
  });

  ipcMain.handle("workspace:select", async (_ev, dir) => {
    if (typeof dir !== "string" || !fs.existsSync(dir)) {
      return { ok: false, error: "Workspace folder does not exist." };
    }
    const cfg = loadConfig();
    cfg.workspaces = sanitizeWorkspaces([dir, ...cfg.workspaces]);
    cfg.activeWorkspace = dir;
    saveConfig(cfg);
    try {
      await startBackend(dir);
      layoutWorkbenchView();
      if (WORKBENCH_VIEWS.has(currentView) && activeBridge)
        loadWorkbenchRoute(currentView);
      return { ok: true, activeWorkspace: dir, bridge: publicBridgeInfo() };
    } catch (e) {
      return { ok: false, error: e.message, bridge: publicBridgeInfo() };
    }
  });

  ipcMain.handle("workspace:remove", async (_ev, dir) => {
    const cfg = loadConfig();
    cfg.workspaces = cfg.workspaces.filter((w) => w !== dir);
    if (cfg.activeWorkspace === dir) {
      cfg.activeWorkspace = cfg.workspaces[0] || null;
      if (cfg.activeWorkspace) {
        try {
          await startBackend(cfg.activeWorkspace);
        } catch {
          stopBackend();
        }
      } else {
        stopBackend();
      }
    }
    saveConfig(cfg);
    layoutWorkbenchView();
    return {
      ok: true,
      workspaces: cfg.workspaces,
      activeWorkspace: cfg.activeWorkspace,
      bridge: publicBridgeInfo(),
    };
  });

  ipcMain.handle("view:switch", async (_ev, view) => {
    if (!isAllowedView(view)) return { ok: false, error: "Invalid view" };
    currentView = view;
    if (WORKBENCH_VIEWS.has(view) && activeBridge) {
      loadWorkbenchRoute(view);
    }
    layoutWorkbenchView();
    return { ok: true, view };
  });

  ipcMain.handle("api:proxy", async (_ev, req) => {
    if (!activeBridge)
      return { ok: false, status: 0, error: "No active workspace bridge." };
    if (!req || !isAllowedApiPath(req.path)) {
      return { ok: false, status: 400, error: "Invalid API path." };
    }
    const method = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(
      req.method
    )
      ? req.method
      : "GET";
    const headers = { Authorization: `Bearer ${activeBridge.token}` };
    if (method !== "GET") {
      headers["Content-Type"] = "application/json";
    }
    try {
      const res = await fetch(`${activeBridge.url}${req.path}`, {
        method,
        headers,
        body:
          method !== "GET" && req.body !== undefined
            ? JSON.stringify(req.body)
            : undefined,
      });
      const ct = res.headers.get("content-type") || "";
      const data = ct.includes("application/json")
        ? await res.json().catch(() => null)
        : null;
      return {
        ok: res.ok,
        status: res.status,
        data,
        error: res.ok ? undefined : data?.error || `HTTP ${res.status}`,
      };
    } catch (e) {
      return { ok: false, status: 0, error: e.message };
    }
  });

  ipcMain.handle("ide:install-vsix", async (_ev, cli) => {
    if (!isAllowedIdeCli(cli))
      return {
        ok: false,
        error: "Unsupported IDE CLI. Allowed: code, cursor.",
      };
    const vsix = resolveVsixPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      repoRoot,
    });
    if (!vsix)
      return { ok: false, error: "Packaged kakuin-ide-bridge.vsix not found." };

    return new Promise((resolve) => {
      const cmd = process.platform === "win32" ? `${cli}.cmd` : cli;
      const proc =
        process.platform === "win32"
          ? spawn(
              "cmd.exe",
              ["/d", "/s", "/c", cmd, "--install-extension", vsix],
              {
                windowsHide: true,
                shell: false,
              }
            )
          : spawn(cmd, ["--install-extension", vsix], { shell: false });

      let out = "";
      let err = "";
      proc.stdout.on("data", (c) => (out += c.toString()));
      proc.stderr.on("data", (c) => (err += c.toString()));
      proc.on("error", (e) => resolve({ ok: false, error: e.message }));
      proc.on("exit", (code) => {
        resolve({
          ok: code === 0,
          code,
          output: (out + "\n" + err).trim(),
          vsix,
        });
      });
    });
  });

  ipcMain.handle("cloud:save", async (_ev, payload) => {
    const url =
      typeof payload?.cloudUrl === "string"
        ? payload.cloudUrl.trim().replace(/\/+$/, "")
        : "";
    if (!isValidCloudUrl(url)) {
      return {
        ok: false,
        error:
          "Cloud URL must use https:// (or http://127.0.0.1 for local dev).",
      };
    }
    const cfg = loadConfig();
    cfg.cloudUrl = url;
    if (
      typeof payload.cloudToken === "string" &&
      payload.cloudToken !== "__KEEP__"
    ) {
      cfg.cloudToken = payload.cloudToken.trim();
    }
    saveConfig(cfg);
    return {
      ok: true,
      cloudUrl: cfg.cloudUrl,
      hasCloudToken: Boolean(cfg.cloudToken),
    };
  });

  ipcMain.handle("cloud:test", async (_ev, rawUrl) => {
    const cfg = loadConfig();
    const target = (
      typeof rawUrl === "string" && rawUrl.trim() ? rawUrl.trim() : cfg.cloudUrl
    ).replace(/\/+$/, "");
    if (!isValidCloudUrl(target)) {
      return { ok: false, error: "Invalid Cloud URL." };
    }
    try {
      const res = await fetch(`${target}/api/health`);
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data, url: target };
    } catch (e) {
      return { ok: false, status: 0, error: e.message, url: target };
    }
  });

  ipcMain.handle("cloud:sync-gate", async (_ev, tier) => {
    const safeTier = ["low", "standard", "high"].includes(tier)
      ? tier
      : "standard";
    if (!activeBridge) return { ok: false, error: "Select a workspace first." };
    const cfg = loadConfig();
    try {
      // 1. Run REAL deterministic gate locally on Rust backend
      const localRes = await fetch(`${activeBridge.url}/api/gate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeBridge.token}`,
        },
        body: JSON.stringify({ tier: safeTier }),
      });
      const localGate = await localRes.json().catch(() => null);
      if (!localRes.ok || !localGate) {
        return {
          ok: false,
          error: localGate?.error || `Local gate HTTP ${localRes.status}`,
        };
      }

      // 2. Push real gate results (including unverified/fail honestly) to Cloudflare D1
      const headers = {
        "Content-Type": "application/json",
        "X-Kakuin-UI": "1",
        Origin: cfg.cloudUrl,
      };
      if (cfg.cloudToken) {
        headers.Authorization = `Bearer ${cfg.cloudToken}`;
      }
      const cloudRes = await fetch(`${cfg.cloudUrl}/api/gate/report`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          tier: safeTier,
          results: localGate.results || {},
        }),
      });
      const cloudData = await cloudRes.json().catch(() => null);
      return {
        ok: cloudRes.ok,
        localGate,
        cloudStatus: cloudRes.status,
        cloudResponse: cloudData,
        error: cloudRes.ok
          ? undefined
          : cloudData?.error || `Cloudflare HTTP ${cloudRes.status}`,
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle("shell:open-external", async (_ev, url) => {
    if (!isSafeExternalUrl(url))
      return { ok: false, error: "Blocked unsafe URL." };
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle("shell:open-path", async (_ev, dir) => {
    if (typeof dir !== "string" || !fs.existsSync(dir))
      return { ok: false, error: "Path not found." };
    await shell.openPath(dir);
    return { ok: true };
  });
}

app.whenReady().then(() => {
  registerIpc();
  createTray();
  createWindow();
});

app.on("before-quit", () => {
  isQuitting = true;
  stopBackend();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
