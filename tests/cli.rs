//! Test tích hợp: chạy binary thật trên thư mục tạm. Không cần model, không cần mạng.
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpStream,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
};

static N: AtomicUsize = AtomicUsize::new(0);
fn tmp() -> PathBuf {
    let d = std::env::temp_dir().join(format!(
        "kakuin-t-{}-{}",
        std::process::id(),
        N.fetch_add(1, Ordering::SeqCst)
    ));
    fs::create_dir_all(&d).unwrap();
    d
}
fn k(args: &[&str], cwd: &Path) -> (i32, String) {
    let o = Command::new(env!("CARGO_BIN_EXE_kakuin"))
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    (
        o.status.code().unwrap_or(-1),
        format!(
            "{}{}",
            String::from_utf8_lossy(&o.stdout),
            String::from_utf8_lossy(&o.stderr)
        ),
    )
}
fn rd(p: &Path) -> String {
    fs::read_to_string(p).unwrap()
}
fn jr(p: &Path) -> Value {
    serde_json::from_str(&rd(p)).unwrap()
}
fn set_cmds(d: &Path, c: Value) {
    fs::create_dir_all(d.join(".team")).unwrap();
    fs::write(
        d.join(".team/project.json"),
        json!({"commands": c}).to_string(),
    )
    .unwrap();
}
fn pass_cmd() -> &'static str {
    if cfg!(windows) {
        "exit /b 0"
    } else {
        "true"
    }
}
fn fail_cmd() -> &'static str {
    if cfg!(windows) {
        "exit /b 1"
    } else {
        "false"
    }
}
fn ok_cmds() -> Value {
    let p = pass_cmd();
    json!({"build": p, "lint": p, "test": p, "coverage": p, "sast": p, "sca": p})
}
fn hook(d: &Path, src: &str, payload: Value) -> (i32, String) {
    let mut c = Command::new(env!("CARGO_BIN_EXE_kakuin"))
        .args(["hook", src])
        .current_dir(d)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    c.stdin
        .take()
        .unwrap()
        .write_all(payload.to_string().as_bytes())
        .unwrap();
    let o = c.wait_with_output().unwrap();
    (
        o.status.code().unwrap(),
        String::from_utf8_lossy(&o.stdout).into(),
    )
}
fn events(d: &Path) -> Vec<Value> {
    rd(&d.join(".team/events.ndjson"))
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

#[test]
fn claude_layout() {
    let d = tmp();
    assert_eq!(k(&["init", ".", "--ai", "claude"], &d).0, 0);
    for s in [
        "team-dev",
        "team-spec",
        "team-plan",
        "team-verify",
        "team-review",
    ] {
        assert!(
            rd(&d.join(format!(".claude/skills/{}/SKILL.md", s))).contains("user-invocable: true"),
            "{}",
            s
        );
    }
    assert!(
        rd(&d.join(".claude/agents/team-reviewer.md")).contains("tools: Read, Grep, Glob, Bash")
    );
    assert!(!rd(&d.join(".claude/agents/team-implementer.md")).contains("tools:"));
    assert!(rd(&d.join("CLAUDE.md")).contains("@AGENTS.md"));
    assert!(!d.join(".codex").exists());
    assert!(!rd(&d.join(".claude/skills/team-dev/SKILL.md")).contains("{{CLI}}"));
}

#[test]
fn codex_layout_and_antigravity() {
    let d = tmp();
    k(&["init", ".", "--ai", "codex"], &d);
    let n = fs::read_dir(d.join(".codex/agents")).unwrap().count();
    assert_eq!(n, 8);
    let rev = rd(&d.join(".codex/agents/team_reviewer.toml"));
    assert!(
        rev.contains("sandbox_mode = \"read-only\"")
            && rev.contains("name = \"team_reviewer\"")
            && rev.contains("developer_instructions = '''")
    );
    assert!(rd(&d.join(".codex/config.toml")).contains("max_depth = 1"));
    assert!(!rd(&d.join(".agents/skills/team-dev/SKILL.md")).contains("user-invocable"));
    let a = tmp();
    k(&["init", ".", "--ai", "antigravity"], &a);
    assert!(
        a.join(".agents/skills/team-verify/SKILL.md").exists()
            && !a.join(".claude").exists()
            && !a.join(".codex").exists()
    );
}

#[test]
fn idempotent_conflict_and_force() {
    let d = tmp();
    k(&["init", ".", "--ai", "claude,codex"], &d);
    let (c, out) = k(&["init", ".", "--ai", "claude,codex"], &d);
    assert!(c == 0 && !out.contains("conflict"), "{}", out);
    let f = d.join(".claude/skills/team-dev/SKILL.md");
    fs::write(&f, rd(&f) + "\nSỬA CỦA NGƯỜI DÙNG\n").unwrap();
    assert!(k(&["init", ".", "--ai", "claude"], &d)
        .1
        .contains("conflict"));
    assert!(
        rd(&f).contains("SỬA CỦA NGƯỜI DÙNG")
            && d.join(".claude/skills/team-dev/SKILL.md.proposed").exists()
    );
    k(&["init", ".", "--ai", "claude", "--force"], &d);
    assert!(!rd(&f).contains("SỬA CỦA NGƯỜI DÙNG"));
}

#[test]
fn user_files_preserved() {
    let d = tmp();
    fs::write(d.join("AGENTS.md"), "# Quy tắc của tôi\n- dùng tab\n").unwrap();
    fs::create_dir_all(d.join(".codex")).unwrap();
    fs::write(d.join(".codex/config.toml"), "[agents]\nmax_threads = 2\n").unwrap();
    for _ in 0..2 {
        k(&["init", ".", "--ai", "codex"], &d);
    }
    let s = rd(&d.join("AGENTS.md"));
    assert!(s.contains("# Quy tắc của tôi") && s.matches("kakuin:begin").count() == 1);
    assert!(
        rd(&d.join(".codex/config.toml")).contains("max_threads = 2")
            && !rd(&d.join(".codex/config.toml")).contains("kakuin:begin")
    );
    // project.json không bao giờ bị ghi đè
    fs::write(
        d.join(".team/project.json"),
        json!({"commands": {"test": "mine"}}).to_string(),
    )
    .unwrap();
    k(&["init", ".", "--ai", "codex", "--force"], &d);
    assert_eq!(
        jr(&d.join(".team/project.json"))["commands"]["test"],
        "mine"
    );
}

#[test]
fn detect_commands_and_dry_run() {
    let d = tmp();
    fs::write(
        d.join("package.json"),
        json!({"scripts": {"test": "jest", "build": "tsc"}}).to_string(),
    )
    .unwrap();
    k(&["init", ".", "--ai", "generic"], &d);
    assert_eq!(
        jr(&d.join(".team/project.json"))["commands"]["test"],
        "npm test"
    );
    let e = tmp();
    assert_eq!(k(&["init", ".", "--ai", "all", "--dry-run"], &e).0, 0);
    assert_eq!(fs::read_dir(&e).unwrap().count(), 0);
}

#[test]
fn doctor_after_init() {
    let d = tmp();
    k(&["init", ".", "--ai", "all"], &d);
    set_cmds(&d, ok_cmds());
    let (c, out) = k(&["doctor", "."], &d);
    assert_eq!(c, 0, "{}", out);
}

#[test]
fn gate_outcomes() {
    let d = tmp();
    set_cmds(&d, ok_cmds());
    assert_eq!(k(&["gate", "--tier", "standard"], &d).0, 0);
    let mut c = ok_cmds();
    c["test"] = json!(fail_cmd());
    set_cmds(&d, c);
    assert_eq!(k(&["gate", "--tier", "standard"], &d).0, 1);
    set_cmds(&d, json!({}));
    let (code, out) = k(&["gate", "--tier", "standard"], &d);
    assert!(code == 1 && out.contains("CHƯA KIỂM CHỨNG"));
    assert_eq!(k(&["gate", "--tier", "low", "--allow-unverified"], &d).0, 0);
    assert_eq!(k(&["gate", "--tier", "nope"], &d).0, 2);
    assert!(events(&d).iter().any(|e| e["type"] == "gate"));
}

fn verdict(d: &Path, id: &str, role: &str, status: &str, acs: &[&str], et: &str) {
    fs::create_dir_all(d.join("v")).unwrap();
    let ev: Vec<Value> = acs
        .iter()
        .map(|a| json!({"ac": a, "type": et, "ref": "t"}))
        .collect();
    fs::write(
        d.join(format!("v/{}.json", id)),
        json!({"role": role, "task_id": id, "status": status, "summary": "x", "evidence": ev})
            .to_string(),
    )
    .unwrap();
}
#[test]
fn trace_outcomes() {
    let d = tmp();
    fs::write(d.join("SPEC.md"), "- **AC-1:** a\n- **AC-2:** b\n").unwrap();
    let run = |d: &Path| k(&["trace", "--spec", "SPEC.md", "--verdicts", "v"], d).0;
    verdict(&d, "T1", "verifier", "pass", &["AC-1"], "test");
    assert_eq!(run(&d), 1);
    verdict(&d, "T2", "test-engineer", "pass", &["AC-2"], "test");
    assert_eq!(run(&d), 0);
    verdict(&d, "T3", "reviewer", "veto", &[], "test");
    assert_eq!(run(&d), 2);
    verdict(&d, "T3", "reviewer", "pass", &[], "test");
    verdict(&d, "T4", "verifier", "pass", &["AC-1"], "review");
    assert_eq!(run(&d), 0);
    verdict(&d, "T5", "implementer", "veto", &[], "test"); // implementer không có quyền veto -> fail
    assert_eq!(run(&d), 1);
    fs::remove_file(d.join("v/T5.json")).unwrap();
    verdict(&d, "T1", "verifier", "fail", &["AC-1"], "test"); // verdict fail không cho bằng chứng
    assert_eq!(run(&d), 1);
    fs::write(d.join("v/T9.json"), r#"{"role":"verifier"}"#).unwrap();
    assert_eq!(run(&d), 1);
}

#[test]
fn plan_jev_event_newrun() {
    let d = tmp();
    let (c, out) = k(&["plan", "--tier", "high"], &d);
    assert!(
        c == 0
            && out.contains("Đợt 2 (song song)")
            && out.contains("reviewer, security, sre-release"),
        "{}",
        out
    );
    let j: Value =
        serde_json::from_str(&k(&["jev", "--task", "Thêm đăng nhập bằng mật khẩu"], &d).1).unwrap();
    assert_eq!(j["tier"], "high");
    assert!(!j["handoff"].as_array().unwrap().is_empty());
    assert_eq!(
        k(
            &[
                "event", "--type", "task_end", "--task", "T1", "--role", "reviewer", "--status",
                "veto"
            ],
            &d
        )
        .0,
        0
    );
    assert_eq!(events(&d)[0]["status"], "veto");
    let (_, run) = k(&["new-run"], &d);
    assert!(d.join(run.trim()).join("verdicts").is_dir());
}

#[test]
fn hook_claude_and_never_fails() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let mut c = Command::new(env!("CARGO_BIN_EXE_kakuin"))
        .args(["hook", "claude"])
        .current_dir(&d)
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    c.stdin
        .take()
        .unwrap()
        .write_all(b"khong phai json")
        .unwrap();
    assert_eq!(c.wait().unwrap().code(), Some(0));
    hook(
        &d,
        "claude",
        json!({"hook_event_name": "SubagentStart", "agent_type": "team-implementer", "agent_id": "a1"}),
    );
    hook(
        &d,
        "claude",
        json!({"hook_event_name": "PreToolUse", "agent_type": "team-implementer", "agent_id": "a1", "tool_name": "Edit", "tool_input": {"file_path": "src/app.py"}}),
    );
    hook(
        &d,
        "claude",
        json!({"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "npm test"}}),
    );
    hook(
        &d,
        "claude",
        json!({"hook_event_name": "Notification", "message": "cần duyệt"}),
    );
    let e = events(&d);
    let ty: Vec<&str> = e.iter().map(|x| x["type"].as_str().unwrap()).collect();
    assert_eq!(ty, ["agent_start", "tool", "tool", "notify"]);
    assert_eq!(
        (
            e[0]["role"].as_str(),
            e[1]["role"].as_str(),
            e[1]["detail"].as_str(),
            e[2]["role"].as_str()
        ),
        (
            Some("implementer"),
            Some("implementer"),
            Some("src/app.py"),
            Some("main")
        )
    );
}

#[test]
fn hook_antigravity_role_cache() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let base = json!({"conversationId": "c1", "rootConversationId": "r1", "hookEventName": "PreToolUse", "toolCall": {"name": "run_command", "args": {"CommandLine": "npm test"}}});
    let mut first = base.clone();
    first["lastUserInput"] = json!("# Role: reviewer (có quyền veto)\n...");
    let (code, out) = hook(&d, "antigravity", first);
    assert!(code == 0 && out == "{}");
    hook(&d, "antigravity", base);
    hook(
        &d,
        "antigravity",
        json!({"conversationId": "r1", "hookEventName": "PreToolUse", "toolCall": {"name": "invoke_subagent", "args": {"Subagents": [{"TypeName": "team-architect", "Prompt": "x"}]}}}),
    );
    let got: Vec<(String, String)> = events(&d)
        .iter()
        .map(|x| {
            (
                x["type"].as_str().unwrap().into(),
                x["role"].as_str().unwrap().into(),
            )
        })
        .collect();
    let want: Vec<(String, String)> = [
        ("tool", "reviewer"),
        ("tool", "reviewer"),
        ("agent_start", "architect"),
        ("tool", "main"),
    ]
    .iter()
    .map(|(a, b)| (a.to_string(), b.to_string()))
    .collect();
    assert_eq!(got, want);
}

#[test]
fn hooks_install_uninstall_preserve_config() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    fs::create_dir_all(d.join(".claude")).unwrap();
    fs::write(d.join(".claude/settings.local.json"), json!({"model": "x", "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}}).to_string()).unwrap();
    fs::write(
        d.join(".agents/hooks.json"),
        json!({"mine": {"Stop": [{"command": "echo hi"}]}}).to_string(),
    )
    .unwrap();
    for _ in 0..2 {
        assert_eq!(k(&["hooks", "install"], &d).0, 0);
    }
    let c = jr(&d.join(".claude/settings.local.json"));
    assert!(
        c["hooks"]["Stop"].as_array().unwrap().len() == 2
            && c["hooks"]["PreToolUse"].as_array().unwrap().len() == 1
            && c["model"] == "x"
    );
    let a = jr(&d.join(".agents/hooks.json"));
    assert!(a.get("mine").is_some() && a["kakuin"].get("PreToolUse").is_some());
    assert!(fs::read_dir(d.join(".claude"))
        .unwrap()
        .flatten()
        .any(|e| e.file_name().to_string_lossy().contains(".bak-")));
    assert!(k(&["hooks", "status"], &d).1.contains("ĐÃ CÀI"));
    k(&["hooks", "uninstall"], &d);
    assert_eq!(
        jr(&d.join(".claude/settings.local.json"))["hooks"],
        json!({"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]})
    );
    assert_eq!(
        jr(&d.join(".agents/hooks.json"))
            .as_object()
            .unwrap()
            .keys()
            .collect::<Vec<_>>(),
        ["mine"]
    );
}

struct Kill(std::process::Child);
impl Drop for Kill {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn get_raw(port: u16, path: &str, host: &str) -> (u16, String, Vec<u8>) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        s,
        "GET {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n",
        path, host
    )
    .unwrap();
    let mut r = Vec::new();
    s.read_to_end(&mut r).unwrap();
    let split = r
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .unwrap_or(r.len());
    let head = String::from_utf8_lossy(&r[..split]).to_string();
    let code: u16 = head[9..12].parse().unwrap();
    let body = if split + 4 <= r.len() {
        r[split + 4..].to_vec()
    } else {
        Vec::new()
    };
    (code, head, body)
}
fn get(port: u16, path: &str, host: &str) -> (u16, String) {
    let (code, _, body) = get_raw(port, path, host);
    (code, String::from_utf8_lossy(&body).to_string())
}
fn post(port: u16, path: &str, host: &str, headers: &[(&str, &str)], body: &str) -> (u16, String) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let mut req = format!(
        "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
        path,
        host,
        body.len()
    );
    for (k, v) in headers {
        req.push_str(&format!("{}: {}\r\n", k, v));
    }
    req.push_str("\r\n");
    req.push_str(body);
    s.write_all(req.as_bytes()).unwrap();
    let mut r = String::new();
    s.read_to_string(&mut r).unwrap();
    (
        r[9..12].parse().unwrap(),
        r.split("\r\n\r\n").nth(1).unwrap_or("").to_string(),
    )
}
#[test]
fn ui_server_api_and_host_guard() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let run = d.join(".team/runs/r1");
    fs::create_dir_all(run.join("verdicts")).unwrap();
    fs::write(run.join("SPEC.md"), "- **AC-1:** a\n").unwrap();
    fs::write(
        run.join("verdicts/T1.json"),
        json!({"role": "implementer", "task_id": "T1", "status": "pass", "summary": "x"})
            .to_string(),
    )
    .unwrap();
    k(&["event", "--type", "run_start", "--run", "r1"], &d);
    let mut child = Kill(
        Command::new(env!("CARGO_BIN_EXE_kakuin"))
            .args(["ui", "--port", "0", "--no-open"])
            .current_dir(&d)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(child.0.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let port: u16 = line
        .split("127.0.0.1:")
        .nth(1)
        .unwrap()
        .split('/')
        .next()
        .unwrap()
        .parse()
        .unwrap();
    let host = format!("127.0.0.1:{}", port);
    let (c, body) = get(port, "/api/state", &host);
    let st: Value = serde_json::from_str(&body).unwrap();
    assert!(
        c == 200
            && st["run"] == "r1"
            && st["acs"] == json!(["AC-1"])
            && st["verdicts"]["T1"]["status"] == "pass"
    );
    let (_, body) = get(port, "/api/events?since=0", &host);
    let ev: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(ev["events"][0]["type"], "run_start");
    assert_eq!(get(port, "/api/state", "evil.example").0, 403); // chặn DNS rebinding
    let (c, h, _) = get_raw(port, "/", &host);
    assert!(c == 200 && h.contains("text/html"), "{}", h);
    let (c, h, _) = get_raw(port, "/office/", &host);
    assert!(c == 200 && h.contains("text/html"), "{}", h);
    let (c, h, b) = get_raw(port, "/hero/sunset.jpg", &host);
    assert!(
        c == 200 && h.contains("image/jpeg") && !b.is_empty(),
        "{}",
        h
    );
}

#[test]
fn ui_server_interactive_post_endpoints_and_csrf_guard() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    set_cmds(&d, ok_cmds());
    let mut child = Kill(
        Command::new(env!("CARGO_BIN_EXE_kakuin"))
            .args(["ui", "--port", "0", "--no-open"])
            .current_dir(&d)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(child.0.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let port: u16 = line
        .split("127.0.0.1:")
        .nth(1)
        .unwrap()
        .split('/')
        .next()
        .unwrap()
        .parse()
        .unwrap();
    let host = format!("127.0.0.1:{}", port);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    // Thiếu header X-Kakuin-UI hoặc Origin ngoài loopback phải bị chặn 403
    assert_eq!(
        post(port, "/api/runs", &host, &[], r#"{"task":"them login"}"#).0,
        403
    );
    assert_eq!(
        post(
            port,
            "/api/runs",
            &host,
            &[("X-Kakuin-UI", "1"), ("Origin", "https://evil.example")],
            r#"{"task":"them login"}"#
        )
        .0,
        403
    );

    // Tạo run mới qua POST /api/runs (tự phân loại JEV tier = high do "đăng nhập mật khẩu")
    let (c, body) = post(
        port,
        "/api/runs",
        &host,
        &hdr,
        r#"{"task":"Thêm đăng nhập bằng mật khẩu"}"#,
    );
    assert_eq!(c, 200, "{}", body);
    let created: Value = serde_json::from_str(&body).unwrap();
    let run_id = created["run"].as_str().unwrap().to_string();
    assert_eq!(created["tier"], "high");
    assert!(d
        .join(".team/runs")
        .join(&run_id)
        .join("plan.json")
        .exists());
    assert!(d.join(".team/runs").join(&run_id).join("jev.json").exists());

    // Chạy gate thật qua POST /api/gate
    let (c, body) = post(port, "/api/gate", &host, &hdr, r#"{"tier":"standard"}"#);
    assert_eq!(c, 200, "{}", body);
    let gate_res: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(gate_res["ok"], true);
    assert_eq!(gate_res["results"]["test"]["status"], "pass");

    // Tạo SPEC + verdict rồi chạy POST /api/trace
    let run_dir = d.join(".team/runs").join(&run_id);
    fs::write(run_dir.join("SPEC.md"), "- **AC-1:** login ok\n").unwrap();
    fs::write(
        run_dir.join("verdicts/T6.json"),
        json!({
            "role": "verifier",
            "task_id": "T6",
            "status": "pass",
            "summary": "verified",
            "evidence": [{"ac": "AC-1", "type": "test", "ref": "tests/auth.rs"}]
        })
        .to_string(),
    )
    .unwrap();
    let (c, body) = post(
        port,
        "/api/trace",
        &host,
        &hdr,
        &json!({"run": run_id}).to_string(),
    );
    assert_eq!(c, 200, "{}", body);
    let tr: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(tr["ok"], true);
    assert_eq!(tr["missing"], json!([]));

    // Gửi tin nhắn / phản hồi chỉ đạo qua POST /api/message
    let (c, body) = post(
        port,
        "/api/message",
        &host,
        &hdr,
        &json!({"role": "security", "text": "Ưu tiên kiểm tra JWT expiry", "kind": "directive", "run": run_id}).to_string(),
    );
    assert_eq!(c, 200, "{}", body);
    assert!(rd(&run_dir.join("INBOX.md")).contains("Ưu tiên kiểm tra JWT expiry"));
    assert!(events(&d)
        .iter()
        .any(|e| e["type"] == "user_message" && e["role"] == "security"));

    // State trả thêm spec, trace, project_cmds
    let (c, body) = get(port, &format!("/api/state?run={}", run_id), &host);
    assert_eq!(c, 200);
    let st: Value = serde_json::from_str(&body).unwrap();
    assert!(st["spec"].as_str().unwrap().contains("AC-1"));
    assert_eq!(st["trace"]["ok"], true);
    assert!(st["project_cmds"]
        .as_array()
        .unwrap()
        .iter()
        .any(|x| x == "test"));
}
