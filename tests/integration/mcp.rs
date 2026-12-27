//! Integration tests for `kakuin mcp` stdio JSON-RPC 2.0 protocol, tools, resources, and inbox.
use crate::common::*;
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
};

struct McpClient {
    child: Child,
    stdin: ChildStdin,
    reader: BufReader<ChildStdout>,
}

impl McpClient {
    fn spawn(cwd: &Path) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_kakuin"))
            .args(["mcp", "--workdir", "."])
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let reader = BufReader::new(child.stdout.take().unwrap());
        Self {
            child,
            stdin,
            reader,
        }
    }

    fn send_raw(&mut self, raw: &str) -> Value {
        writeln!(self.stdin, "{}", raw).unwrap();
        self.stdin.flush().unwrap();
        let mut line = String::new();
        self.reader.read_line(&mut line).unwrap();
        serde_json::from_str(&line).expect("valid json-rpc response")
    }

    fn send(&mut self, msg: Value) -> Value {
        self.send_raw(&msg.to_string())
    }

    fn notify(&mut self, msg: Value) {
        writeln!(self.stdin, "{}", msg).unwrap();
        self.stdin.flush().unwrap();
    }

    fn finish(mut self) {
        drop(self.stdin);
        let status = self.child.wait().unwrap();
        assert!(status.success());
    }
}

#[test]
fn mcp_handshake_versions_and_protocol_errors() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);

    let mut client = McpClient::spawn(&d);

    // 2025-03-26 negotiated directly
    let r = client.send(json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {"protocolVersion": "2025-03-26"}
    }));
    assert_eq!(r["result"]["protocolVersion"], "2025-03-26");
    assert_eq!(r["result"]["serverInfo"]["name"], "kakuin");

    // Older or unknown protocol falls back to 2024-11-05
    let r = client.send(json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "initialize",
        "params": {"protocolVersion": "2024-01-01"}
    }));
    assert_eq!(r["result"]["protocolVersion"], "2024-11-05");

    // Parse error (-32700)
    let r = client.send_raw("{invalid json");
    assert_eq!(r["error"]["code"], -32700);

    // Method not found (-32601)
    let r = client.send(json!({"jsonrpc": "2.0", "id": 3, "method": "unknown/nope"}));
    assert_eq!(r["error"]["code"], -32601);

    // Unknown resource URI (-32602)
    let r = client.send(json!({
        "jsonrpc": "2.0",
        "id": 4,
        "method": "resources/read",
        "params": {"uri": "kakuin://nope"}
    }));
    assert_eq!(r["error"]["code"], -32602);

    // Notification produces zero output; next ping receives id 5 directly
    client.notify(json!({"jsonrpc": "2.0", "method": "notifications/initialized"}));
    let r = client.send(json!({"jsonrpc": "2.0", "id": 5, "method": "ping"}));
    assert_eq!(r["id"], 5);

    client.finish();
}

