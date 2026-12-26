# -*- coding: utf-8 -*-
"""`team-dev ui`: máy chủ cục bộ (127.0.0.1) phục vụ trang 3D và /api/state đọc từ .team/runs."""
import json
import os
import subprocess
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import engine, events

UI = engine.PKG / "ui"


def _rj(p):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return None


def state(workdir, run=None):
    t = Path(workdir) / ".team"
    runs = sorted(p.name for p in (t / "runs").glob("*") if p.is_dir()) if (t / "runs").exists() else []
    run = run if run in runs else (runs[-1] if runs else None)
    s = {"runs": runs, "run": run, "tier": None, "plan": None, "verdicts": {}, "acs": [], "jev": None,
         "gate": _rj(t / "last-gate.json"), "report": None}
    if run:
        r = t / "runs" / run
        s["jev"] = _rj(r / "jev.json")
        s["tier"] = (s["jev"] or {}).get("tier")
        s["plan"] = _rj(r / "plan.json")
        s["verdicts"] = {f.stem: _rj(f) for f in sorted((r / "verdicts").glob("*.json"))} if (r / "verdicts").exists() else {}
        if (r / "SPEC.md").exists():
            s["acs"] = engine.spec_acs((r / "SPEC.md").read_text(encoding="utf-8"))
        if (r / "REPORT.md").exists():
            s["report"] = (r / "REPORT.md").read_text(encoding="utf-8")
    if not s["plan"]:
        try:
            s["tier"] = s["tier"] or "standard"
            s["plan"] = engine.default_plan(s["tier"])
        except Exception:
            s["plan"] = []
    return s


PROC = [None]


def make_server(workdir, port=8765):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_POST(self):
            # Chống CSRF từ trang web khác: bắt buộc header tùy chỉnh + Origin trùng host.
            org, host = self.headers.get("Origin"), self.headers.get("Host", "")
            ok = self.path == "/api/run" and self.headers.get("X-Team-Dev") == "1" and (not org or org.split("//")[-1] == host)
            code, out = 403, {"error": "forbidden"}
            if ok and PROC[0] and PROC[0].poll() is None:
                code, out = 409, {"error": "đang có một run"}
            elif ok:
                try:
                    task = str(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))).get("task", "")).strip()[:2000]
                except Exception:
                    task = ""
                if task:
                    PROC[0] = subprocess.Popen([sys.executable, "-m", "teamdev", "run", "--task", task, "--workdir", str(workdir), "--non-interactive"],
                                               env=dict(os.environ, PYTHONPATH=str(engine.PKG.parent)), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    code, out = 200, {"started": True}
                else:
                    code, out = 400, {"error": "thiếu task"}
            body = json.dumps(out, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            u = urlparse(self.path)
            if u.path == "/api/state":
                body, ct = json.dumps(state(workdir, parse_qs(u.query).get("run", [None])[0]), ensure_ascii=False).encode(), "application/json"
            elif u.path == "/api/events":
                ev, nxt = events.read(workdir, int(parse_qs(u.query).get("since", ["0"])[0] or 0))
                body, ct = json.dumps({"events": ev, "next": nxt}, ensure_ascii=False).encode(), "application/json"
            elif u.path in ("/", "/index.html", "/three.min.js", "/favicon.svg"):
                f = UI / {"/three.min.js": "three.min.js", "/favicon.svg": "favicon.svg"}.get(u.path, "index.html")
                body, ct = f.read_bytes(), {".js": "application/javascript", ".svg": "image/svg+xml"}.get(f.suffix, "text/html; charset=utf-8")
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", ct)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

    return ThreadingHTTPServer(("127.0.0.1", port), H)


def serve(workdir, port=8765, open_browser=True):
    srv = make_server(workdir, port)
    url = "http://127.0.0.1:%d/" % srv.server_address[1]
    print("Kakuin 3D: %s (Ctrl+C để dừng)" % url)
    if open_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0
