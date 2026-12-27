#![allow(dead_code)]
//! Shared test harness for Kakuin Rust integration test binaries.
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

pub fn tmp() -> PathBuf {
    let d = std::env::temp_dir().join(format!(
        "kakuin-t-{}-{}",
        std::process::id(),
        N.fetch_add(1, Ordering::SeqCst)
    ));
    fs::create_dir_all(&d).unwrap();
    d
}

pub fn k(args: &[&str], cwd: &Path) -> (i32, String) {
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

pub fn rd(p: &Path) -> String {
    fs::read_to_string(p).unwrap()
}

pub fn jr(p: &Path) -> Value {
    serde_json::from_str(&rd(p)).unwrap()
}

pub fn set_cmds(d: &Path, c: Value) {
    fs::create_dir_all(d.join(".team")).unwrap();
    fs::write(
        d.join(".team/project.json"),
        json!({"commands": c}).to_string(),
    )
    .unwrap();
}

pub fn pass_cmd() -> &'static str {
    if cfg!(windows) {
        "exit /b 0"
    } else {
        "true"
    }
}

pub fn fail_cmd() -> &'static str {
    if cfg!(windows) {
        "exit /b 1"
    } else {
        "false"
    }
}

pub fn ok_cmds() -> Value {
    let p = pass_cmd();
    json!({"build": p, "lint": p, "test": p, "coverage": p, "sast": p, "sca": p})
}

pub fn hook(d: &Path, src: &str, payload: Value) -> (i32, String) {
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
        o.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&o.stdout).into(),
    )
}

pub fn events(d: &Path) -> Vec<Value> {
    rd(&d.join(".team/events.ndjson"))
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

pub struct Kill(pub std::process::Child);
impl Drop for Kill {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub fn spawn_ui(d: &Path) -> (Kill, u16, String) {
    let mut child = Kill(
        Command::new(env!("CARGO_BIN_EXE_kakuin"))
            .args(["ui", "--port", "0", "--no-open"])
            .current_dir(d)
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
    (child, port, format!("127.0.0.1:{}", port))
}

pub fn get_with_headers(
    port: u16,
    path: &str,
    host: &str,
    headers: &[(&str, &str)],
) -> (u16, String, Vec<u8>) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let mut req = format!(
        "GET {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n",
        path, host
    );
    for (k, v) in headers {
        req.push_str(&format!("{}: {}\r\n", k, v));
    }
    req.push_str("\r\n");
    s.write_all(req.as_bytes()).unwrap();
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

pub fn get_raw(port: u16, path: &str, host: &str) -> (u16, String, Vec<u8>) {
    get_with_headers(port, path, host, &[])
}

pub fn get(port: u16, path: &str, host: &str) -> (u16, String) {
    let (code, _, body) = get_raw(port, path, host);
    (code, String::from_utf8_lossy(&body).to_string())
}

pub fn req_method(
    method: &str,
    port: u16,
    path: &str,
    host: &str,
    headers: &[(&str, &str)],
    body: &str,
) -> (u16, String) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let mut req = format!(
        "{} {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
        method,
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

pub fn post(
    port: u16,
    path: &str,
    host: &str,
    headers: &[(&str, &str)],
    body: &str,
) -> (u16, String) {
    req_method("POST", port, path, host, headers, body)
}

pub fn options_req(port: u16, path: &str, host: &str, origin: &str) -> (u16, String) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        s,
        "OPTIONS {} HTTP/1.1\r\nHost: {}\r\nOrigin: {}\r\nConnection: close\r\n\r\n",
        path, host, origin
    )
    .unwrap();
    let mut r = String::new();
    s.read_to_string(&mut r).unwrap();
    (r[9..12].parse().unwrap(), r)
}