#[test]
fn mcp_all_nine_tools_happy_and_error_paths() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);
    set_cmds(&d, ok_cmds());

    let mut client = McpClient::spawn(&d);

    let list = client.send(json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}));
    let tools: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(tools.len(), 20);
    for expected in [
        "kakuin_get_state",
        "kakuin_jev",
        "kakuin_plan",
        "kakuin_new_run",
        "kakuin_gate",
        "kakuin_trace",
        "kakuin_emit_event",
        "kakuin_inbox_read",
        "kakuin_inbox_ack",
        "kakuin_get_workflows",
        "kakuin_report_activity",
        "kakuin_task_update",
        "kakuin_submit_verdict",
        "kakuin_update_spec",
        "kakuin_git_diff",
        "kakuin_checkpoint",
        "kakuin_scope_check",
        "kakuin_worktree_list",
        "kakuin_worktree_create",
        "kakuin_worktree_gate",
    ] {
        assert!(tools.contains(&expected), "missing tool {}", expected);
    }

    // kakuin_jev valid + empty error
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 2, "method": "tools/call",
        "params": {"name": "kakuin_jev", "arguments": {"task": "Thêm đăng nhập HMAC"}}
    }));
    assert_eq!(r["result"]["isError"], false);
    let jev: Value =
        serde_json::from_str(r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(jev["tier"], "high");

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 3, "method": "tools/call",
        "params": {"name": "kakuin_jev", "arguments": {"task": "   "}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // kakuin_plan valid + invalid tier error
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 4, "method": "tools/call",
        "params": {"name": "kakuin_plan", "arguments": {"tier": "high"}}
    }));
    assert_eq!(r["result"]["isError"], false);

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 5, "method": "tools/call",
        "params": {"name": "kakuin_plan", "arguments": {"tier": "invalid"}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // kakuin_new_run valid + empty error
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 6, "method": "tools/call",
        "params": {"name": "kakuin_new_run", "arguments": {"task": "Implement auth"}}
    }));
    assert_eq!(r["result"]["isError"], false);
    let run_obj: Value =
        serde_json::from_str(r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    let run_id = run_obj["run"].as_str().unwrap().to_string();

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 7, "method": "tools/call",
        "params": {"name": "kakuin_new_run", "arguments": {"task": ""}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // kakuin_get_state
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 8, "method": "tools/call",
        "params": {"name": "kakuin_get_state", "arguments": {"run": run_id}}
    }));
    assert_eq!(r["result"]["isError"], false);
    assert!(r["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("project_cmds"));

    // kakuin_gate pass -> fail when command fails
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 9, "method": "tools/call",
        "params": {"name": "kakuin_gate", "arguments": {"tier": "standard"}}
    }));
    assert_eq!(r["result"]["isError"], false);

    let mut bad = ok_cmds();
    bad["test"] = json!(fail_cmd());
    set_cmds(&d, bad);
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 10, "method": "tools/call",
        "params": {"name": "kakuin_gate", "arguments": {"tier": "standard"}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // kakuin_trace missing AC -> pass after verdict
    let run_dir = d.join(".team/runs").join(&run_id);
    fs::write(run_dir.join("SPEC.md"), "- AC-1: auth ok\n").unwrap();
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 11, "method": "tools/call",
        "params": {"name": "kakuin_trace", "arguments": {"run": run_id}}
    }));
    assert_eq!(r["result"]["isError"], true);

    fs::create_dir_all(run_dir.join("verdicts")).unwrap();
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
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 12, "method": "tools/call",
        "params": {"name": "kakuin_trace", "arguments": {"run": run_id}}
    }));
    assert_eq!(r["result"]["isError"], false);

    // kakuin_trace blocks path traversal and absolute paths
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 121, "method": "tools/call",
        "params": {"name": "kakuin_trace", "arguments": {"spec": "../outside.md", "verdicts": "v"}}
    }));
    assert_eq!(r["result"]["isError"], true);
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 122, "method": "tools/call",
        "params": {"name": "kakuin_trace", "arguments": {"spec": "/etc/passwd", "verdicts": "v"}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // kakuin_emit_event valid + invalid type error
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 13, "method": "tools/call",
        "params": {"name": "kakuin_emit_event", "arguments": {"type": "ide_note", "role": "reviewer", "summary": "ok"}}
    }));
    assert_eq!(r["result"]["isError"], false);

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 14, "method": "tools/call",
        "params": {"name": "kakuin_emit_event", "arguments": {"type": "bad type!"}}
    }));
    assert_eq!(r["result"]["isError"], true);

    // Unknown tool -> isError true
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 15, "method": "tools/call",
        "params": {"name": "nonexistent_tool", "arguments": {}}
    }));
    assert_eq!(r["result"]["isError"], true);

    client.finish();
}

