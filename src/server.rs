//! Máy chủ cục bộ (127.0.0.1): giao diện Next.js nhúng sẵn + API tương tác 2 chiều. Chỉ dùng std.
use crate::{engine, util::*};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 64 * 1024;

struct GateBusyGuard(Arc<AtomicBool>);
impl Drop for GateBusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn safe_run_id(r: &str) -> bool {
    !r.is_empty() && !r.contains("..") && !r.contains('/') && !r.contains('\\')
}

fn list_runs(w: &Path) -> Vec<String> {
    let t = team(w).join("runs");
    let mut runs: Vec<String> = fs::read_dir(&t)
        .map(|r| {
            r.flatten()
                .filter(|e| e.path().is_dir())
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect()
        })
        .unwrap_or_default();
    runs.sort();
    runs
}

fn state(w: &Path, run: Option<String>) -> Value {
    let t = team(w).join("runs");
    let runs = list_runs(w);
    let run = run
        .filter(|r| safe_run_id(r) && runs.contains(r))
        .or_else(|| runs.last().cloned());
    let (mut tier, mut plan, mut jev, mut acs, mut report, mut spec, mut trace, mut verdicts) = (
        Value::Null,
        Value::Null,
        Value::Null,
        json!([]),
        Value::Null,
        Value::Null,
        Value::Null,
        serde_json::Map::new(),
    );
    if let Some(r) = &run {
        let d = t.join(r);
        jev = read_json(&d.join("jev.json")).unwrap_or(Value::Null);
        tier = jev["tier"].clone();
        plan = read_json(&d.join("plan.json")).unwrap_or(Value::Null);
        if let Ok(rd) = fs::read_dir(d.join("verdicts")) {
            let mut fs_: Vec<PathBuf> = rd
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().map(|e| e == "json").unwrap_or(false))
                .collect();
            fs_.sort();
            for f in fs_ {
                verdicts.insert(
                    f.file_stem().unwrap().to_string_lossy().to_string(),
                    read_json(&f).unwrap_or(Value::Null),
                );
            }
        }
        let spec_path = d.join("SPEC.md");
        if let Ok(s) = fs::read_to_string(&spec_path) {
            acs = json!(spec_acs(&s));
            spec = Value::from(s);
            let (_, tr) = engine::eval_trace(w, &spec_path, &d.join("verdicts"));
            trace = tr;
        }
        report = fs::read_to_string(d.join("REPORT.md"))
            .map(Value::from)
            .unwrap_or(Value::Null);
    }
    if plan.is_null() {
        if tier.is_null() {
            tier = json!("standard");
        }
        plan = engine::default_plan(w, tier.as_str().unwrap_or("standard"));
    }
    let mut project_cmds: Vec<String> = read_json(&team(w).join("project.json"))
        .and_then(|v| v["commands"].as_object().cloned())
        .map(|m| {
            m.into_iter()
                .filter_map(|(k, v)| v.as_str().filter(|s| !s.trim().is_empty()).map(|_| k))
                .collect()
        })
        .unwrap_or_default();
    project_cmds.sort();

    json!({
        "runs": runs,
        "run": run,
        "tier": tier,
        "plan": plan,
        "verdicts": verdicts,
        "acs": acs,
        "jev": jev,
        "gate": read_json(&team(w).join("last-gate.json")),
        "report": report,
        "spec": spec,
        "trace": trace,
        "project_cmds": project_cmds,
    })
}

fn ctype(p: &str) -> &'static str {
    match p.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "application/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "txt" => "text/plain",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "map" => "application/json",
        _ => "application/octet-stream",
    }
}

fn reply(s: &mut TcpStream, code: u16, ct: &str, body: &[u8]) {
    let _ = write!(
        s,
        "HTTP/1.1 {} X\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        code,
        ct,
        body.len()
    );
    let _ = s.write_all(body);
}

fn reply_json(s: &mut TcpStream, code: u16, val: &Value) {
    reply(s, code, "application/json", val.to_string().as_bytes());
}

fn query(q: &str, k: &str) -> Option<String> {
    q.split('&').find_map(|kv| {
        kv.split_once('=')
            .filter(|(a, _)| *a == k)
            .map(|(_, v)| v.to_string())
    })
}

fn header_val<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

fn is_loopback_origin(origin: &str) -> bool {
    let rest = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"));
    let Some(rest) = rest else {
        return false;
    };
    let host_port = rest.split('/').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("");
    host == "127.0.0.1" || host == "localhost"
}

