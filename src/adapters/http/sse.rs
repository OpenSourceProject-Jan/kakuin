//! Server-Sent Events (`/api/stream`) handler backed by `.team/events.ndjson`.
use super::protocol::{cors_header, header_val, query};
use crate::core::util::events_read;
use serde_json::json;
use std::{
    io::Write,
    net::TcpStream,
    path::Path,
    thread,
    time::{Duration, Instant},
};

pub(super) fn handle_sse(
    s: &mut TcpStream,
    w: &Path,
    q: &str,
    headers: &[(String, String)],
    origin: Option<&str>,
) {
    let _ = s.set_read_timeout(None);
    let _ = s.set_write_timeout(Some(Duration::from_secs(5)));
    let since: u64 = query(q, "since")
        .or_else(|| header_val(headers, "last-event-id").map(String::from))
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let once = query(q, "once").as_deref() == Some("1");
    let cors = cors_header(origin);

    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nX-Accel-Buffering: no\r\n{}Connection: {}\r\n\r\n",
        cors,
        if once { "close" } else { "keep-alive" }
    );
    if s.write_all(head.as_bytes()).is_err() {
        return;
    }

    let mut offset = since;
    let init = json!({"offset": offset, "version": env!("CARGO_PKG_VERSION")});
    if write!(s, "event: connected\ndata: {}\n\n", init).is_err() || s.flush().is_err() {
        return;
    }

    let mut last_ping = Instant::now();
    loop {
        let (evs, next) = events_read(w, offset);
        if !evs.is_empty() {
            for ev in evs {
                let ty = ev["type"].as_str().unwrap_or("event");
                if write!(s, "id: {}\nevent: {}\ndata: {}\n\n", next, ty, ev).is_err() {
                    return;
                }
            }
            offset = next;
            if s.flush().is_err() {
                return;
            }
        } else if !once && last_ping.elapsed() >= Duration::from_secs(15) {
            if s.write_all(b": ping\n\n").is_err() || s.flush().is_err() {
                return;
            }
            last_ping = Instant::now();
        }
        if once {
            break;
        }
        thread::sleep(Duration::from_millis(250));
    }
}
