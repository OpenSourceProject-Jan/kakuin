//! Integration tests for HTTP/SSE Bridge, security guards, 2-way Inbox, embedded DB, and workflow APIs.
use crate::common::*;
use serde_json::{json, Value};

#[test]
fn bridge_security_dns_rebinding_cors_csrf_and_bearer() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);

    let meta = jr(&d.join(".team/.bridge.json"));
    assert_eq!(meta["port"], port);
    assert_eq!(meta["protocol"], "kakuin-bridge/1");
    let token = rd(&d.join(".team/.bridge_token")).trim().to_string();
    assert_eq!(token.len(), 32);

    // Health check + security headers
    let (c, head, body_bytes) = get_raw(port, "/api/health", &host);
    let body = String::from_utf8_lossy(&body_bytes);
    assert_eq!(c, 200);
    assert!(head.contains("X-Frame-Options: DENY"), "{}", head);
    assert!(head.contains("Referrer-Policy: no-referrer"), "{}", head);
    assert!(
        head.contains("Content-Security-Policy: default-src 'none'"),
        "{}",
        head
    );
    let health: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(health["ok"], true);
    assert_eq!(health["protocol"], "kakuin-bridge/1");

    // Oversized Content-Length (> 64 KiB) rejected with 413
    {
        use std::io::{Read, Write};
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        let req = format!(
            "POST /api/events HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            host,
            65 * 1024
        );
        s.write_all(req.as_bytes()).unwrap();
        let mut r = String::new();
        s.read_to_string(&mut r).unwrap();
        let code: u16 = r[9..12].parse().unwrap();
        assert_eq!(code, 413, "{}", r);
    }

    // DNS rebinding guard
    assert_eq!(get(port, "/api/health", "evil.example").0, 403);

    // CORS preflight
    assert_eq!(
        options_req(port, "/api/events", &host, "http://localhost:3001").0,
        204
    );
    assert_eq!(
        options_req(port, "/api/events", &host, "vscode-webview://abc").0,
        204
    );
    assert_eq!(
        options_req(port, "/api/events", &host, "https://evil.example").0,
        403
    );

    // CSRF & origin guards on write
    assert_eq!(
        post(port, "/api/events", &host, &[], r#"{"type":"ide_save"}"#).0,
        403
    );
    assert_eq!(
        post(
            port,
            "/api/events",
            &host,
            &[("X-Kakuin-UI", "1"), ("Origin", "https://evil.example")],
            r#"{"type":"ide_save"}"#
        )
        .0,
        403
    );

    // Wrong Bearer -> 401; invalid JSON -> 400
    assert_eq!(
        post(
            port,
            "/api/events",
            &host,
            &[("Authorization", "Bearer deadbeef")],
            r#"{"type":"ide_save"}"#
        )
        .0,
        401
    );
    let auth_val = format!("Bearer {}", token);
    assert_eq!(
        post(
            port,
            "/api/events",
            &host,
            &[("Authorization", auth_val.as_str())],
            "{broken"
        )
        .0,
        400
    );
}

