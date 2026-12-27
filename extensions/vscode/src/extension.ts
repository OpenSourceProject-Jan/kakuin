import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import * as vscode from "vscode";

interface BridgeMeta {
  version: number;
  protocol: string;
  pid: number;
  host: string;
  port: number;
  url: string;
  token_file: string;
}

interface InboxMessage {
  id: string;
  role: string;
  kind: string;
  text: string;
  status: string;
}

class KakuinBridgeClient {
  private meta: BridgeMeta | null = null;
  private token = "";
  private sessionId: string | null = null;
  private sseReq: http.ClientRequest | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastOffset = 0;
  private disposed = false;

  constructor(
    private readonly root: string,
    private readonly statusBar: vscode.StatusBarItem,
    private readonly output: vscode.OutputChannel
  ) {}

  private loadDiscovery(): boolean {
    const teamDir = path.join(this.root, ".team");
    const metaPath = path.join(teamDir, ".bridge.json");
    if (!fs.existsSync(metaPath)) return false;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(metaPath, "utf8")
      ) as Partial<BridgeMeta>;
      const host =
        parsed.host === "127.0.0.1" || parsed.host === "localhost"
          ? parsed.host
          : null;
      const port =
        typeof parsed.port === "number" &&
        Number.isInteger(parsed.port) &&
        parsed.port >= 1 &&
        parsed.port <= 65535
          ? parsed.port
          : null;
      if (!host || !port) {
        this.output.appendLine(
          "[bridge] rejected untrusted discovery host/port"
        );
        return false;
      }

      // Pin token path strictly to `.team/.bridge_token` and reject symlinks.
      const tokPath = path.resolve(teamDir, ".bridge_token");
      if (!fs.existsSync(tokPath)) return false;
      const lst = fs.lstatSync(tokPath);
      if (lst.isSymbolicLink() || !lst.isFile()) {
        this.output.appendLine(
          "[bridge] rejected symlink/non-file .bridge_token"
        );
        return false;
      }
      const realTeam = fs.realpathSync(teamDir);
      const realTok = fs.realpathSync(tokPath);
      if (!realTok.startsWith(realTeam + path.sep)) {
        this.output.appendLine(
          "[bridge] rejected .bridge_token outside .team/"
        );
        return false;
      }

      const token = fs.readFileSync(realTok, "utf8").trim();
      if (!/^[0-9a-f]{32}$/i.test(token)) {
        this.output.appendLine("[bridge] rejected malformed bridge token");
        return false;
      }