struct HttpRequest {
    method: String,
    target: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

fn read_http(s: &mut TcpStream) -> Option<HttpRequest> {
    let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(3)));
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 2048];
    let header_end = loop {
        if let Some(pos) = buf.windows(4).position(|x| x == b"\r\n\r\n") {
            break pos;
        }
        if buf.len() >= MAX_HEADER_BYTES {
            return None;
        }
        match s.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    };
    let head_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head_str.lines();
    let first = lines.next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/").to_string();
    let mut headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
    }
    let content_len: usize = header_val(&headers, "content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0)
        .min(MAX_BODY_BYTES);
    let mut body = buf[(header_end + 4)..].to_vec();
    while body.len() < content_len {
        let want = (content_len - body.len()).min(chunk.len());
        match s.read(&mut chunk[..want]) {
            Ok(0) | Err(_) => break,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    body.truncate(content_len);
    Some(HttpRequest {
        method,
        target,
        headers,
        body,
    })
}

fn handle_post(
    s: &mut TcpStream,
    w: &Path,
    path: &str,
    headers: &[(String, String)],
    body: &[u8],
    gate_busy: &Arc<AtomicBool>,
) {
    // Chống CSRF: bắt buộc header tùy chỉnh X-Kakuin-UI: 1 và Origin (nếu có) phải là loopback.
    if header_val(headers, "x-kakuin-ui") != Some("1") {
        return reply_json(s, 403, &json!({"error": "missing X-Kakuin-UI header"}));
    }
    if let Some(origin) = header_val(headers, "origin") {
        if !is_loopback_origin(origin) {
            return reply_json(s, 403, &json!({"error": "forbidden origin"}));
        }
    }
    let payload: Value = if body.is_empty() {
        json!({})
    } else {
        match serde_json::from_slice(body) {
            Ok(v) => v,
            Err(_) => return reply_json(s, 400, &json!({"error": "JSON không hợp lệ"})),
        }
    };

    match path {
        "/api/runs" => {
            let task = payload["task"].as_str().unwrap_or("").trim();
            if task.is_empty() {
                return reply_json(s, 400, &json!({"error": "Thiếu mô tả yêu cầu (task)"}));
            }
            let task: String = task.chars().take(2000).collect();
            let mut jev = engine::eval_jev(w, &task);
            let req_tier = payload["tier"]
                .as_str()
                .filter(|t| matches!(*t, "low" | "standard" | "high"));
            let tier = req_tier
                .or_else(|| {
                    jev["tier"]
                        .as_str()
                        .filter(|t| matches!(*t, "low" | "standard" | "high"))
                })
                .unwrap_or("standard")
                .to_string();
            if let Some(obj) = jev.as_object_mut() {
                obj.insert("task".into(), json!(task));
                obj.insert("tier".into(), json!(tier));
            }
            let plan = engine::default_plan(w, &tier);
            let mut run_id = stamp();
            let runs_root = team(w).join("runs");
            if runs_root.join(&run_id).exists() {
                let mut n = 1u32;
                while runs_root.join(format!("{}-{}", run_id, n)).exists() {
                    n += 1;
                }
                run_id = format!("{}-{}", run_id, n);
            }
            let run_dir = runs_root.join(&run_id);
            if let Err(e) = fs::create_dir_all(run_dir.join("verdicts")) {
                return reply_json(s, 500, &json!({"error": e.to_string()}));
            }
            let _ = write(&run_dir.join("jev.json"), &pretty(&jev));
            let _ = write(&run_dir.join("plan.json"), &pretty(&plan));
            emit(
                w,
                "run_start",
                json!({"run": run_id, "task": task, "tier": tier}),
            );
            reply_json(
                s,
                200,
                &json!({
                    "run": run_id,
                    "tier": tier,
                    "jev": jev,
                    "plan": plan,
                    "command": format!("/team-dev {}", task),
                }),
            );
        }
        "/api/gate" => {
            let tier = payload["tier"].as_str().unwrap_or("standard");
            let allow_unverified = payload["allow_unverified"].as_bool().unwrap_or(false);
            if gate_busy
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
            {
                return reply_json(
                    s,
                    409,
                    &json!({"error": "Đang chạy gate, vui lòng đợi hoàn tất."}),
                );
            }
            let _guard = GateBusyGuard(gate_busy.clone());
            match engine::eval_gate(w, tier, allow_unverified) {
                Ok((_, val)) => reply_json(s, 200, &val),
                Err(msg) => reply_json(s, 400, &json!({"error": msg})),
            }
        }
        "/api/trace" => {
            let runs = list_runs(w);
            let run_id = payload["run"]
                .as_str()
                .map(String::from)
                .or_else(|| runs.last().cloned());
            let Some(run_id) = run_id else {
                return reply_json(s, 404, &json!({"error": "Chưa có run nào để trace."}));
            };
            if !safe_run_id(&run_id) {
                return reply_json(s, 400, &json!({"error": "Mã run không hợp lệ."}));
            }
            let run_dir = team(w).join("runs").join(&run_id);
            if !run_dir.is_dir() {
                return reply_json(s, 404, &json!({"error": "Không tìm thấy thư mục run."}));
            }
            let (_, mut val) =
                engine::eval_trace(w, &run_dir.join("SPEC.md"), &run_dir.join("verdicts"));
            if let Some(obj) = val.as_object_mut() {
                obj.insert("run".into(), json!(run_id));
            }
            emit(
                w,
                "trace",
                json!({
                    "run": run_id,
                    "ok": val["ok"],
                    "missing": val["missing"],
                    "vetoed": val["vetoed"],
                }),
            );
            reply_json(s, 200, &val);
        }
        "/api/message" => {
            let text = payload["text"].as_str().unwrap_or("").trim();
            if text.is_empty() {
                return reply_json(s, 400, &json!({"error": "Nội dung tin nhắn đang trống."}));
            }
            let text: String = text.chars().take(1000).collect();
            let role = payload["role"].as_str().unwrap_or("main").trim();
            let role = if role.is_empty()
                || role.len() > 40
                || !role
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                "main"
            } else {
                role
            };
            let kind = match payload["kind"].as_str().unwrap_or("directive") {
                "reply" => "reply",
                "note" => "note",
                _ => "directive",
            };
            let run_opt = payload["run"]
                .as_str()
                .filter(|r| safe_run_id(r) && team(w).join("runs").join(r).is_dir())
                .map(String::from);
            let (inbox_path, inbox_rel) = match &run_opt {
                Some(r) => (
                    team(w).join("runs").join(r).join("INBOX.md"),
                    format!(".team/runs/{}/INBOX.md", r),
                ),
                None => (team(w).join("INBOX.md"), ".team/INBOX.md".into()),
            };
            if let Some(parent) = inbox_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(mut f) = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&inbox_path)
            {
                let _ = writeln!(f, "- [{}] ({} -> @{}) {}", stamp(), kind, role, text);
            }
            emit(
                w,
                "user_message",
                json!({
                    "role": role,
                    "text": text,
                    "kind": kind,
                    "run": run_opt,
                    "inbox": inbox_rel,
                }),
            );
            reply_json(
                s,
                200,
                &json!({"ok": true, "role": role, "text": text, "kind": kind, "inbox": inbox_rel}),
            );
        }
        _ => reply_json(s, 404, &json!({"error": "not found"})),
    }
}