#[test]
fn ide_sessions_sse_stream_and_last_event_id() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let token = rd(&d.join(".team/.bridge_token")).trim().to_string();
    let auth_val = format!("Bearer {}", token);
    let bearer = [("Authorization", auth_val.as_str())];

    // Register + dedup + heartbeat + missing heartbeat 404
    let (c, body) = post(
        port,
        "/api/ide/register",
        &host,
        &bearer,
        r#"{"client":"vscode","name":"VS Code","version":"1.95","workspace":"/tmp/demo","capabilities":["sse","inbox"]}"#,
    );
    assert_eq!(c, 200, "{}", body);
    let reg: Value = serde_json::from_str(&body).unwrap();
    let sid = reg["session"]["id"].as_str().unwrap().to_string();

    let (c, body2) = post(
        port,
        "/api/ide/register",
        &host,
        &bearer,
        r#"{"client":"vscode","name":"VS Code","version":"1.96","workspace":"/tmp/demo","capabilities":["sse"]}"#,
    );
    assert_eq!(c, 200);
    let reg2: Value = serde_json::from_str(&body2).unwrap();
    assert_eq!(reg2["session"]["id"], sid);

    assert_eq!(
        post(
            port,
            "/api/ide/heartbeat",
            &host,
            &bearer,
            &json!({"session_id": sid, "active_file": "src/main.rs", "diagnostics": {"errors": 0, "warnings": 1}}).to_string(),
        )
        .0,
        200
    );
    assert_eq!(
        post(
            port,
            "/api/ide/heartbeat",
            &host,
            &bearer,
            r#"{"session_id":"ide-missing"}"#,
        )
        .0,
        404
    );

    let (c, body) = get(port, "/api/ide/sessions", &host);
    assert_eq!(c, 200);
    let sess: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(sess["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(sess["sessions"][0]["active_file"], "src/main.rs");

    // Emit two events and verify full + incremental Last-Event-ID SSE delivery
    let (c, ev1_body) = post(
        port,
        "/api/events",
        &host,
        &bearer,
        r#"{"type":"ide_save","file":"src/lib.rs","summary":"first"}"#,
    );
    assert_eq!(c, 200);
    let ev1_meta: Value = serde_json::from_str(&ev1_body).unwrap();
    let offset1 = ev1_meta["next_offset"].as_u64().unwrap();

    let (c, head, body_bytes) = get_raw(port, "/api/stream?since=0&once=1", &host);
    let sse1 = String::from_utf8_lossy(&body_bytes);
    assert_eq!(c, 200);
    assert!(head.contains("text/event-stream"), "{}", head);
    assert!(sse1.contains("event: connected"), "{}", sse1);
    assert!(sse1.contains("event: ide_save"), "{}", sse1);
    assert!(sse1.contains("src/lib.rs"), "{}", sse1);

    let (c, _) = post(
        port,
        "/api/events",
        &host,
        &bearer,
        r#"{"type":"ide_note","file":"src/db.rs","summary":"second"}"#,
    );
    assert_eq!(c, 200);

    let off_str = offset1.to_string();
    let (c, _, inc_bytes) = get_with_headers(
        port,
        "/api/stream?once=1",
        &host,
        &[("Last-Event-ID", off_str.as_str())],
    );
    let sse2 = String::from_utf8_lossy(&inc_bytes);
    assert_eq!(c, 200);
    assert!(!sse2.contains("src/lib.rs"), "should not replay old event");
    assert!(sse2.contains("src/db.rs"), "{}", sse2);
}

#[test]
fn inbox_two_way_queue_filtering_and_idempotent_ack() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let token = rd(&d.join(".team/.bridge_token")).trim().to_string();
    let auth_val = format!("Bearer {}", token);
    let bearer = [("Authorization", auth_val.as_str())];

    let (c, b1) = post(
        port,
        "/api/message",
        &host,
        &[("X-Kakuin-UI", "1")],
        r#"{"role":"implementer","text":"Kiểm tra edge case UTF-8","kind":"directive"}"#,
    );
    assert_eq!(c, 200, "{}", b1);
    let msg1_id = serde_json::from_str::<Value>(&b1).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let (c, _) = post(
        port,
        "/api/message",
        &host,
        &[("X-Kakuin-UI", "1")],
        r#"{"role":"security","text":"Audit CORS","kind":"note"}"#,
    );
    assert_eq!(c, 200);

    let (c, body) = get(port, "/api/inbox?status=pending&role=implementer", &host);
    assert_eq!(c, 200);
    let filtered: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(filtered["pending_count"], 2);
    assert_eq!(filtered["messages"].as_array().unwrap().len(), 1);
    assert_eq!(filtered["messages"][0]["id"], msg1_id);

    // First ack
    let (c, body) = post(
        port,
        "/api/inbox/ack",
        &host,
        &bearer,
        &json!({"id": msg1_id, "client": "vscode", "reply": "Đã nhận và xử lý"}).to_string(),
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["message"]["status"],
        "acked"
    );

    // Idempotent re-ack
    let (c, body) = post(
        port,
        "/api/inbox/ack",
        &host,
        &bearer,
        &json!({"id": msg1_id, "client": "vscode"}).to_string(),
    );
    assert_eq!(c, 200);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["message"]["already_acked"],
        true
    );

    // Unknown ID -> 404
    assert_eq!(
        post(
            port,
            "/api/inbox/ack",
            &host,
            &bearer,
            r#"{"id":"msg-missing","client":"vscode"}"#,
        )
        .0,
        404
    );

    let (_, body) = get(port, "/api/inbox?status=pending", &host);
    let after: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(after["pending_count"], 1);
}