#[test]
fn mcp_inbox_read_ack_and_all_resources() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);

    // Seed an inbox item through the real HTTP UI API
    let (_child, port, host) = spawn_ui(&d);
    let (c, body) = post(
        port,
        "/api/message",
        &host,
        &[("X-Kakuin-UI", "1")],
        r#"{"role":"security","text":"Audit token rotation","kind":"directive"}"#,
    );
    assert_eq!(c, 200, "{}", body);
    let sent: Value = serde_json::from_str(&body).unwrap();
    let msg_id = sent["id"].as_str().unwrap().to_string();
    drop(_child);

    let mut client = McpClient::spawn(&d);

    // resources/list & read all 3 resources
    let res_list = client.send(json!({"jsonrpc": "2.0", "id": 1, "method": "resources/list"}));
    let uris: Vec<&str> = res_list["result"]["resources"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|x| x["uri"].as_str())
        .collect();
    assert_eq!(
        uris,
        vec![
            "kakuin://state",
            "kakuin://events",
            "kakuin://inbox",
            "kakuin://workflows",
            "kakuin://activity"
        ]
    );
    for (i, uri) in uris.iter().enumerate() {
        let rr = client.send(json!({
            "jsonrpc": "2.0",
            "id": 10 + i,
            "method": "resources/read",
            "params": {"uri": uri}
        }));
        assert_eq!(rr["result"]["contents"][0]["uri"], *uri);
        assert!(rr["result"]["contents"][0]["text"]
            .as_str()
            .unwrap()
            .starts_with('{'));
    }

    // kakuin_inbox_read pending
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 20, "method": "tools/call",
        "params": {"name": "kakuin_inbox_read", "arguments": {"status": "pending", "role": "security"}}
    }));
    assert_eq!(r["result"]["isError"], false);
    let inbox: Value =
        serde_json::from_str(r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(inbox["pending_count"], 1);
    assert_eq!(inbox["messages"][0]["id"], msg_id);

    // kakuin_inbox_ack first ack + idempotent re-ack + unknown ID error
    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 21, "method": "tools/call",
        "params": {"name": "kakuin_inbox_ack", "arguments": {"id": msg_id, "client": "mcp", "reply": "checked"}}
    }));
    assert_eq!(r["result"]["isError"], false);
    let ack1: Value =
        serde_json::from_str(r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(ack1["status"], "acked");

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 22, "method": "tools/call",
        "params": {"name": "kakuin_inbox_ack", "arguments": {"id": msg_id, "client": "mcp"}}
    }));
    assert_eq!(r["result"]["isError"], false);
    let ack2: Value =
        serde_json::from_str(r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(ack2["already_acked"], true);

    let r = client.send(json!({
        "jsonrpc": "2.0", "id": 23, "method": "tools/call",
        "params": {"name": "kakuin_inbox_ack", "arguments": {"id": "msg-missing"}}
    }));
    assert_eq!(r["result"]["isError"], true);

    client.finish();
}

