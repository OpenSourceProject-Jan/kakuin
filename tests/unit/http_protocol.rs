use super::*;

#[test]
fn loopback_and_cors_origin_checks() {
    assert!(is_loopback_origin("http://127.0.0.1:3001"));
    assert!(is_loopback_origin("http://localhost:8765"));
    assert!(is_loopback_origin("https://localhost"));
    assert!(is_allowed_cors_origin("vscode-webview://abc123"));

    assert!(!is_loopback_origin("https://evil.example"));
    assert!(!is_loopback_origin("http://127.0.0.1.evil.com"));
    assert!(!is_loopback_origin("http://localhost:80@evil.com"));
    assert!(!is_loopback_origin("http://127.0.0.1:8765@evil.com"));
    assert!(!is_loopback_origin("http://localhost:notaport"));
    assert!(!is_loopback_origin("http://localhost/path"));
    assert!(!is_loopback_origin("http://localhost:0"));
    assert!(!is_loopback_origin("ftp://localhost"));
    assert!(!is_loopback_origin(""));
    assert!(!is_allowed_cors_origin("https://evil.example"));
    assert!(!is_allowed_cors_origin("vscode-webview://bad@host"));
    assert!(!is_allowed_cors_origin("vscode-webview://a/b"));
}

#[test]
fn authorize_write_precedence_and_errors() {
    let tok = "0123456789abcdef0123456789abcdef";

    // Valid Bearer bypasses X-Kakuin-UI
    let h_bearer = vec![("Authorization".into(), format!("Bearer {}", tok))];
    assert_eq!(authorize_write(&h_bearer, tok), Ok("bearer"));

    // Invalid Bearer fails 401 even if X-Kakuin-UI: 1 is present
    let h_bad_bearer = vec![
        ("Authorization".into(), "Bearer wrong".into()),
        ("X-Kakuin-UI".into(), "1".into()),
    ];
    assert_eq!(authorize_write(&h_bad_bearer, tok).unwrap_err().0, 401);

    // Missing headers -> 403
    assert_eq!(authorize_write(&[], tok).unwrap_err().0, 403);

    // UI header with allowed Origin -> Ok("ui")
    let h_ui_ok = vec![
        ("X-Kakuin-UI".into(), "1".into()),
        ("Origin".into(), "http://localhost:3001".into()),
    ];
    assert_eq!(authorize_write(&h_ui_ok, tok), Ok("ui"));

    // UI header with disallowed Origin -> 403
    let h_ui_evil = vec![
        ("X-Kakuin-UI".into(), "1".into()),
        ("Origin".into(), "https://evil.example".into()),
    ];
    assert_eq!(authorize_write(&h_ui_evil, tok).unwrap_err().0, 403);
}

#[test]
fn ctype_mappings() {
    assert_eq!(ctype("index.html"), "text/html; charset=utf-8");
    assert_eq!(ctype("app.js"), "application/javascript");
    assert_eq!(ctype("style.css"), "text/css");
    assert_eq!(ctype("data.json"), "application/json");
    assert_eq!(ctype("avatars/reviewer.webp"), "image/webp");
    assert_eq!(ctype("icon.svg"), "image/svg+xml");
    assert_eq!(ctype("font.woff2"), "font/woff2");
    assert_eq!(ctype("archive.bin"), "application/octet-stream");
}

#[test]
fn query_parser() {
    assert_eq!(query("since=12&once=1", "since"), Some("12".into()));
    assert_eq!(query("since=12&once=1", "once"), Some("1".into()));
    assert_eq!(query("since=12&once=1", "missing"), None);
    assert_eq!(query("", "since"), None);
}