#[test]
fn workflow_run_lifecycle_maker_checker_rework_limit_and_restart_persistence() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    // 1. POST /api/jev
    let (c, body) = post(
        port,
        "/api/jev",
        &host,
        &hdr,
        r#"{"task":"Add webhook HMAC auth verification","answers":{"ambiguity.acceptance":"đủ"}}"#,
    );
    assert_eq!(c, 200, "{}", body);
    let jev: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(jev["tier"], "high");
    assert!(jev["plan"].as_array().unwrap().len() >= 5);

    // 2. POST /api/runs creates DB record + tasks
    let (c, body) = post(
        port,
        "/api/runs",
        &host,
        &hdr,
        r#"{"task":"Add webhook HMAC auth verification","spec_md":"- AC-1: Verify HMAC\n- AC-2: Constant time\n"}"#,
    );
    assert_eq!(c, 200, "{}", body);
    let run_id = serde_json::from_str::<Value>(&body).unwrap()["run"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(d.join(".team/kakuin.db.json").exists());

    // 3. GET /api/runs & GET /api/runs/<id>
    let (c, body) = get(port, "/api/runs", &host);
    assert_eq!(c, 200);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["runs"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    let (c, body) = get(port, &format!("/api/runs/{}", run_id), &host);
    assert_eq!(c, 200);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["acs"],
        json!(["AC-1", "AC-2"])
    );

    // 4. PATCH spec & task (valid + invalid 400)
    assert_eq!(
        req_method(
            "PATCH",
            port,
            &format!("/api/runs/{}/spec", run_id),
            &host,
            &hdr,
            r#"{"spec_md":"- AC-1: Verify HMAC\n"}"#,
        )
        .0,
        200
    );
    assert_eq!(
        req_method(
            "PATCH",
            port,
            &format!("/api/runs/{}/tasks/T1", run_id),
            &host,
            &hdr,
            r#"{"status":"working","summary":"drafting contract"}"#,
        )
        .0,
        200
    );
    assert_eq!(
        req_method(
            "PATCH",
            port,
            &format!("/api/runs/{}/tasks/T1", run_id),
            &host,
            &hdr,
            r#"{"status":"bogus","summary":"invalid"}"#,
        )
        .0,
        400
    );

    // 5. Maker != Checker: non-veto role cannot emit VETO (409)
    assert_eq!(
        post(
            port,
            &format!("/api/runs/{}/verdicts", run_id),
            &host,
            &hdr,
            r#"{"task_id":"T4","role":"implementer","status":"veto","summary":"nope","evidence":[]}"#,
        )
        .0,
        409
    );

    // 6. Security VETO -> Rework round 1 -> Round 2 -> Round 3 blocked (409) -> Pass seals run
    let (c, body) = post(
        port,
        &format!("/api/runs/{}/verdicts", run_id),
        &host,
        &hdr,
        r#"{"task_id":"T2","role":"security","status":"veto","summary":"timing leak","evidence":[{"ac":"AC-1","type":"log","ref":"sast.log"}]}"#,
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["run_status"],
        "vetoed"
    );

    let (c, body) = post(
        port,
        &format!("/api/runs/{}/rework", run_id),
        &host,
        &hdr,
        r#"{"reason":"use constant-time compare"}"#,
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["round"], 1);

    let (c, body) = post(
        port,
        &format!("/api/runs/{}/rework", run_id),
        &host,
        &hdr,
        r#"{"reason":"add fuzz test"}"#,
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["round"], 2);

    assert_eq!(
        post(
            port,
            &format!("/api/runs/{}/rework", run_id),
            &host,
            &hdr,
            r#"{"reason":"third round blocked"}"#,
        )
        .0,
        409
    );

    let (c, body) = post(
        port,
        &format!("/api/runs/{}/verdicts", run_id),
        &host,
        &hdr,
        r#"{"task_id":"T5","role":"test-engineer","status":"pass","summary":"tests green","evidence":[{"ac":"AC-1","type":"test","ref":"tests/hmac.rs"}]}"#,
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["run_status"],
        "sealed"
    );

    // 7. Full persistence survives server restart
    drop(_child);
    let (_child2, port2, host2) = spawn_ui(&d);
    let (c, body) = get(port2, &format!("/api/runs/{}", run_id), &host2);
    assert_eq!(c, 200);
    let after: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(after["run"]["status"], "sealed");
    assert_eq!(after["run"]["rework_count"], 2);
}

