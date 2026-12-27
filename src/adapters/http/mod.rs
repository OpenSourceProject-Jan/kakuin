//! Local loopback HTTP/SSE adapter (`127.0.0.1`): embedded Next.js UI + REST/SSE bridge API.
//! Exposes a single deep-module interface: `serve()`.
mod protocol;
mod routes;
mod sse;

use crate::infra::{bridge, db};
use protocol::{handle_options, header_val, read_http, reply};
use routes::{handle_get, handle_write};
use std::{
    io::Write,
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    thread,
};

const MAX_CONCURRENT_CONNS: usize = 64;

struct ConnGuard(Arc<AtomicUsize>);
impl Drop for ConnGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

fn handle(mut s: TcpStream, w: Arc<PathBuf>, port: u16, bridge_state: Arc<bridge::BridgeState>) {
    let req = match read_http(&mut s) {
        Ok(req) => req,
        Err(413) => return reply(&mut s, 413, "text/plain", b"payload too large"),
        Err(431) => {
            return reply(
                &mut s,
                431,
                "text/plain",
                b"request header fields too large",
            )
        }
        Err(408) => return reply(&mut s, 408, "text/plain", b"request timeout"),
        Err(_) => return,
    };
    // Chặn DNS rebinding: chỉ nhận Host là loopback
    let host = header_val(&req.headers, "host").unwrap_or("");
    if host != format!("127.0.0.1:{}", port) && host != format!("localhost:{}", port) {
        return reply(&mut s, 403, "text/plain", b"forbidden");
    }
    let origin = header_val(&req.headers, "origin");
    let (path, q) = req
        .target
        .split_once('?')
        .unwrap_or((req.target.as_str(), ""));
    match req.method.as_str() {
        "OPTIONS" if path.starts_with("/api/") => handle_options(&mut s, &req.headers),
        "POST" | "PUT" | "PATCH" | "DELETE" => {
            handle_write(&mut s, &w, path, q, &req, &bridge_state)
        }
        "GET" => handle_get(&mut s, &w, path, q, &req.headers, origin, &bridge_state),
        _ => reply(&mut s, 405, "text/plain", b"method not allowed"),
    }
}

pub fn serve(w: &Path, host: &str, port: u16, open: bool) -> i32 {
    db::sync_from_disk(w);
    let l = match TcpListener::bind((host, port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Không mở được cổng {}: {}", port, e);
            return 1;
        }
    };
    let port = l.local_addr().unwrap().port();
    let display_host = if host == "0.0.0.0" { "127.0.0.1" } else { host };
    let bridge_state = Arc::new(bridge::BridgeState::new());
    let _ = bridge::write_discovery(w, display_host, port, &bridge_state.token);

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
    let active_conns = Arc::new(AtomicUsize::new(0));
    for mut c in l.incoming().flatten() {
        let prev = active_conns.fetch_add(1, Ordering::Relaxed);
        if prev >= MAX_CONCURRENT_CONNS {
            active_conns.fetch_sub(1, Ordering::Relaxed);
            reply(&mut c, 503, "text/plain", b"too many connections");
            continue;
        }
        let guard = ConnGuard(active_conns.clone());
        let w = w.clone();
        let bs = bridge_state.clone();
        thread::spawn(move || {
            let _guard = guard;
            handle(c, w, port, bs);
        });
    }
    0
}
