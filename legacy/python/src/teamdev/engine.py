# -*- coding: utf-8 -*-
"""
Lõi của Kakuin: JEV, kế hoạch DAG, gate xác định, truy vết AC, và chế độ headless (`run`).

Hai cách dùng:
  1. Trong IDE/CLI AI (Claude Code, Codex, Antigravity...): skill gọi các lệnh xác định
     (`jev`, `plan`, `gate`, `trace`) còn việc suy luận do agent của IDE làm.
  2. Headless: `team-dev run` tự điều phối bằng một CLI agent bất kỳ (backend "cli").

Chỉ dùng thư viện chuẩn của Python.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import events

PKG = Path(__file__).resolve().parent
RUNTIME_DIRS = ("config", "roles", "templates", "schemas")
AC_RE = re.compile(r"AC-\d+")
VALID_STATUS = ("pass", "fail", "veto", "needs_info")


def home():
    """Thư mục chứa config/roles/templates/schemas: .team/ trong dự án, hoặc dữ liệu đóng gói sẵn."""
    env = os.environ.get("TEAM_DEV_HOME")
    return Path(env) if env else PKG / "data"


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


_LOG_LOCK = threading.Lock()


def log(msg):
    with _LOG_LOCK:
        print(msg, flush=True)


# --------------------------------------------------------------------------
# Runtime (.team/) - dùng chung cho mọi IDE
# --------------------------------------------------------------------------
def ensure_runtime(workdir):
    """Chép config/roles/templates/schemas vào <workdir>/.team nếu chưa có (không ghi đè file người dùng sửa)."""
    dst = Path(workdir) / ".team"
    src = PKG / "data"
    if dst.resolve() == src.resolve() or not src.exists():
        return dst
    for d in RUNTIME_DIRS:
        for f in (src / d).rglob("*"):
            if f.is_file():
                t = dst / f.relative_to(src)
                if not t.exists():
                    t.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(f, t)
    m = dst / "main_agent.md"
    if not m.exists():
        shutil.copyfile(src / "main_agent.md", m)
    return dst


# --------------------------------------------------------------------------
# Backends (chỉ dùng cho `run` headless)
# --------------------------------------------------------------------------
class MockBackend:
    """Không gọi model. Dùng để thử quy trình. KHÔNG phải kết quả thật."""

    def __init__(self, fail_roles=None):
        self.fail = {}
        for item in (fail_roles or []):  # "reviewer" hoặc "reviewer:5"
            name, _, n = item.partition(":")
            self.fail[name] = int(n or 1)
        self.lock = threading.Lock()

    def call(self, kind, prompt, model="flash", meta=None):
        meta = meta or {}
        if kind == "handoff":
            defaults = {"task.type": "feature", "risk.tier": meta.get("mock_risk") or "standard"}
            opts = meta["options"]
            ans = defaults.get(meta["qid"], opts[0])
            return json.dumps({"answer": ans if ans in opts else opts[0]})
        if kind == "clarify":
            return json.dumps({"questions": ["(mock) Câu hỏi làm rõ 1?"]})
        if kind == "spec":
            return ("# SPEC (mock)\n## Mục tiêu\n(mock)\n## Phạm vi\n- Goals: x\n- Non-goals: y\n"
                    "## Assumptions\n- (mock)\n## Acceptance Criteria\n"
                    "- **AC-1:** Given a, When b, Then c\n- **AC-2:** Given d, When e, Then f\n"
                    "- **AC-3:** Given g, When h, Then i\n")
        if kind == "plan":
            return "không-phải-json"  # ép engine dùng kế hoạch mặc định
        role, task_id = meta["role"], meta["task_id"]
        acs = meta.get("ac_ids", [])
        status, findings = "pass", []
        with self.lock:
            if self.fail.get(role, 0) > 0:
                self.fail[role] -= 1
                status = "veto" if role in ("reviewer", "security", "sre-release") else "fail"
                findings = [{"severity": "blocker", "where": "src/x", "detail": "(mock) lỗi giả lập",
                             "route_to": "implementer"}]
        ev = []
        if role in ("test-engineer", "verifier") and status == "pass":
            ev = [{"ac": a, "type": "test", "ref": "tests/test_%s.py" % a.replace("-", "_")} for a in acs]
        verdict = {"role": role, "task_id": task_id, "status": status, "summary": "(mock) %s" % role,
                   "artifacts": [], "evidence": ev, "findings": findings, "assumptions": []}
        return "(mock output)\n```json\n%s\n```" % json.dumps(verdict)


class CLIBackend:
    def __init__(self, cfg):
        self.cfg = cfg
        self.timeout = cfg.get("timeout_seconds", 900)

    def call(self, kind, prompt, model="flash", meta=None):
        c = self.cfg["cli"]
        if "REPLACE_ME" in json.dumps(c) or "YOUR_AGENT_CLI" in json.dumps(c):
            raise SystemExit("Chưa cấu hình backend CLI: sửa .team/config/backend.json (command, models).")
        model_name = c["models"].get(model, model)
        use_stdin = bool(c.get("stdin"))
        cmd = [a.replace("{model}", model_name).replace("{prompt}", "" if use_stdin else prompt)
               for a in c["command"]]
        if use_stdin:
            cmd = [a for a in cmd if a != ""]
        res = subprocess.run(cmd, input=prompt if use_stdin else None, capture_output=True,
                             text=True, timeout=self.timeout, encoding="utf-8")
        if res.returncode != 0:
            raise RuntimeError("CLI backend lỗi (%s): %s" % (res.returncode, res.stderr[:500]))
        return res.stdout


# --------------------------------------------------------------------------
# JEV (lớp quyết định) - adapter
# --------------------------------------------------------------------------
def _norm(scores):
    total = sum(scores.values()) or 1.0
    return {k: v / total for k, v in scores.items()}


def jev_heuristic(text, q):
    """Dự phòng bằng từ khóa. Không có tín hiệu thì phân phối gần đều -> sẽ chuyển cho LLM."""
    t = text.lower()
    scores = {o: 1.0 for o in q["options"]}
    if q["id"] == "task.type":
        kw = {"bugfix": ["bug", "lỗi", "fix", "sửa lỗi"], "refactor": ["refactor", "tái cấu trúc"],
              "infra": ["terraform", "k8s", "kubernetes", "hạ tầng", "ci/cd", "deploy"],
              "investigate": ["điều tra", "tìm hiểu", "nghiên cứu", "investigate"],
              "feature": ["thêm", "xây dựng", "tạo", "implement", "tính năng", "feature", "build", "add"]}
        for o, words in kw.items():
            if any(w in t for w in words):
                scores[o] += 4
    elif q["id"] == "risk.tier":
        high = ["auth", "password", "mật khẩu", "payment", "thanh toán", "tiền", "pii", "dữ liệu cá nhân",
                "token", "public api", "production", "hạ tầng", "terraform", "kubernetes", "bảo mật",
                "login", "đăng nhập", "secret", "encryption", "mã hóa"]
        low = ["typo", "readme", "tài liệu", "comment", "đổi tên", "chính tả", "docs"]
        if any(w in t for w in high):
            scores["high"] += 6
        elif any(w in t for w in low):
            scores["low"] += 6
        else:
            scores["standard"] += 1.5
    elif q["id"] == "acceptance":
        if re.search(r"(tiêu chí|acceptance|phải |must|<=|>=|<\s*\d|>\s*\d|\d+\s*(ms|%|rps|giây|s\b))", t):
            scores["đủ"] += 5
    return _norm(scores)


def jev_http(text, q, cfg):
    endpoint = os.environ.get(cfg.get("endpoint_env", "JEV_ENDPOINT"))
    if not endpoint:
        raise RuntimeError("Thiếu biến môi trường %s" % cfg.get("endpoint_env", "JEV_ENDPOINT"))
    body = json.dumps({"state": text, "question": q["question"], "options": q["options"]}).encode("utf-8")
    req = urllib.request.Request(endpoint, data=body, headers={"Content-Type": "application/json"})
    key = os.environ.get(cfg.get("api_key_env", "JEV_API_KEY"))
    if key:
        req.add_header("Authorization", "Bearer " + key)
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode("utf-8"))
    probs = data.get("probabilities") or data
    return {o: float(probs.get(o, 0.0)) for o in q["options"]}  # TODO: chỉnh theo schema API thật


def jev_decide(text, q, jev_cfg, backend=None, mock_risk=None):
    """Trả (đáp án|None, nguồn, xác suất). backend=None: không tự tin thì trả None để agent trong IDE quyết."""
    provider = jev_cfg.get("provider", "heuristic")
    probs = jev_http(text, q, jev_cfg) if provider == "http" else jev_heuristic(text, q)
    ranked = sorted(probs.items(), key=lambda kv: kv[1], reverse=True)
    top, p1 = ranked[0]
    p2 = ranked[1][1] if len(ranked) > 1 else 0.0
    if p1 >= jev_cfg.get("threshold", 0.7) and (p1 - p2) >= jev_cfg.get("min_margin", 0.15):
        return top, "jev(%s)" % provider, probs
    if backend is None:
        return None, "handoff", probs
    prompt = ("Chọn ĐÚNG MỘT đáp án cho câu hỏi sau, trả về JSON {\"answer\": \"...\"}.\n"
              "YÊU CẦU:\n%s\nCÂU HỎI: %s\nOPTIONS: %s" % (text, q["question"], json.dumps(q["options"], ensure_ascii=False)))
    out = backend.call("handoff", prompt, "flash_lite", {"qid": q["id"], "options": q["options"], "mock_risk": mock_risk})
    ans = (extract_json(out) or {}).get("answer")
    return (ans if ans in q["options"] else top), "llm(handoff)", probs


def jev_run(task_text, backend=None, mock_risk=None):
    """Chạy toàn bộ câu hỏi có kiểu. Trả dict: decisions, handoff (câu cần agent quyết), ambiguous, tier."""
    h = home()
    qs = load_json(h / "config" / "jev_questions.json")
    jcfg = load_json(h / "config" / "backend.json").get("jev", {})
    out = {"decisions": {}, "handoff": [], "ambiguous": []}
    for group, prefix in (("classify", ""), ("ambiguity", "ambiguity.")):
        for q in qs[group]:
            ans, src, probs = jev_decide(task_text, q, jcfg, backend, mock_risk)
            key = prefix + q["id"]
            if ans is None:
                out["handoff"].append({"id": key, "question": q["question"], "options": q["options"],
                                       "probabilities": {k: round(v, 2) for k, v in probs.items()}})
                continue
            out["decisions"][key] = {"answer": ans, "source": src}
            if prefix and ans in ("thiếu", "mâu thuẫn"):
                out["ambiguous"].append({"dim": q["id"], "state": ans, "question": q["question"]})
    out["tier"] = out["decisions"].get("risk.tier", {}).get("answer")
    return out


# --------------------------------------------------------------------------
# Tiện ích dùng chung
# --------------------------------------------------------------------------
def extract_json(text):
    cands = re.findall(r"```json\s*(.*?)```", text, flags=re.S)[::-1]
    cands += re.findall(r"(\{.*\})", text, flags=re.S)[::-1]
    for c in cands:
        try:
            return json.loads(c)
        except Exception:
            continue
    return None


def spec_acs(spec_text):
    return sorted(set(AC_RE.findall(spec_text)), key=lambda x: int(x.split("-")[1]))


def default_plan(tier):
    return json.loads(json.dumps(load_json(home() / "config" / "tiers.json")["tiers"][tier]))


def role_table():
    r = load_json(home() / "config" / "roles.json")
    return r["roles"], r["experimental"]


def valid_plan(plan, roles, with_roles=()):
    if not isinstance(plan, list) or not plan:
        return False
    ids = {t.get("id") for t in plan}
    allowed = set(roles) | set(with_roles)
    for t in plan:
        if t.get("role") not in allowed or not isinstance(t.get("depends_on"), list):
            return False
        if any(d not in ids for d in t["depends_on"]) or t["id"] in t["depends_on"]:
            return False
    done, rem = set(), {t["id"]: set(t["depends_on"]) for t in plan}
    while rem:
        ready = [k for k, v in rem.items() if v <= done]
        if not ready:
            return False
        for k in ready:
            done.add(k)
            rem.pop(k)
    return True


def descendants(plan, start_ids):
    out, changed = set(start_ids), True
    while changed:
        changed = False
        for t in plan:
            if t["id"] not in out and set(t["depends_on"]) & out:
                out.add(t["id"])
                changed = True
    return out


def waves(plan):
    """Nhóm task theo đợt chạy song song (mỗi đợt: các task đã đủ phụ thuộc)."""
    done, rem, out = set(), {t["id"]: t for t in plan}, []
    while rem:
        ready = [t for t in rem.values() if set(t["depends_on"]) <= done]
        if not ready:
            raise ValueError("Vòng phụ thuộc trong kế hoạch")
        out.append([t["id"] for t in ready])
        for t in ready:
            done.add(t["id"])
            rem.pop(t["id"])
    return out


# --------------------------------------------------------------------------
# Gate xác định + truy vết
# --------------------------------------------------------------------------
def load_project(workdir):
    p = Path(workdir) / ".team" / "project.json"
    return load_json(p) if p.exists() else {"commands": {}}


def run_checks(workdir, tier, timeout=900):
    gates = load_json(home() / "config" / "gates.json")
    cmds = load_project(workdir).get("commands", {})
    res = {}
    for name in gates["tiers"][tier]["checks"]:
        cmd = cmds.get(name)
        if not cmd:
            res[name] = {"status": "unverified", "detail": "chưa cấu hình trong .team/project.json"}
            continue
        try:
            p = subprocess.run(cmd, shell=True, cwd=str(workdir), capture_output=True, text=True,
                               timeout=timeout, encoding="utf-8", errors="replace")
            res[name] = {"status": "pass" if p.returncode == 0 else "fail", "rc": p.returncode,
                         "tail": (p.stdout + p.stderr)[-400:]}
        except subprocess.TimeoutExpired:
            res[name] = {"status": "fail", "detail": "timeout"}
    return res


def validate_verdict(v):
    errs = []
    if not isinstance(v, dict):
        return ["verdict không phải object JSON"]
    for k in ("role", "task_id", "status", "summary"):
        if k not in v:
            errs.append("thiếu trường %s" % k)
    if v.get("status") not in VALID_STATUS:
        errs.append("status không hợp lệ: %r" % v.get("status"))
    for e in v.get("evidence", []) or []:
        if not (isinstance(e, dict) and re.fullmatch(r"AC-\d+", str(e.get("ac", ""))) and e.get("type") and e.get("ref")):
            errs.append("evidence sai định dạng: %r" % (e,))
    return errs


def load_verdicts(directory):
    out = {}
    for f in sorted(Path(directory).glob("*.json")):
        try:
            v = json.loads(f.read_text(encoding="utf-8"))
        except Exception as e:  # noqa
            v = {"_invalid": ["JSON hỏng: %s" % e]}
        out[f.stem] = v
    return out


def trace_report(acs, verdicts, evidence_types=("test", "log"), veto_roles=None):
    """Trả dict: covered, missing, invalid, failing, vetoed. Chỉ verdict `pass` mới tính bằng chứng."""
    roles, _ = role_table()
    covered, invalid, failing, vetoed = {}, [], [], []
    for tid, v in verdicts.items():
        errs = v.get("_invalid") or validate_verdict(v)
        if errs:
            invalid.append({"task": tid, "errors": errs})
            continue
        st = v["status"]
        if st == "veto":
            if roles.get(v["role"], {}).get("veto", False):
                vetoed.append(tid)
            else:
                failing.append(tid)  # role không có quyền veto thì coi như fail
        elif st in ("fail", "needs_info"):
            failing.append(tid)
        else:
            for e in v.get("evidence", []) or []:
                if e.get("type") in evidence_types:
                    covered.setdefault(e["ac"], []).append("%s:%s" % (v["role"], e["ref"]))
    return {"covered": covered, "missing": [a for a in acs if a not in covered],
            "invalid": invalid, "failing": failing, "vetoed": vetoed}


# --------------------------------------------------------------------------
# Chế độ headless: `team-dev run`
# --------------------------------------------------------------------------
class Engine:
    def __init__(self, args):
        self.args = args
        self.workdir = Path(args.workdir).resolve()
        ensure_runtime(self.workdir)
        self.roles, self.experimental = role_table()
        self.gates = load_json(home() / "config" / "gates.json")
        self.bcfg = load_json(home() / "config" / "backend.json")
        name = args.backend or self.bcfg.get("backend", "mock")
        self.backend = MockBackend(args.mock_fail) if name == "mock" else CLIBackend(self.bcfg)
        self.backend_name = name
        stamp = time.strftime("%Y%m%d-%H%M%S") + "-%03d" % (int(time.time() * 1000) % 1000)
        self.run_dir = self.workdir / ".team" / "runs" / stamp
        (self.run_dir / "verdicts").mkdir(parents=True, exist_ok=True)
        self.verdicts, self.check_results, self.assumptions = {}, {}, []

    def role_def(self, role):
        return self.roles.get(role) or self.experimental[role]

    def clarify(self, intake):
        amb = intake["ambiguous"]
        if not amb:
            return ""
        prompt = ("Viết tối đa 3 câu hỏi làm rõ, cụ thể, ảnh hưởng lớn nhất, trả về JSON {\"questions\": [...]}.\n"
                  "REQUIREMENT: %s\nCÁC CHIỀU CÒN MƠ HỒ: %s" % (self.args.task, json.dumps(amb, ensure_ascii=False)))
        qs = (extract_json(self.backend.call("clarify", prompt, "pro")) or {}).get("questions", [])[:3]
        provided = load_json(self.args.answers) if self.args.answers else {}
        answers = []
        for i, q in enumerate(qs):
            a = provided.get(q)
            if a is None and not self.args.non_interactive and sys.stdin.isatty():
                a = input("[Làm rõ %d/%d] %s\n> " % (i + 1, len(qs), q)).strip()
            if a:
                answers.append("Q: %s\nA: %s" % (q, a))
            else:
                self.assumptions.append("Chưa được trả lời: %s (đi tiếp bằng giả định hợp lý, cần người dùng xác nhận)" % q)
        return "\n".join(answers)

    def make_spec(self, intake, clar):
        h = home()
        tmpl = (h / "templates" / "SPEC_TEMPLATE.md").read_text(encoding="utf-8")
        prompt = ((h / "roles" / "requirements.md").read_text(encoding="utf-8")
                  + "\n\nREQUIREMENT:\n%s\n\nKẾT QUẢ JEV:\n%s\n\nLÀM RÕ:\n%s\n\nGIẢ ĐỊNH TẠM:\n%s\n\nTEMPLATE:\n%s\n"
                  % (self.args.task, json.dumps(intake["decisions"], ensure_ascii=False), clar,
                     "\n".join(self.assumptions), tmpl))
        spec = self.backend.call("spec", prompt, "pro")
        (self.run_dir / "SPEC.md").write_text(spec, encoding="utf-8")
        acs = spec_acs(spec)
        if not acs:
            raise SystemExit("SPEC không có AC nào (AC-n). Dừng để tránh làm việc mơ hồ.")
        return spec, acs

    def make_plan(self, tier, spec):
        default = default_plan(tier)
        prompt = ("Đề xuất kế hoạch DAG cho SPEC sau, chỉ trả JSON theo schema .team/schemas/task.schema.json. "
                  "Chỉ dùng các role: %s.\nSPEC:\n%s\nKẾ HOẠCH MẶC ĐỊNH (tier %s): %s"
                  % (", ".join(self.roles), spec, tier, json.dumps(default)))
        out = self.backend.call("plan", prompt, "pro")
        proposed = extract_json(out) if out.strip().startswith(("[", "```")) else None
        with_roles = self.args.with_roles
        ok = isinstance(proposed, list) and valid_plan(proposed, self.roles, with_roles)
        plan = proposed if ok else default
        log("[PLAN] nguồn: %s | %d task" % ("main-agent" if ok else "mặc định theo tier", len(plan)))
        for r in with_roles:
            if r not in self.experimental:
                raise SystemExit("Role thử nghiệm không tồn tại: %s" % r)
            tid = "X-%s" % r
            ver = [t["id"] for t in plan if t["role"] == "verifier"]
            plan.append({"id": tid, "role": r, "mode": "experimental", "depends_on": ver})
            for t in plan:
                if t["role"] == "reviewer":
                    t["depends_on"] = list(dict.fromkeys(t["depends_on"] + [tid]))
        if not valid_plan(plan, self.roles, with_roles):
            raise SystemExit("Kế hoạch không hợp lệ")
        (self.run_dir / "plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
        return plan

    def run_task(self, task, spec, acs, feedback):
        role, rd, h = task["role"], self.role_def(task["role"]), home()
        tdir = self.run_dir / "tasks" / task["id"]
        tdir.mkdir(parents=True, exist_ok=True)
        deps = "\n".join("- %s (%s): %s" % (d, self.verdicts[d]["role"], self.verdicts[d]["summary"])
                         for d in task["depends_on"] if d in self.verdicts) or "(không có)"
        fb = "\n".join("- [%s] %s: %s" % (f.get("severity"), f.get("where", ""), f.get("detail"))
                       for f in feedback.get(task["id"], []))
        prompt = ((h / rd["prompt"]).read_text(encoding="utf-8")
                  + "\n\n---\nNHIỆM VỤ\nTask: %s | Role: %s | Mode: %s\nMục tiêu: %s\nWORKDIR: %s\n"
                  % (task["id"], role, task.get("mode", ""), task.get("goal", ""), self.workdir)
                  + "AC-IDS: %s\n\nSPEC:\n%s\n\nKẾT QUẢ TASK PHỤ THUỘC:\n%s\n\nPHẢN HỒI CẦN SỬA (rework):\n%s\n\n"
                  % (",".join(acs), spec, deps, fb or "(không có)")
                  + (h / "roles" / "_common.md").read_text(encoding="utf-8"))
        (tdir / "prompt.txt").write_text(prompt, encoding="utf-8")
        log("[RUN ] %s %s (%s, model=%s)" % (task["id"], role, task.get("mode", ""), rd["model"]))
        events.emit(self.workdir, "task_start", run=self.run_dir.name, task=task["id"], role=role, mode=task.get("mode", ""))
        out = self.backend.call("role", prompt, rd["model"], {"role": role, "task_id": task["id"], "ac_ids": acs})
        (tdir / "output.txt").write_text(out, encoding="utf-8")
        v = extract_json(out)
        if not isinstance(v, dict) or v.get("status") not in VALID_STATUS:
            v = {"role": role, "task_id": task["id"], "status": "fail",
                 "summary": "Không có verdict JSON hợp lệ (coi như thất bại)",
                 "findings": [{"severity": "blocker", "detail": "Thiếu/sai khối verdict JSON", "route_to": role}]}
        v["role"], v["task_id"] = v.get("role", role), task["id"]
        v.setdefault("summary", "")
        if v["status"] == "veto" and not rd.get("veto", False):
            v["status"] = "fail"
        (self.run_dir / "verdicts" / ("%s.json" % task["id"])).write_text(
            json.dumps(v, ensure_ascii=False, indent=2), encoding="utf-8")
        events.emit(self.workdir, "task_end", run=self.run_dir.name, task=task["id"], role=role, status=v["status"],
                    summary=v.get("summary", ""), evidence=v.get("evidence", []))
        return v

    def execute(self, plan, spec, acs, to_run, feedback):
        pending = set(to_run)
        while pending:
            ready = [t for t in plan if t["id"] in pending and all(d not in pending for d in t["depends_on"])]
            if not ready:
                raise SystemExit("Deadlock trong DAG")
            with ThreadPoolExecutor(max_workers=min(4, len(ready))) as ex:
                futs = {t["id"]: ex.submit(self.run_task, t, spec, acs, feedback) for t in ready}
                for tid, f in futs.items():
                    self.verdicts[tid] = f.result()
                    pending.discard(tid)

    def evaluate(self, tier, plan, acs):
        problems, feedback, rerun, by_role = [], {}, set(), {}
        for t in plan:
            by_role.setdefault(t["role"], []).append(t["id"])
        self.check_results = run_checks(self.workdir, tier, self.bcfg.get("timeout_seconds", 900))
        events.emit(self.workdir, "gate", run=self.run_dir.name, tier=tier, results={n: c["status"] for n, c in self.check_results.items()})
        failed = [n for n, c in self.check_results.items() if c["status"] == "fail"]
        unverified = [n for n, c in self.check_results.items() if c["status"] == "unverified"]
        veto = False
        for tid, v in self.verdicts.items():
            if v["status"] in ("fail", "veto", "needs_info"):
                veto = veto or v["status"] == "veto"
                problems.append("%s/%s: %s" % (tid, v["role"], v["status"]))
                rerun.add(tid)
                feedback.setdefault(tid, []).extend(v.get("findings", []))
                targets = {f.get("route_to") for f in v.get("findings", []) if f.get("route_to")}
                for role in ({t for t in targets if t in by_role} or {v["role"]}):
                    for rid in by_role[role]:
                        rerun.add(rid)
                        feedback.setdefault(rid, []).extend(
                            v.get("findings", []) or [{"severity": "major", "detail": v["summary"]}])
        if failed:
            problems.append("kiểm tra thất bại: " + ", ".join(failed))
            for rid in by_role.get("implementer", []):
                rerun.add(rid)
                feedback.setdefault(rid, []).append(
                    {"severity": "blocker", "where": "gate", "detail": "Lệnh kiểm tra thất bại: " + ", ".join(failed)})
        tr = trace_report(acs, self.verdicts, tuple(self.gates["trace"]["evidence_types"]))
        if self.gates["trace"]["require_evidence_per_ac"] and tr["missing"]:
            problems.append("AC chưa có bằng chứng: " + ", ".join(tr["missing"]))
            for rid in by_role.get("test-engineer", []) or by_role.get("implementer", []):
                rerun.add(rid)
                feedback.setdefault(rid, []).append(
                    {"severity": "major", "where": "traceability", "detail": "Thiếu bằng chứng cho " + ", ".join(tr["missing"])})
        needs_human = bool(unverified and not self.args.allow_unverified)
        if needs_human:
            problems.append("chưa kiểm chứng (thiếu lệnh): " + ", ".join(unverified))
        return {"problems": problems, "feedback": feedback, "rerun": rerun, "veto": veto,
                "covered": tr["covered"], "missing": tr["missing"], "needs_human": needs_human,
                "unverified": unverified}

    def report(self, tier, acs, plan, ev, rounds, ok, code):
        L = ["# REPORT", "", "- Kết quả: **%s** (exit %d)" % ("ĐẠT" if ok else "KHÔNG ĐẠT", code),
             "- Backend: `%s`%s" % (self.backend_name, "  (GIẢ LẬP: kết quả này KHÔNG phải do model thật tạo ra)"
                                    if self.backend_name == "mock" else ""),
             "- Mức rủi ro: `%s` | Số vòng sửa: %d" % (tier, rounds), "", "## Task",
             "| Task | Role | Mode | Status | Tóm tắt |", "|---|---|---|---|---|"]
        for t in plan:
            v = self.verdicts.get(t["id"], {})
            L.append("| %s | %s | %s | %s | %s |" % (t["id"], t["role"], t.get("mode", ""), v.get("status", "-"),
                                                     v.get("summary", "").replace("|", "/")))
        L += ["", "## Kiểm tra xác định (exit code)", "| Check | Kết quả |", "|---|---|"]
        for n, c in self.check_results.items():
            L.append("| %s | %s%s |" % (n, c["status"], (" - " + c["detail"]) if c.get("detail") else ""))
        L += ["", "## Truy vết AC -> bằng chứng", "| AC | Bằng chứng |", "|---|---|"]
        for a in acs:
            L.append("| %s | %s |" % (a, "; ".join(ev["covered"].get(a, [])) or "**CHƯA CÓ**"))
        L += ["", "## Giả định"] + (["- " + a for a in self.assumptions] or ["- (không)"])
        for v in self.verdicts.values():
            for a in v.get("assumptions", []):
                L.append("- [%s] %s" % (v["role"], a))
        L += ["", "## Vấn đề còn tồn tại"] + (["- " + p for p in ev["problems"]] or ["- (không)"])
        (self.run_dir / "REPORT.md").write_text("\n".join(L), encoding="utf-8")

    def run(self):
        log("=" * 64)
        log(" TEAM DEV | backend=%s | workdir=%s" % (self.backend_name, self.workdir))
        log(" Task: %s" % self.args.task)
        log("=" * 64)
        intake = jev_run(self.args.task, self.backend, self.args.mock_risk)
        tier = self.args.tier if self.args.tier != "auto" else (intake["tier"] or "standard")
        intake["tier"] = tier
        (self.run_dir / "jev.json").write_text(json.dumps(intake, ensure_ascii=False, indent=2), encoding="utf-8")
        log("[JEV ] tier=%s | mơ hồ: %s" % (tier, [a["dim"] for a in intake["ambiguous"]] or "không"))
        events.emit(self.workdir, "run_start", run=self.run_dir.name, task=self.args.task, tier=tier)
        spec, acs = self.make_spec(intake, self.clarify(intake))
        log("[SPEC] %d AC: %s" % (len(acs), ", ".join(acs)))
        plan = self.make_plan(tier, spec)
        if self.args.dry_run:
            log("[DRY ] Dừng trước khi giao việc. Xem %s" % self.run_dir)
            return 0
        feedback, rounds, to_run = {}, 0, {t["id"] for t in plan}
        max_rework = self.gates.get("max_rework", 2)
        while True:
            self.execute(plan, spec, acs, to_run, feedback)
            ev = self.evaluate(tier, plan, acs)
            if not ev["problems"]:
                ok, code = True, 0
                break
            if ev["needs_human"] and not ev["rerun"]:
                ok, code = False, 1
                log("[STOP] Cần người cấu hình lệnh kiểm tra: %s" % ev["unverified"])
                break
            if rounds >= max_rework or not ev["rerun"]:
                ok, code = False, (2 if ev["veto"] else 1)
                log("[STOP] Hết vòng sửa / không thể tự sửa -> cần người quyết")
                break
            rounds += 1
            to_run, feedback = descendants(plan, ev["rerun"]), ev["feedback"]
            log("[LOOP] Vòng sửa %d/%d: chạy lại %s" % (rounds, max_rework, sorted(to_run)))
            events.emit(self.workdir, "rework", run=self.run_dir.name, round=rounds, reset=sorted(to_run))
        events.emit(self.workdir, "run_end", run=self.run_dir.name, ok=ok, code=code)
        self.report(tier, acs, plan, ev, rounds, ok, code)
        log("[DONE] exit=%d | báo cáo: %s" % (code, self.run_dir / "REPORT.md"))
        return code