#[test]
fn project_checks_gate_history_roles_doctor_init_and_hooks_apis() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    // PUT & GET /api/project/checks
    let (c, _) = req_method(
        "PUT",
        port,
        "/api/project/checks",
        &host,
        &hdr,
        &json!({"commands": ok_cmds()}).to_string(),
    );
    assert_eq!(c, 200);
    let (c, body) = get(port, "/api/project/checks", &host);
    assert_eq!(c, 200);
    assert!(body.contains("build"));

    // Gate pass, invalid tier 400, gate history
    let (c, body) = post(port, "/api/gate", &host, &hdr, r#"{"tier":"standard"}"#);
    assert_eq!(c, 200, "{}", body);
    let g: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(g["ok"], true);
    assert!(g["gate_run_id"].as_i64().unwrap() >= 1);

    assert_eq!(
        post(port, "/api/gate", &host, &hdr, r#"{"tier":"nope"}"#).0,
        400
    );

    let (c, body) = get(port, "/api/gates/history?limit=10", &host);
    assert_eq!(c, 200);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["history"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    // Roles + check-pair (blocked / ok / warn)
    let (c, body) = get(port, "/api/roles", &host);
    assert_eq!(c, 200);
    let roles: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(roles["core"].as_array().unwrap().len(), 8);
    assert_eq!(roles["experimental"].as_array().unwrap().len(), 6);

    let (_, b_same) = post(
        port,
        "/api/roles/check-pair",
        &host,
        &hdr,
        r#"{"maker":"implementer","checker":"implementer"}"#,
    );
    assert_eq!(
        serde_json::from_str::<Value>(&b_same).unwrap()["status"],
        "blocked"
    );

    let (_, b_ok) = post(
        port,
        "/api/roles/check-pair",
        &host,
        &hdr,
        r#"{"maker":"implementer","checker":"security"}"#,
    );
    assert_eq!(
        serde_json::from_str::<Value>(&b_ok).unwrap()["status"],
        "ok"
    );

    let (_, b_warn) = post(
        port,
        "/api/roles/check-pair",
        &host,
        &hdr,
        r#"{"maker":"implementer","checker":"architect"}"#,
    );
    assert_eq!(
        serde_json::from_str::<Value>(&b_warn).unwrap()["status"],
        "warn"
    );

    // Doctor, Init dry_run, Hooks status & install dry_run
    let (c, body) = get(port, "/api/doctor", &host);
    assert_eq!(c, 200);
    assert!(body.contains("checks"));

    let (c, body) = post(
        port,
        "/api/init",
        &host,
        &hdr,
        r#"{"ai":"generic","dry_run":true}"#,
    );
    assert_eq!(c, 200);
    assert!(body.contains("items"));

    let (c, body) = post(
        port,
        "/api/hooks",
        &host,
        &hdr,
        r#"{"action":"status","ai":"all"}"#,
    );
    assert_eq!(c, 200);
    assert!(body.contains("claude") && body.contains("antigravity"));

    let (c, body) = post(
        port,
        "/api/hooks",
        &host,
        &hdr,
        r#"{"action":"install","ai":"claude","dry_run":true}"#,
    );
    assert_eq!(c, 200);
    assert!(body.contains("dry-run"));
}

#[test]
fn per_user_subagent_config_api_isolation_and_restart_persistence() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    // Maker != Checker guard (409)
    assert_eq!(
        req_method(
            "PUT",
            port,
            "/api/subagents/config",
            &host,
            &hdr,
            r#"{"user":"alice","overrides":{"implementer":{"veto":true}},"custom_roles":[]}"#,
        )
        .0,
        409
    );

    // Save Alice's custom config
    let (c, body) = req_method(
        "PUT",
        port,
        "/api/subagents/config",
        &host,
        &hdr,
        r#"{
            "user":"alice",
            "overrides":{
                "requirements":{"enabled":false},
                "red-team":{"enabled":true,"model":"pro","custom_instructions":"Test HMAC replay"}
            },
            "custom_roles":[{
                "id":"frontend-ux",
                "display_name":"Frontend UX",
                "model":"flash",
                "veto":false,
                "enabled":true,
                "description":"UI accessibility specialist",
                "custom_instructions":"Verify contrast >= 4.5:1"
            }]
        }"#,
    );
    assert_eq!(c, 200, "{}", body);
    let saved: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["ok"], true);
    assert_eq!(saved["user"], "alice");

    // Verify isolation: alice sees customized roster, bob sees defaults
    let (_, alice_roles_body) = get(port, "/api/roles?user=alice", &host);
    let alice_roles: Value = serde_json::from_str(&alice_roles_body).unwrap();
    assert_eq!(alice_roles["custom"].as_array().unwrap().len(), 1);
    assert_eq!(alice_roles["custom"][0]["id"], "frontend-ux");
    let alice_red = alice_roles["experimental"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == "red-team")
        .unwrap();
    assert_eq!(alice_red["enabled"], true);

    let (_, bob_roles_body) = get(port, "/api/roles?user=bob", &host);
    let bob_roles: Value = serde_json::from_str(&bob_roles_body).unwrap();
    assert_eq!(bob_roles["custom"].as_array().unwrap().len(), 0);
    let bob_red = bob_roles["experimental"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == "red-team")
        .unwrap();
    assert_eq!(bob_red["enabled"], false);

    // Generator respects Alice's profile (`kakuin init --ai claude --user alice`)
    let (c, _) = k(&["init", ".", "--ai", "claude", "--user", "alice"], &d);
    assert_eq!(c, 0);
    assert!(!d.join(".claude/agents/team-requirements.md").exists());
    assert!(d.join(".claude/agents/team-red-team.md").exists());
    assert!(rd(&d.join(".claude/agents/team-red-team.md")).contains("Test HMAC replay"));
    assert!(d.join(".claude/agents/team-frontend-ux.md").exists());
    assert!(rd(&d.join(".claude/agents/team-frontend-ux.md")).contains("Verify contrast >= 4.5:1"));

    // Persistence across server restart + DELETE reset
    drop(_child);
    let (_child2, port2, host2) = spawn_ui(&d);
    let (c, cfg_body) = get(port2, "/api/subagents/config?user=alice", &host2);
    assert_eq!(c, 200);
    assert_eq!(
        serde_json::from_str::<Value>(&cfg_body).unwrap()["custom_roles"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    let (c, del_body) = req_method(
        "DELETE",
        port2,
        "/api/subagents/config?user=alice",
        &host2,
        &hdr,
        "",
    );
    assert_eq!(c, 200, "{}", del_body);
    let del: Value = serde_json::from_str(&del_body).unwrap();
    assert_eq!(del["reset"], true);
    assert_eq!(del["custom_roles"].as_array().unwrap().len(), 0);
}

#[test]
fn ide_connectors_status_and_one_click_connect_api() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    let (c, body) = get(port, "/api/ide/connectors", &host);
    assert_eq!(c, 200, "{}", body);
    let list: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(list["summary"]["total"], 6);

    // Invalid IDE -> 400
    assert_eq!(
        post(
            port,
            "/api/ide/connect",
            &host,
            &hdr,
            r#"{"ide":"unknown-ide"}"#,
        )
        .0,
        400
    );

    // Connect vscode + codex via API, then disconnect
    let (c, b_vsc) = post(
        port,
        "/api/ide/connect",
        &host,
        &hdr,
        r#"{"ide":"vscode","dry_run":false}"#,
    );
    assert_eq!(c, 200, "{}", b_vsc);
    assert_eq!(
        serde_json::from_str::<Value>(&b_vsc).unwrap()["connected"],
        true
    );
    assert!(d.join(".vscode/mcp.json").exists());

    let (c, b_codex) = post(
        port,
        "/api/ide/connect",
        &host,
        &hdr,
        r#"{"ide":"codex","dry_run":false}"#,
    );
    assert_eq!(c, 200, "{}", b_codex);
    assert!(d.join(".codex/config.toml").exists());

    let (c, b_disc) = post(
        port,
        "/api/ide/connect",
        &host,
        &hdr,
        r#"{"ide":"vscode","disconnect":true}"#,
    );
    assert_eq!(c, 200, "{}", b_disc);
    assert_eq!(
        serde_json::from_str::<Value>(&b_disc).unwrap()["action"],
        "disconnected"
    );
}