#[test]
fn mcp_workflows_live_activity_task_verdict_spec_and_prompts() {
    let d = tmp();
    k(&["init", ".", "--ai", "generic"], &d);

    let mut client = McpClient::spawn(&d);

    // Initialize advertises prompts capability
    let init = client.send(json!({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": "2025-03-26"}
    }));
    assert!(init["result"]["capabilities"]["prompts"].is_object());

    // Create a run via MCP
    let run_r = client.send(json!({
        "jsonrpc": "2.0", "id": 2, "method": "tools/call",
        "params": {"name": "kakuin_new_run", "arguments": {"task": "Add rate limiter", "tier": "high"}}
    }));
    assert_eq!(run_r["result"]["isError"], false);
    let run_id =
        serde_json::from_str::<Value>(run_r["result"]["content"][0]["text"].as_str().unwrap())
            .unwrap()["run"]
            .as_str()
            .unwrap()
            .to_string();

    // kakuin_get_workflows
    let wf_r = client.send(json!({
        "jsonrpc": "2.0", "id": 3, "method": "tools/call",
        "params": {"name": "kakuin_get_workflows", "arguments": {}}
    }));
    assert_eq!(wf_r["result"]["isError"], false);
    let wf_json: Value =
        serde_json::from_str(wf_r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(wf_json["workflows"].as_array().unwrap().len(), 3);
    assert!(wf_json["roles"]["core"].as_array().unwrap().len() >= 8);

    // kakuin_report_activity syncs live status & task
    let act_r = client.send(json!({
        "jsonrpc": "2.0", "id": 4, "method": "tools/call",
        "params": {
            "name": "kakuin_report_activity",
            "arguments": {
                "role": "security",
                "agent": "antigravity",
                "action": "Checking rate-limit bypass",
                "status": "working",
                "detail": "Verifying IP spoofing headers",
                "file": "src/http/limit.rs",
                "run": run_id,
                "task": "T2",
                "workflow_id": "feature-tdd-gate",
                "step_id": "s4"
            }
        }
    }));
    assert_eq!(act_r["result"]["isError"], false);
    let act_json: Value =
        serde_json::from_str(act_r["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(act_json["task_synced"], true);

    // kakuin_update_spec
    let sp_r = client.send(json!({
        "jsonrpc": "2.0", "id": 5, "method": "tools/call",
        "params": {"name": "kakuin_update_spec", "arguments": {"spec_md": "- AC-1: Limit 60 rpm\n"}}
    }));
    assert_eq!(sp_r["result"]["isError"], false);

    // kakuin_task_update
    let tu_r = client.send(json!({
        "jsonrpc": "2.0", "id": 6, "method": "tools/call",
        "params": {"name": "kakuin_task_update", "arguments": {"task_id": "T1", "status": "working", "summary": "drafting"}}
    }));
    assert_eq!(tu_r["result"]["isError"], false);

    // kakuin_submit_verdict (Maker != Checker blocks implementer veto, allows verifier pass)
    let bad_v = client.send(json!({
        "jsonrpc": "2.0", "id": 7, "method": "tools/call",
        "params": {
            "name": "kakuin_submit_verdict",
            "arguments": {"task_id": "T4", "role": "implementer", "status": "veto", "summary": "nope"}
        }
    }));
    assert_eq!(bad_v["result"]["isError"], true);

    let ok_v = client.send(json!({
        "jsonrpc": "2.0", "id": 8, "method": "tools/call",
        "params": {
            "name": "kakuin_submit_verdict",
            "arguments": {
                "task_id": "T5",
                "role": "test-engineer",
                "status": "pass",
                "summary": "all tests green",
                "evidence": [{"ac": "AC-1", "type": "test", "ref": "tests/rate.rs"}]
            }
        }
    }));
    assert_eq!(ok_v["result"]["isError"], false);
    let v_json: Value =
        serde_json::from_str(ok_v["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(v_json["run_status"], "sealed");

    // prompts/list + prompts/get
    let pl = client.send(json!({"jsonrpc": "2.0", "id": 9, "method": "prompts/list"}));
    let pnames: Vec<&str> = pl["result"]["prompts"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| p["name"].as_str())
        .collect();
    assert!(pnames.contains(&"kakuin:apply-active-workflows"));
    assert!(pnames.contains(&"workflow:feature-tdd-gate"));

    let pg = client.send(json!({
        "jsonrpc": "2.0", "id": 10, "method": "prompts/get",
        "params": {"name": "workflow:feature-tdd-gate", "arguments": {}}
    }));
    let txt = pg["result"]["messages"][0]["content"]["text"]
        .as_str()
        .unwrap();
    assert!(txt.contains("kakuin_report_activity"));
    assert!(txt.contains("Feature TDD + Deterministic Gate"));

    let pbad = client.send(json!({
        "jsonrpc": "2.0", "id": 11, "method": "prompts/get",
        "params": {"name": "workflow:missing"}
    }));
    assert_eq!(pbad["error"]["code"], -32602);

    // P0 tools: kakuin_git_diff & kakuin_scope_check (unconfigured -> ok)
    let gd = client.send(json!({
        "jsonrpc": "2.0", "id": 12, "method": "tools/call",
        "params": {"name": "kakuin_git_diff", "arguments": {}}
    }));
    assert_eq!(gd["result"]["isError"], false);

    let sc = client.send(json!({
        "jsonrpc": "2.0", "id": 13, "method": "tools/call",
        "params": {"name": "kakuin_scope_check", "arguments": {"files": ["src/main.rs"]}}
    }));
    assert_eq!(sc["result"]["isError"], false);

    // kakuin_checkpoint returns error outside a git repo (no crash)
    let cp_err = client.send(json!({
        "jsonrpc": "2.0", "id": 14, "method": "tools/call",
        "params": {"name": "kakuin_checkpoint", "arguments": {"label": "before-edit"}}
    }));
    assert_eq!(cp_err["result"]["isError"], true);

    // P1 tool: kakuin_worktree_list
    let wt = client.send(json!({
        "jsonrpc": "2.0", "id": 15, "method": "tools/call",
        "params": {"name": "kakuin_worktree_list", "arguments": {}}
    }));
    assert_eq!(wt["result"]["isError"], false);

    client.finish();
}