fn handle(mut s: TcpStream, w: Arc<PathBuf>, port: u16, gate_busy: Arc<AtomicBool>) {
    let Some(HttpRequest {
        method,
        target,
        headers,
        body,
    }) = read_http(&mut s)
    else {
        return;
    };
    // chặn DNS rebinding: chỉ nhận Host là loopback
    let host = header_val(&headers, "host").unwrap_or("");
    if host != format!("127.0.0.1:{}", port) && host != format!("localhost:{}", port) {
        return reply(&mut s, 403, "text/plain", b"forbidden");
    }
    let (path, q) = target.split_once('?').unwrap_or((target.as_str(), ""));
    match method.as_str() {
        "POST" => handle_post(&mut s, &w, path, &headers, &body, &gate_busy),
        "GET" => match path {
            "/api/state" => reply_json(&mut s, 200, &state(&w, query(q, "run"))),
            "/api/events" => {
                let (ev, next) = events_read(
                    &w,
                    query(q, "since").and_then(|v| v.parse().ok()).unwrap_or(0),
                );
                reply_json(&mut s, 200, &json!({"events": ev, "next": next}));
            }
            _ => {
                let rel = path.trim_start_matches('/');
                let rel = if rel.is_empty() {
                    "index.html".to_string()
                } else {
                    rel.trim_end_matches('/').to_string()
                };
                let hit = [
                    rel.clone(),
                    format!("{}/index.html", rel),
                    format!("{}.html", rel),
                ]
                .into_iter()
                .find_map(|c| {
                    WEB.iter()
                        .find(|(n, _)| *n == c.as_str())
                        .map(|(n, b)| (*n, *b))
                });
                match hit {
                    Some((n, b)) if !rel.contains("..") => reply(&mut s, 200, ctype(n), b),
                    _ if WEB.is_empty() => reply(
                        &mut s,
                        200,
                        "text/plain; charset=utf-8",
                        "Giao diện chưa được nhúng: chạy `npm run build` trong site/ rồi `cargo build`.\nAPI vẫn dùng được: /api/state, /api/events".as_bytes(),
                    ),
                    _ => reply(&mut s, 404, "text/plain", b"not found"),
                }
            }
        },
        _ => reply(&mut s, 405, "text/plain", b"method not allowed"),
    }
}

pub fn serve(w: &Path, host: &str, port: u16, open: bool) -> i32 {
    let l = match TcpListener::bind((host, port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Không mở được cổng {}: {}", port, e);
            return 1;
        }
    };
    let port = l.local_addr().unwrap().port();
    let display_host = if host == "0.0.0.0" { "127.0.0.1" } else { host };
    let url = format!("http://{}:{}/", display_host, port);
    println!("Kakuin UI: {} (Ctrl+C để dừng)", url);
    let _ = std::io::stdout().flush();
    if open {
        let _ = if cfg!(target_os = "macos") {
            std::process::Command::new("open").arg(&url).spawn()
        } else if cfg!(windows) {
            std::process::Command::new("cmd")
                .args(["/C", "start", &url])
                .spawn()
        } else {
            std::process::Command::new("xdg-open").arg(&url).spawn()
        };
    }
    let w = Arc::new(w.to_path_buf());
    let gate_busy = Arc::new(AtomicBool::new(false));
    for c in l.incoming().flatten() {
        let w = w.clone();
        let gate_busy = gate_busy.clone();
        thread::spawn(move || handle(c, w, port, gate_busy));
    }
    0
}