      this.meta = {
        version: typeof parsed.version === "number" ? parsed.version : 1,
        protocol:
          typeof parsed.protocol === "string"
            ? parsed.protocol
            : "kakuin-bridge/1",
        pid: typeof parsed.pid === "number" ? parsed.pid : 0,
        host,
        port,
        url: `http://${host}:${port}`,
        token_file: ".team/.bridge_token",
      };
      this.token = token;
      return true;
    } catch {
      return false;
    }
  }

  public getUrl(): string | null {
    return this.meta ? this.meta.url : null;
  }

  public requestJson<T = any>(
    method: "GET" | "POST",
    urlPath: string,
    body?: unknown
  ): Promise<{ status: number; data: T }> {
    return new Promise((resolve, reject) => {
      if (!this.meta) return reject(new Error("Bridge not discovered"));
      const payload = body !== undefined ? JSON.stringify(body) : "";
      const req = http.request(
        {
          hostname: this.meta.host || "127.0.0.1",
          port: this.meta.port,
          path: urlPath,
          method,
          headers: {
            Host: `${this.meta.host || "127.0.0.1"}:${this.meta.port}`,
            Authorization: `Bearer ${this.token}`,
            ...(body !== undefined
              ? {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                }
              : {}),
          },
          timeout: 8000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            try {
              resolve({
                status: res.statusCode ?? 0,
                data: JSON.parse(raw) as T,
              });
            } catch {
              resolve({ status: res.statusCode ?? 0, data: {} as T });
            }
          });
        }
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error("timeout")));
      if (payload) req.write(payload);
      req.end();
    });
  }

  private diagSummary(): { errors: number; warnings: number } {
    let errors = 0;
    let warnings = 0;
    for (const [, list] of vscode.languages.getDiagnostics()) {
      for (const d of list) {
        if (d.severity === vscode.DiagnosticSeverity.Error) errors++;
        else if (d.severity === vscode.DiagnosticSeverity.Warning) warnings++;
      }
    }
    return { errors, warnings };
  }

  public async connect(): Promise<boolean> {
    this.stopStreams();
    if (!this.loadDiscovery()) {
      this.statusBar.text = "$(plug) Kakuin: offline";
      this.statusBar.tooltip =
        "Start `kakuin ui` in this workspace to connect.";
      this.statusBar.show();
      return false;
    }

    try {
      const reg = await this.requestJson<{ session?: { id: string } }>(
        "POST",
        "/api/ide/register",
        {
          client: "vscode",
          name: vscode.env.appName || "VS Code",
          version: vscode.version,
          workspace: path.basename(this.root),
          capabilities: ["sse", "inbox", "diagnostics", "gate", "trace"],
        }
      );
      if (reg.status !== 200 || !reg.data?.session?.id) {
        throw new Error(`Register failed (${reg.status})`);
      }
      this.sessionId = reg.data.session.id;
      this.statusBar.text = "$(check) Kakuin: live";
      this.statusBar.tooltip = `Connected to ${this.meta?.url} (${this.sessionId})`;
      this.statusBar.show();
      this.output.appendLine(
        `[bridge] connected to ${this.meta?.url} as ${this.sessionId}`
      );

      this.startHeartbeat();
      this.startSse();
      await this.refreshInboxBadge();
      return true;
    } catch (err) {
      this.statusBar.text = "$(warning) Kakuin: offline";
      this.statusBar.tooltip = String(err);
      this.statusBar.show();
      this.output.appendLine(`[bridge] connect error: ${String(err)}`);
      return false;
    }
  }

  private startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      if (!this.sessionId || this.disposed) return;
      const active = vscode.window.activeTextEditor?.document.uri.fsPath;
      const rel = active ? path.relative(this.root, active) : "";
      this.requestJson("POST", "/api/ide/heartbeat", {
        session_id: this.sessionId,
        active_file: rel,
        diagnostics: this.diagSummary(),
      }).catch(() => {});
    }, 30_000);
  }

  private startSse() {
    if (!this.meta || this.disposed) return;
    const req = http.request(
      {
        hostname: this.meta.host || "127.0.0.1",
        port: this.meta.port,
        path: `/api/stream?since=${this.lastOffset}`,
        method: "GET",
        headers: {
          Host: `${this.meta.host || "127.0.0.1"}:${this.meta.port}`,
          Accept: "text/event-stream",
          Authorization: `Bearer ${this.token}`,
        },
      },
      (res) => {
        let buf = "";
        res.on("data", (chunk: Buffer) => {
          buf += chunk.toString("utf8");
          let sep = buf.indexOf("\n\n");
          while (sep >= 0) {
            const block = buf.slice(0, sep);
            buf = buf.slice(sep + 2);
            this.handleSseBlock(block);
            sep = buf.indexOf("\n\n");
          }
        });
        res.on("end", () => {
          if (!this.disposed) {
            this.statusBar.text = "$(debug-disconnect) Kakuin: reconnecting";
            setTimeout(() => this.startSse(), 3000);
          }
        });
      }
    );
    req.on("error", () => {
      if (!this.disposed) {
        setTimeout(() => this.startSse(), 4000);
      }
    });
    req.end();
    this.sseReq = req;
  }

  private handleSseBlock(block: string) {
    let eventName = "message";
    let dataStr = "";
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("id:")) {
        const n = Number(line.slice(3).trim());
        if (!Number.isNaN(n) && n > this.lastOffset) this.lastOffset = n;
      } else if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataStr += line.slice(5).trim();
      }
    }
    if (!dataStr || eventName === "connected") return;
    try {
      const payload = JSON.parse(dataStr);
      this.output.appendLine(`[event:${eventName}] ${dataStr}`);
      if (
        eventName === "user_message" &&
        payload.id &&
        payload.source !== "bearer"
      ) {
        this.promptDirective(payload as InboxMessage);
      } else if (eventName === "gate") {
        const ok = payload.ok === true;
        this.statusBar.text = ok
          ? "$(pass) Kakuin: gate ok"
          : "$(error) Kakuin: gate fail";
      } else if (
        eventName === "trace" &&
        Array.isArray(payload.vetoed) &&
        payload.vetoed.length > 0
      ) {
        this.statusBar.text = "$(shield) Kakuin: VETO";
        vscode.window.showWarningMessage(
          `Kakuin VETO active: ${payload.vetoed.join(", ")}`
        );
      }
    } catch {
      // ignore malformed SSE block
    }
  }

  private async promptDirective(msg: InboxMessage) {
    const choice = await vscode.window.showInformationMessage(
      `Kakuin @${msg.role}: ${msg.text}`,
      "Acknowledge",
      "Reply"
    );
    if (!choice) return;
    let reply: string | undefined;
    if (choice === "Reply") {
      reply = await vscode.window.showInputBox({
        prompt: `Reply to @${msg.role}`,
        placeHolder: "Received — checking now...",
      });
    }
    await this.requestJson("POST", "/api/inbox/ack", {
      id: msg.id,
      client: "vscode",
      reply,
    }).catch(() => {});
    await this.refreshInboxBadge();
  }

  public async refreshInboxBadge() {
    try {
      const res = await this.requestJson<{ pending_count: number }>(
        "GET",
        "/api/inbox?status=pending"
      );
      const n = res.data?.pending_count ?? 0;
      this.statusBar.text =
        n > 0 ? `$(mail) Kakuin: ${n} inbox` : "$(check) Kakuin: live";
    } catch {
      // ignore
    }
  }

  public async emitEvent(type: string, extra: Record<string, unknown>) {
    if (!this.meta) return;
    await this.requestJson("POST", "/api/events", {
      type,
      source: "vscode",
      ...extra,
    }).catch(() => {});
  }

  private stopStreams() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sseReq) {
      this.sseReq.destroy();
      this.sseReq = null;
    }
  }

  public dispose() {
    this.disposed = true;
    this.stopStreams();
  }
}

