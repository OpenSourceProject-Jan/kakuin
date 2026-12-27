//! Low-level HTTP/1.1 parsing, CORS, MIME types, and CSRF/Bearer authorization.
use crate::core::security;
use serde_json::Value;
use std::{
    io::{Read, Write},
    net::TcpStream,
    time::{Duration, Instant},
};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 64 * 1024;
const READ_DEADLINE: Duration = Duration::from_secs(5);
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const SEC_HEADERS: &str = "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nPermissions-Policy: camera=(), microphone=(), geolocation=()\r\n";

pub(super) struct HttpRequest {
    pub method: String,
    pub target: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

pub(super) fn ctype(p: &str) -> &'static str {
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

pub(super) fn cors_header(origin: Option<&str>) -> String {
    match origin {
        Some(o) if is_allowed_cors_origin(o) => {
            format!("Access-Control-Allow-Origin: {}\r\nVary: Origin\r\n", o)
        }
        _ => String::new(),
    }
}

pub(super) fn reply_with_cors(
    s: &mut TcpStream,
    code: u16,
    ct: &str,
    body: &[u8],
    origin: Option<&str>,
    extra_headers: &str,
) {
    let _ = s.set_write_timeout(Some(WRITE_TIMEOUT));
    let cors = cors_header(origin);
    let _ = write!(
        s,
        "HTTP/1.1 {} X\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\n{}{}{}Connection: close\r\n\r\n",
        code,
        ct,
        body.len(),
        SEC_HEADERS,
        extra_headers,
        cors
    );
    let _ = s.write_all(body);
}

pub(super) fn reply(s: &mut TcpStream, code: u16, ct: &str, body: &[u8]) {
    reply_with_cors(s, code, ct, body, None, "");
}

pub(super) fn reply_json(s: &mut TcpStream, code: u16, val: &Value, origin: Option<&str>) {
    reply_with_cors(
        s,
        code,
        "application/json",
        val.to_string().as_bytes(),
        origin,
        "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\n",
    );
}

pub(super) fn query(q: &str, k: &str) -> Option<String> {
    q.split('&').find_map(|kv| {
        kv.split_once('=')
            .filter(|(a, _)| *a == k)
            .map(|(_, v)| v.to_string())
    })
}

pub(super) fn header_val<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

pub(super) fn is_loopback_origin(origin: &str) -> bool {
    let rest = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"));
    let Some(rest) = rest else {
        return false;
    };
    if rest.is_empty()
        || rest.chars().any(|c| {
            c.is_ascii_control()
                || c.is_ascii_whitespace()
                || matches!(c, '@' | '/' | '?' | '#' | '\\')
        })
    {
        return false;
    }
    let (host, port_opt) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest, None),
    };
    if host != "127.0.0.1" && host != "localhost" {
        return false;
    }
    if let Some(p) = port_opt {
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
        if p.parse::<u16>().map(|n| n >= 1).unwrap_or(false) {
            return true;
        }
        return false;
    }
    true
}

pub(super) fn is_allowed_cors_origin(origin: &str) -> bool {
    if is_loopback_origin(origin) {
        return true;
    }
    if let Some(host) = origin.strip_prefix("vscode-webview://") {
        return !host.is_empty()
            && host.len() <= 128
            && host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'));
    }
    false
}

/// Xác thực ghi: ưu tiên Bearer token (cho IDE/extension), hoặc giữ X-Kakuin-UI: 1 cho Web UI loopback.
pub(super) fn authorize_write(
    headers: &[(String, String)],
    expected_token: &str,
) -> Result<&'static str, (u16, &'static str)> {
    if let Some(auth) = header_val(headers, "authorization") {
        let tok = auth
            .strip_prefix("Bearer ")
            .or_else(|| auth.strip_prefix("bearer "))
            .map(str::trim);
        if let Some(t) = tok {
            if security::ct_eq(t.as_bytes(), expected_token.as_bytes()) {
                return Ok("bearer");
            }
        }
        return Err((401, "invalid bearer token"));
    }
    if header_val(headers, "x-kakuin-ui") != Some("1") {
        return Err((403, "missing X-Kakuin-UI header"));
    }
    if let Some(origin) = header_val(headers, "origin") {
        if !is_allowed_cors_origin(origin) {
            return Err((403, "forbidden origin"));
        }
    }
    Ok("ui")
}

pub(super) fn read_http(s: &mut TcpStream) -> Result<HttpRequest, u16> {
    let deadline = Instant::now() + READ_DEADLINE;
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 2048];
    let header_end = loop {
        if let Some(pos) = buf.windows(4).position(|x| x == b"\r\n\r\n") {
            break pos;
        }
        if buf.len() >= MAX_HEADER_BYTES {
            return Err(431);
        }
        if Instant::now() >= deadline {
            return Err(408);
        }
        match s.read(&mut chunk) {
            Ok(0) | Err(_) => return Err(400),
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
    let content_len: usize = match header_val(&headers, "content-length") {
        Some(raw) => {
            if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
                return Err(400);
            }
            let n: usize = raw.parse().map_err(|_| 413u16)?;
            if n > MAX_BODY_BYTES {
                return Err(413);
            }
            n
        }
        None => 0,
    };
    let mut body = buf[(header_end + 4)..].to_vec();
    while body.len() < content_len {
        if Instant::now() >= deadline {
            return Err(408);
        }
        let want = (content_len - body.len()).min(chunk.len());
        match s.read(&mut chunk[..want]) {
            Ok(0) | Err(_) => break,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    body.truncate(content_len);
    Ok(HttpRequest {
        method,
        target,
        headers,
        body,
    })
}

pub(super) fn handle_options(s: &mut TcpStream, headers: &[(String, String)]) {
    let Some(origin) = header_val(headers, "origin") else {
        return reply(s, 204, "text/plain", b"");
    };
    if !is_allowed_cors_origin(origin) {
        return reply(s, 403, "text/plain", b"forbidden origin");
    }
    let _ = write!(
        s,
        "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Headers: Content-Type, Authorization, X-Kakuin-UI, Last-Event-ID\r\nAccess-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS\r\nAccess-Control-Max-Age: 600\r\nVary: Origin\r\nConnection: close\r\n\r\n",
        origin
    );
}

#[cfg(test)]
#[path = "../../../tests/unit/http_protocol.rs"]
mod tests;