#[test]
fn workflows_crud_apply_and_live_activity_sse() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    // Default workflows seeded
    let (c, body) = get(port, "/api/workflows", &host);
    assert_eq!(c, 200, "{}", body);
    let list: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(list["workflows"].as_array().unwrap().len(), 3);

    // Create custom workflow
    let (c, body) = req_method(
        "PUT",
        port,
        "/api/workflows",
        &host,
        &hdr,
        r#"{
            "id":"api-perf-check",
            "name":"API Latency Guard",
            "description":"Measure p95 latency before merge",
            "tier":"standard",
            "active":false,
            "rules":["Attach benchmark log"],
            "steps":[{"id":"s1","title":"Benchmark endpoint","role":"test-engineer","required":true}]
        }"#,
    );
    assert_eq!(c, 200, "{}", body);

    // Toggle active
    let (c, body) = req_method(
        "PATCH",
        port,
        "/api/workflows/api-perf-check/toggle",
        &host,
        &hdr,
        r#"{"active":true}"#,
    );
    assert_eq!(c, 200, "{}", body);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["workflow"]["active"],
        true
    );

    // Apply workflow pushes directive to inbox
    let (c, body) = post(
        port,
        "/api/workflows/api-perf-check/apply",
        &host,
        &hdr,
        "{}",
    );
    assert_eq!(c, 200, "{}", body);
    let applied: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(applied["ok"], true);
    assert_eq!(applied["inbox_message"]["kind"], "workflow");

    let (_, inbox_body) = get(port, "/api/inbox?status=pending", &host);
    assert!(inbox_body.contains("API Latency Guard"), "{}", inbox_body);

    // Report live agent activity and confirm GET /api/activity + SSE delivery
    let (c, body) = post(
        port,
        "/api/activity",
        &host,
        &hdr,
        r#"{"role":"implementer","agent":"vscode-copilot","action":"Refactoring router","status":"working","detail":"Split route handler","file":"src/adapters/http/routes.rs","workflow_id":"api-perf-check","step_id":"s1"}"#,
    );
    assert_eq!(c, 200, "{}", body);

    let (c, act_body) = get(port, "/api/activity?limit=10", &host);
    assert_eq!(c, 200, "{}", act_body);
    let act_json: Value = serde_json::from_str(&act_body).unwrap();
    assert_eq!(act_json["activities"].as_array().unwrap().len(), 1);
    assert_eq!(
        act_json["live_agents"]["implementer"]["agent"],
        "vscode-copilot"
    );

    let (c, _, sse_bytes) = get_raw(port, "/api/stream?since=0&once=1", &host);
    let sse = String::from_utf8_lossy(&sse_bytes);
    assert_eq!(c, 200);
    assert!(sse.contains("event: agent_activity"), "{}", sse);
    assert!(sse.contains("event: workflow_applied"), "{}", sse);

    // Delete custom workflow works, builtin delete returns 409
    assert_eq!(
        req_method(
            "DELETE",
            port,
            "/api/workflows/api-perf-check",
            &host,
            &hdr,
            ""
        )
        .0,
        200
    );
    assert_eq!(
        req_method(
            "DELETE",
            port,
            "/api/workflows/feature-tdd-gate",
            &host,
            &hdr,
            ""
        )
        .0,
        409
    );
}