export function activate(context: vscode.ExtensionContext) {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!folder) return;

  const output = vscode.window.createOutputChannel("Kakuin Bridge");
  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    50
  );
  statusBar.command = "kakuin.checkInbox";
  const client = new KakuinBridgeClient(folder, statusBar, output);

  context.subscriptions.push(output, statusBar, client);

  // Auto-connect and watch `.team/.bridge.json` for `kakuin ui` startup/restart
  client.connect();
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(folder, ".team/.bridge.json")
  );
  watcher.onDidCreate(() => client.connect());
  watcher.onDidChange(() => client.connect());
  context.subscriptions.push(watcher);

  // Forward saved files to Kakuin event stream
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const rel = path.relative(folder, doc.uri.fsPath);
      if (rel.startsWith(".team")) return;
      client.emitEvent("ide_save", { file: rel, summary: `saved ${rel}` });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("kakuin.connect", () => client.connect()),
    vscode.commands.registerCommand("kakuin.openOffice", () => {
      const url = client.getUrl() || "http://127.0.0.1:8765";
      if (!/^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/.test(url)) return;
      vscode.env.openExternal(vscode.Uri.parse(`${url}/office`));
    }),
    vscode.commands.registerCommand("kakuin.runGate", async () => {
      const tier = await vscode.window.showQuickPick(
        ["low", "standard", "high"],
        {
          placeHolder: "Select Kakuin gate tier",
        }
      );
      if (!tier) return;
      const res = await client.requestJson("POST", "/api/gate", { tier });
      output.appendLine(`[gate:${tier}] ${JSON.stringify(res.data, null, 2)}`);
      output.show(true);
    }),
    vscode.commands.registerCommand("kakuin.runTrace", async () => {
      const res = await client.requestJson("POST", "/api/trace", {});
      output.appendLine(`[trace] ${JSON.stringify(res.data, null, 2)}`);
      output.show(true);
    }),
    vscode.commands.registerCommand("kakuin.checkInbox", async () => {
      const res = await client.requestJson<{ messages: InboxMessage[] }>(
        "GET",
        "/api/inbox?status=pending"
      );
      const msgs = res.data?.messages ?? [];
      if (msgs.length === 0) {
        vscode.window.showInformationMessage(
          "Kakuin Inbox: no pending directives."
        );
        return;
      }
      const picked = await vscode.window.showQuickPick(
        msgs.map((m) => ({ label: `@${m.role}`, description: m.text, msg: m })),
        { placeHolder: "Select a directive to acknowledge" }
      );
      if (!picked) return;
      const reply = await vscode.window.showInputBox({
        prompt: `Optional reply to @${picked.msg.role}`,
      });
      await client.requestJson("POST", "/api/inbox/ack", {
        id: picked.msg.id,
        client: "vscode",
        reply,
      });
      await client.refreshInboxBadge();
    })
  );
}

export function deactivate() {}