#[test]
fn git_diff_checkpoint_rollback_and_scope_guard_api() {
    let d = tmp();
    let git = |args: &[&str]| {
        let st = std::process::Command::new("git")
            .args(args)
            .current_dir(&d)
            .status()
            .unwrap();
        assert!(st.success(), "git {:?} failed", args);
    };
    git(&["init"]);
    git(&["config", "user.email", "test@kakuin.dev"]);
    git(&["config", "user.name", "Kakuin Test"]);
    git(&["config", "core.autocrlf", "false"]);
    std::fs::create_dir_all(d.join("src")).unwrap();
    std::fs::write(d.join("src/app.rs"), "fn main() {}\n").unwrap();
    std::fs::write(d.join("secret.env"), "KEY=1\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-m", "init"]);

    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    req_method(
        "PUT",
        port,
        "/api/project/checks",
        &host,
        &hdr,
        &json!({"commands": ok_cmds()}).to_string(),
    );

    let (c, body) = req_method(
        "PUT",
        port,
        "/api/workflows",
        &host,
        &hdr,
        r#"{
            "id":"scoped-feature",
            "name":"Scoped Feature",
            "tier":"low",
            "active":true,
            "allowed_paths":["src/**"],
            "forbidden_paths":["*.env"],
            "rules":["Stay inside src/"],
            "steps":[{"id":"s1","title":"Edit src","role":"implementer","required":true}]
        }"#,
    );
    assert_eq!(c, 200, "{}", body);

    std::fs::write(d.join("src/app.rs"), "fn main() { println!(\"v2\"); }\n").unwrap();
    std::fs::write(d.join("secret.env"), "KEY=LEAK\n").unwrap();

    let (c, diff_body) = get(port, "/api/git/diff", &host);
    assert_eq!(c, 200, "{}", diff_body);
    let diff: Value = serde_json::from_str(&diff_body).unwrap();
    assert_eq!(diff["is_git"], true);
    assert_eq!(diff["scope"]["ok"], false);
    assert_eq!(diff["scope"]["violations"][0]["path"], "secret.env");

    let (c, gate_body) = post(port, "/api/gate", &host, &hdr, r#"{"tier":"low"}"#);
    assert_eq!(c, 200, "{}", gate_body);
    let gate: Value = serde_json::from_str(&gate_body).unwrap();
    assert_eq!(gate["ok"], false);
    assert_eq!(gate["results"]["scope"]["status"], "fail");

    let (c, cp_body) = post(
        port,
        "/api/git/checkpoint",
        &host,
        &hdr,
        r#"{"label":"before-experiment","role":"implementer"}"#,
    );
    assert_eq!(c, 200, "{}", cp_body);
    let cp_id = serde_json::from_str::<Value>(&cp_body).unwrap()["checkpoint"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    std::fs::write(d.join("src/app.rs"), "BROKEN\n").unwrap();
    let (c, rb_body) = post(
        port,
        "/api/git/rollback",
        &host,
        &hdr,
        &json!({"id": cp_id}).to_string(),
    );
    assert_eq!(c, 200, "{}", rb_body);
    assert_eq!(
        std::fs::read_to_string(d.join("src/app.rs")).unwrap(),
        "fn main() { println!(\"v2\"); }\n"
    );
}

#[test]
fn worktrees_and_headless_runner_api() {
    let d = tmp();
    let git = |args: &[&str]| {
        let st = std::process::Command::new("git")
            .args(args)
            .current_dir(&d)
            .status()
            .unwrap();
        assert!(st.success(), "git {:?} failed", args);
    };
    git(&["init"]);
    git(&["config", "user.email", "test@kakuin.dev"]);
    git(&["config", "user.name", "Kakuin Test"]);
    git(&["config", "core.autocrlf", "false"]);
    std::fs::write(d.join("README.md"), "base\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-m", "init"]);

    k(&["init", ".", "--ai", "generic"], &d);
    let (_child, port, host) = spawn_ui(&d);
    let hdr = [("X-Kakuin-UI", "1"), ("Origin", "http://127.0.0.1")];

    req_method(
        "PUT",
        port,
        "/api/project/checks",
        &host,
        &hdr,
        &json!({"commands": ok_cmds()}).to_string(),
    );

    // Create worktree + list + run mock runner inside worktree
    let (c, wt_body) = post(port, "/api/worktrees", &host, &hdr, r#"{"id":"agent-a"}"#);
    assert_eq!(c, 200, "{}", wt_body);

    let (c, list_body) = get(port, "/api/worktrees", &host);
    assert_eq!(c, 200, "{}", list_body);
    assert!(list_body.contains("kakuin/agent-a"));

    let (c, disp_body) = post(
        port,
        "/api/runner/dispatch",
        &host,
        &hdr,
        r#"{"cli":"mock","role":"implementer","prompt":"Add helper","worktree_id":"agent-a","auto_gate":true,"gate_tier":"low"}"#,
    );
    assert_eq!(c, 200, "{}", disp_body);
    let job_id = serde_json::from_str::<Value>(&disp_body).unwrap()["job"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    // Wait for mock job completion
    let mut done = false;
    for _ in 0..80 {
        let (_, jb) = get(port, "/api/runner/jobs", &host);
        let jv: Value = serde_json::from_str(&jb).unwrap();
        if let Some(j) = jv["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["id"].as_str() == Some(&job_id))
        {
            if j["status"] == "completed" {
                done = true;
                break;
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    assert!(done, "mock runner job did not complete");

    // Write file in worktree, gate, merge, and remove
    std::fs::write(d.join(".team/worktrees/agent-a/helper.txt"), "ok\n").unwrap();
    let (c, gate_body) = post(
        port,
        "/api/worktrees/agent-a/gate",
        &host,
        &hdr,
        r#"{"tier":"low"}"#,
    );
    assert_eq!(c, 200, "{}", gate_body);
    assert_eq!(
        serde_json::from_str::<Value>(&gate_body).unwrap()["ok"],
        true
    );

    let (c, merge_body) = post(
        port,
        "/api/worktrees/agent-a/merge",
        &host,
        &hdr,
        r#"{"tier":"low","commit_message":"add helper"}"#,
    );
    assert_eq!(c, 200, "{}", merge_body);
    assert!(d.join("helper.txt").exists());

    let (c, rm_body) = req_method("DELETE", port, "/api/worktrees/agent-a", &host, &hdr, "");
    assert_eq!(c, 200, "{}", rm_body);
}
