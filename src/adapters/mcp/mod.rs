//! Máy chủ MCP stdio (`kakuin mcp`): JSON-RPC 2.0 thuần trên stdin/stdout, MSRV 1.75.
use crate::{
    app::workflow,
    core::{security, util::*},
    domain::engine,
    infra::{bridge, db},
};
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, BufRead, Write},
    path::Path,
};

fn write_rpc(out: &mut impl Write, val: &Value) {
    let _ = writeln!(out, "{}", val);
    let _ = out.flush();
}

fn rpc_ok(id: &Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

fn rpc_err(id: &Value, code: i32, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}

fn tool_text(val: &Value, is_error: bool) -> Value {
    json!({
        "content": [{"type": "text", "text": val.to_string()}],
        "isError": is_error,
    })
}

fn tools_schema() -> Value {
    json!([
        {
            "name": "kakuin_get_state",
            "description": "Đọc trạng thái hiện tại của Kakuin (runs, tier, plan, verdicts, spec, trace, project_cmds, pending_inbox).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run cụ thể (bỏ trống để lấy run mới nhất)." }
                }
            }
        },
        {
            "name": "kakuin_jev",
            "description": "Phân loại yêu cầu bằng heuristic JEV và trả về các câu hỏi handoff cùng tier gợi ý.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task": { "type": "string", "description": "Mô tả yêu cầu kỹ thuật." }
                },
                "required": ["task"]
            }
        },
        {
            "name": "kakuin_plan",
            "description": "Lấy kế hoạch thực thi theo role (DAG) cho tier low | standard | high.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tier": { "type": "string", "enum": ["low", "standard", "high"] }
                },
                "required": ["tier"]
            }
        },
        {
            "name": "kakuin_new_run",
            "description": "Tạo thư mục run mới trong .team/runs/<stamp>, ghi jev.json + plan.json và phát sự kiện run_start.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task": { "type": "string", "description": "Mô tả yêu cầu." },
                    "tier": { "type": "string", "enum": ["low", "standard", "high"] }
                },
                "required": ["task"]
            }
        },
        {
            "name": "kakuin_gate",
            "description": "Chạy kiểm tra xác định (build/lint/test/coverage/sast/sca) từ .team/project.json.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tier": { "type": "string", "enum": ["low", "standard", "high"] },
                    "allow_unverified": { "type": "boolean" }
                },
                "required": ["tier"]
            }
        },
        {
            "name": "kakuin_trace",
            "description": "Truy vết bằng chứng AC-n trong SPEC.md với thư mục verdicts JSON.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run trong .team/runs/." },
                    "spec": { "type": "string", "description": "Đường dẫn file SPEC.md (tùy chọn)." },
                    "verdicts": { "type": "string", "description": "Đường dẫn thư mục verdicts (tùy chọn)." }
                }
            }
        },
        {
            "name": "kakuin_emit_event",
            "description": "Ghi sự kiện chuẩn hóa vào .team/events.ndjson để Web UI và IDE extension đồng bộ real-time.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "type": { "type": "string", "description": "Loại sự kiện (vd: task_start, task_end, ide_note)." },
                    "role": { "type": "string" },
                    "task": { "type": "string" },
                    "status": { "type": "string" },
                    "summary": { "type": "string" },
                    "run": { "type": "string" },
                    "source": { "type": "string" }
                },
                "required": ["type"]
            }
        },
        {
            "name": "kakuin_inbox_read",
            "description": "Đọc các chỉ thị/ghi chú từ người dùng gửi từ /office hoặc extension trong hàng đợi Inbox.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "status": { "type": "string", "enum": ["pending", "acked", "all"] },
                    "role": { "type": "string" }
                }
            }
        },
        {
            "name": "kakuin_inbox_ack",
            "description": "Xác nhận đã nhận và tùy chọn phản hồi một message trong hàng đợi Inbox (idempotent).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "client": { "type": "string" },
                    "reply": { "type": "string" }
                },
                "required": ["id"]
            }
        },
        {
            "name": "kakuin_get_workflows",
            "description": "Đọc danh sách workflow user muốn áp dụng (kèm active_workflows) và danh sách sub-agent hiệu lực.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "user": { "type": "string", "description": "ID hồ sơ user (tùy chọn, mặc định 'default')." }
                }
            }
        },
        {
            "name": "kakuin_report_activity",
            "description": "Báo cáo trực tiếp hành động của agent/sub-agent để hiển thị real-time trên Kakuin UI (có thể đồng bộ trạng thái task trong run).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "role": { "type": "string", "description": "Vai trò thực hiện (vd: main, requirements, implementer, reviewer, security, verifier)." },
                    "agent": { "type": "string", "description": "Tên IDE agent (vd: cursor-agent, claude-code, antigravity)." },
                    "action": { "type": "string", "description": "Hành động ngắn gọn đang làm." },
                    "status": { "type": "string", "enum": ["working", "idle", "pass", "fail", "veto", "blocked"] },
                    "detail": { "type": "string", "description": "Chi tiết thêm về kết quả hoặc lý do." },
                    "file": { "type": "string", "description": "File đang chỉnh/kiểm tra (tùy chọn)." },
                    "run": { "type": "string", "description": "Mã run (tùy chọn)." },
                    "task": { "type": "string", "description": "Mã task trong run (tùy chọn, vd: T1)." },
                    "workflow_id": { "type": "string", "description": "ID workflow đang áp dụng (tùy chọn)." },
                    "step_id": { "type": "string", "description": "ID step trong workflow (tùy chọn, vd: s2)." }
                },
                "required": ["action"]
            }
        },
        {
            "name": "kakuin_task_update",
            "description": "Cập nhật trạng thái task trong run hiện tại hoặc run chỉ định (pending|working|pass|fail|veto|rework).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run (bỏ trống để lấy run mới nhất)." },
                    "task_id": { "type": "string", "description": "Mã task (vd: T1)." },
                    "status": { "type": "string", "enum": ["pending", "working", "pass", "fail", "veto", "rework"] },
                    "summary": { "type": "string", "description": "Tóm tắt tiến độ hoặc kết quả." }
                },
                "required": ["task_id", "status"]
            }
        },
        {
            "name": "kakuin_submit_verdict",
            "description": "Gửi verdict (kèm bằng chứng AC-n) cho task trong run; tuân thủ Maker ≠ Checker và quyền VETO.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run (bỏ trống để lấy run mới nhất)." },
                    "task_id": { "type": "string" },
                    "role": { "type": "string" },
                    "status": { "type": "string", "enum": ["pass", "fail", "veto", "needs_info"] },
                    "summary": { "type": "string" },
                    "evidence": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "ac": { "type": "string" },
                                "type": { "type": "string", "enum": ["test", "log", "note"] },
                                "ref": { "type": "string" }
                            }
                        }
                    }
                },
                "required": ["task_id", "role", "status"]
            }
        },
        {
            "name": "kakuin_update_spec",
            "description": "Cập nhật SPEC.md của run và chạy lại AC trace.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run (bỏ trống để lấy run mới nhất)." },
                    "spec_md": { "type": "string", "description": "Nội dung Markdown của SPEC.md chứa các mã AC-n." }
                },
                "required": ["spec_md"]
            }
        },
        {
            "name": "kakuin_git_diff",
            "description": "Xem git diff hiện tại của workspace kèm kết quả kiểm tra Spec Scope Guard và danh sách checkpoint.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string", "description": "Mã run để lấy scope từ SPEC.md (tùy chọn)." }
                }
            }
        },
        {
            "name": "kakuin_checkpoint",
            "description": "Tạo Git checkpoint an toàn (ref pinned trong refs/kakuin/checkpoints/*) trước khi sửa lớn.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "label": { "type": "string", "description": "Mô tả ngắn cho checkpoint." },
                    "role": { "type": "string" },
                    "run": { "type": "string" }
                }
            }
        },
        {
            "name": "kakuin_scope_check",
            "description": "Kiểm tra danh sách file thay đổi có nằm trong phạm vi allowed_paths / không vi phạm forbidden_paths của SPEC và active workflows.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run": { "type": "string" },
                    "files": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Danh sách file cần kiểm tra (bỏ trống để tự lấy từ git status)."
                    }
                }
            }
        },
        {
            "name": "kakuin_worktree_list",
            "description": "Liệt kê các Git worktree cô lập đang quản lý dưới .team/worktrees/.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "kakuin_worktree_create",
            "description": "Tạo Git worktree cô lập trên nhánh kakuin/<id> để chạy agent song song không đè file.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "base": { "type": "string" }
                },
                "required": ["id"]
            }
        },
        {
            "name": "kakuin_worktree_gate",
            "description": "Chạy kiểm tra xác định (kakuin gate) độc lập bên trong một Git worktree cô lập.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "tier": { "type": "string", "enum": ["low", "standard", "high"] },
                    "allow_unverified": { "type": "boolean" }
                },
                "required": ["id"]
            }
        }
    ])
}

fn call_tool(w: &Path, name: &str, args: &Value) -> Value {
    match name {
        "kakuin_get_state" => {
            let run = args["run"].as_str().map(String::from);
            tool_text(&workflow::state_value(w, run, None), false)
        }
        "kakuin_jev" => {
            let task = args["task"].as_str().unwrap_or("").trim();
            if task.is_empty() {
                return tool_text(&json!({"error": "Thiếu tham số task"}), true);
            }
            tool_text(&engine::eval_jev(w, task), false)
        }
        "kakuin_plan" => {
            let tier = args["tier"].as_str().unwrap_or("standard");
            if !matches!(tier, "low" | "standard" | "high") {
                return tool_text(
                    &json!({"error": "tier phải là low | standard | high"}),
                    true,
                );
            }
            tool_text(&engine::default_plan(w, tier), false)
        }
        "kakuin_new_run" => {
            let task = args["task"].as_str().unwrap_or("").trim();
            if task.is_empty() {
                return tool_text(&json!({"error": "Thiếu tham số task"}), true);
            }
            let req_tier = args["tier"]
                .as_str()
                .filter(|t| matches!(*t, "low" | "standard" | "high"));
            match workflow::create_run(w, task, req_tier) {
                Ok(val) => tool_text(&val, false),
                Err(e) => tool_text(&json!({"error": e}), true),
            }
        }
        "kakuin_gate" => {
            let tier = args["tier"].as_str().unwrap_or("standard");
            let allow = args["allow_unverified"].as_bool().unwrap_or(false);
            match engine::eval_gate(w, tier, allow) {
                Ok((code, val)) => tool_text(&val, code != 0),
                Err(e) => tool_text(&json!({"error": e}), true),
            }
        }
        "kakuin_trace" => {
            let (spec_p, verdicts_p, run_id) = match (
                args["spec"].as_str(),
                args["verdicts"].as_str(),
            ) {
                (Some(s), Some(v)) => {
                    let (Some(sp), Some(vp)) =
                        (security::safe_rel_path(w, s), security::safe_rel_path(w, v))
                    else {
                        return tool_text(
                            &json!({"error": "Đường dẫn spec hoặc verdicts không hợp lệ (chỉ nhận đường dẫn tương đối trong workspace)"}),
                            true,
                        );
                    };
                    (sp, vp, None)
                }
                _ => {
                    let runs = workflow::list_runs(w);
                    let rid = args["run"]
                        .as_str()
                        .map(String::from)
                        .or_else(|| runs.last().cloned());
                    let Some(rid) = rid else {
                        return tool_text(&json!({"error": "Chưa có run nào để trace"}), true);
                    };
                    if !security::safe_run_id(&rid) {
                        return tool_text(&json!({"error": "Mã run không hợp lệ"}), true);
                    }
                    let d = team(w).join("runs").join(&rid);
                    if !d.is_dir() {
                        return tool_text(&json!({"error": "Không tìm thấy thư mục run"}), true);
                    }
                    (d.join("SPEC.md"), d.join("verdicts"), Some(rid))
                }
            };
            let (code, mut val) = engine::eval_trace(w, &spec_p, &verdicts_p);
            if let (Some(rid), Some(obj)) = (run_id, val.as_object_mut()) {
                obj.insert("run".into(), json!(rid));
            }
            tool_text(&val, code != 0)
        }
        "kakuin_emit_event" => {
            let raw_ty = args["type"].as_str().unwrap_or("").trim();
            if raw_ty.is_empty()
                || raw_ty.len() > 40
                || !raw_ty
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                return tool_text(&json!({"error": "type không hợp lệ"}), true);
            }
            let mut fields = serde_json::Map::new();
            for k in ["role", "task", "status", "summary", "run", "source"] {
                if let Some(v) = args[k].as_str().filter(|s| !s.is_empty()) {
                    fields.insert(k.into(), json!(v.chars().take(240).collect::<String>()));
                }
            }
            let ev_val = Value::Object(fields);
            emit(w, raw_ty, ev_val.clone());
            db::record_event(
                w,
                ev_val["run"].as_str(),
                raw_ty,
                ev_val["role"].as_str(),
                &ev_val,
            );
            let (_, next) = events_read(w, 0);
            tool_text(
                &json!({"ok": true, "type": raw_ty, "next_offset": next}),
                false,
            )
        }
        "kakuin_inbox_read" => {
            let st = args["status"].as_str();
            let role = args["role"].as_str();
            tool_text(&bridge::read_inbox(w, st, role), false)
        }
        "kakuin_inbox_ack" => {
            let id = args["id"].as_str().unwrap_or("").trim();
            if id.is_empty() {
                return tool_text(&json!({"error": "Thiếu tham số id"}), true);
            }
            let client = args["client"].as_str().unwrap_or("mcp");
            let reply = args["reply"].as_str();
            match bridge::ack_inbox(w, id, client, reply) {
                Ok(val) => tool_text(&val, false),
                Err(e) => tool_text(&json!({"error": e}), true),
            }
        }
        "kakuin_get_workflows" => {
            let user = args["user"].as_str();
            tool_text(&workflow::workflows_with_roles(w, user), false)
        }
        "kakuin_report_activity" => match db::record_agent_activity(w, args) {
            Ok(val) => tool_text(&val, false),
            Err((code, msg)) => tool_text(&json!({"error": msg, "code": code}), true),
        },
        "kakuin_task_update" => {
            let runs = workflow::list_runs(w);
            let Some(run_id) = args["run"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .map(String::from)
                .or_else(|| runs.last().cloned())
            else {
                return tool_text(&json!({"error": "Chưa có run nào để cập nhật task"}), true);
            };
            let task_id = args["task_id"].as_str().unwrap_or("");
            let status = args["status"].as_str().unwrap_or("");
            let summary = args["summary"].as_str().unwrap_or("");
            match db::update_task(w, &run_id, task_id, status, summary) {
                Ok(val) => tool_text(&val, false),
                Err(msg) => tool_text(&json!({"error": msg}), true),
            }
        }
        "kakuin_submit_verdict" => {
            let runs = workflow::list_runs(w);
            let Some(run_id) = args["run"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .map(String::from)
                .or_else(|| runs.last().cloned())
            else {
                return tool_text(&json!({"error": "Chưa có run nào để gửi verdict"}), true);
            };
            let task_id = args["task_id"].as_str().unwrap_or("");
            let role = args["role"].as_str().unwrap_or("");
            let status = args["status"].as_str().unwrap_or("");
            let summary = args["summary"].as_str().unwrap_or("");
            let evidence = &args["evidence"];
            match db::upsert_verdict(w, &run_id, task_id, role, status, summary, evidence) {
                Ok(val) => tool_text(&val, false),
                Err((code, msg)) => tool_text(&json!({"error": msg, "code": code}), true),
            }
        }
        "kakuin_update_spec" => {
            let runs = workflow::list_runs(w);
            let Some(run_id) = args["run"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .map(String::from)
                .or_else(|| runs.last().cloned())
            else {
                return tool_text(&json!({"error": "Chưa có run nào để cập nhật SPEC"}), true);
            };
            let spec_md = args["spec_md"].as_str().unwrap_or("");
            match db::update_spec(w, &run_id, spec_md) {
                Ok(val) => tool_text(&val, false),
                Err(msg) => tool_text(&json!({"error": msg}), true),
            }
        }
        "kakuin_git_diff" => {
            let run = args["run"].as_str();
            tool_text(&workflow::git_diff_with_scope(w, run), false)
        }
        "kakuin_checkpoint" => {
            let label = args["label"].as_str().unwrap_or("");
            let role = args["role"].as_str();
            let run = args["run"].as_str();
            match workflow::create_checkpoint(w, label, role, run) {
                Ok(val) => tool_text(&val, false),
                Err((code, msg)) => tool_text(&json!({"error": msg, "code": code}), true),
            }
        }
        "kakuin_scope_check" => {
            let run = args["run"].as_str();
            let files: Option<Vec<String>> = args["files"].as_array().map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            });
            let res = workflow::check_scope(w, run, files.as_deref());
            let ok = res["ok"].as_bool() == Some(true);
            tool_text(&res, !ok)
        }
        "kakuin_worktree_list" => tool_text(&workflow::list_worktrees(w), false),
        "kakuin_worktree_create" => {
            let id = args["id"].as_str().unwrap_or("");
            let base = args["base"].as_str();
            match workflow::create_worktree(w, id, base) {
                Ok(val) => tool_text(&val, false),
                Err((code, msg)) => tool_text(&json!({"error": msg, "code": code}), true),
            }
        }
        "kakuin_worktree_gate" => {
            let id = args["id"].as_str().unwrap_or("");
            let tier = args["tier"].as_str().unwrap_or("standard");
            let allow = args["allow_unverified"].as_bool().unwrap_or(false);
            match workflow::gate_worktree(w, id, tier, allow) {
                Ok((code, val)) => tool_text(&val, code != 0),
                Err((code, msg)) => tool_text(&json!({"error": msg, "code": code}), true),
            }
        }
        _ => tool_text(
            &json!({"error": format!("Tool không tồn tại: {}", name)}),
            true,
        ),
    }
}

fn resources_list() -> Value {
    json!({
        "resources": [
            {
                "uri": "kakuin://state",
                "name": "Kakuin State",
                "description": "Trạng thái tổng hợp runs/tier/plan/verdicts/trace",
                "mimeType": "application/json"
            },
            {
                "uri": "kakuin://events",
                "name": "Kakuin Events",
                "description": "Log sự kiện .team/events.ndjson",
                "mimeType": "application/json"
            },
            {
                "uri": "kakuin://inbox",
                "name": "Kakuin Inbox Queue",
                "description": "Hàng đợi chỉ thị 2 chiều từ Web UI và IDE",
                "mimeType": "application/json"
            },
            {
                "uri": "kakuin://workflows",
                "name": "Kakuin Workflows",
                "description": "Các workflow người dùng cấu hình và muốn áp dụng vào agent/sub-agent",
                "mimeType": "application/json"
            },
            {
                "uri": "kakuin://activity",
                "name": "Kakuin Live Activity",
                "description": "Trạng thái live và lịch sử hành động của các agent/sub-agent qua MCP",
                "mimeType": "application/json"
            }
        ]
    })
}

fn prompts_list(w: &Path) -> Value {
    let mut prompts = vec![json!({
        "name": "kakuin:apply-active-workflows",
        "description": "Áp dụng toàn bộ workflow đang active cùng danh sách sub-agent hiệu lực vào IDE agent.",
        "arguments": [
            { "name": "user", "description": "ID hồ sơ user (mặc định 'default')", "required": false }
        ]
    })];
    let wf_doc = db::list_workflows(w);
    if let Some(arr) = wf_doc["workflows"].as_array() {
        for wf in arr {
            let id = wf["id"].as_str().unwrap_or("");
            if id.is_empty() {
                continue;
            }
            prompts.push(json!({
                "name": format!("workflow:{}", id),
                "description": wf["description"].as_str().unwrap_or(wf["name"].as_str().unwrap_or(id)),
                "arguments": [
                    { "name": "user", "description": "ID hồ sơ user (mặc định 'default')", "required": false }
                ]
            }));
        }
    }
    json!({ "prompts": prompts })
}

fn read_resource(w: &Path, uri: &str) -> Result<Value, String> {
    let text = match uri {
        "kakuin://state" => workflow::state_value(w, None, None).to_string(),
        "kakuin://events" => {
            let (ev, next) = events_read(w, 0);
            json!({"events": ev, "next": next}).to_string()
        }
        "kakuin://inbox" => bridge::read_inbox(w, Some("all"), None).to_string(),
        "kakuin://workflows" => workflow::workflows_with_roles(w, None).to_string(),
        "kakuin://activity" => db::list_agent_activities(w, 50).to_string(),
        _ => return Err(format!("Resource không tồn tại: {}", uri)),
    };
    let _ = fs::metadata(team(w));
    Ok(json!({
        "contents": [{
            "uri": uri,
            "mimeType": "application/json",
            "text": text,
        }]
    }))
}

pub fn serve(w: &Path) -> i32 {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line in stdin.lock().lines() {
        let Ok(raw) = line else {
            break;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(_) => {
                write_rpc(&mut out, &rpc_err(&Value::Null, -32700, "Parse error"));
                continue;
            }
        };
        let Some(id) = req.get("id").cloned() else {
            // Notification (không có id): không trả response.
            continue;
        };
        let method = req["method"].as_str().unwrap_or("");
        let params = &req["params"];

        let resp = match method {
            "initialize" => {
                let req_ver = params["protocolVersion"].as_str().unwrap_or("2024-11-05");
                let ver = if req_ver == "2025-03-26" {
                    "2025-03-26"
                } else {
                    "2024-11-05"
                };
                rpc_ok(
                    &id,
                    json!({
                        "protocolVersion": ver,
                        "capabilities": {
                            "tools": {},
                            "resources": {},
                            "prompts": {}
                        },
                        "serverInfo": {
                            "name": "kakuin",
                            "version": env!("CARGO_PKG_VERSION"),
                        }
                    }),
                )
            }
            "ping" => rpc_ok(&id, json!({})),
            "tools/list" => rpc_ok(&id, json!({"tools": tools_schema()})),
            "tools/call" => {
                let tname = params["name"].as_str().unwrap_or("");
                let targs = &params["arguments"];
                rpc_ok(&id, call_tool(w, tname, targs))
            }
            "resources/list" => rpc_ok(&id, resources_list()),
            "resources/read" => {
                let uri = params["uri"].as_str().unwrap_or("");
                match read_resource(w, uri) {
                    Ok(res) => rpc_ok(&id, res),
                    Err(msg) => rpc_err(&id, -32602, &msg),
                }
            }
            "prompts/list" => rpc_ok(&id, prompts_list(w)),
            "prompts/get" => {
                let pname = params["name"].as_str().unwrap_or("");
                let user = params["arguments"]["user"].as_str();
                if pname == "kakuin:apply-active-workflows" {
                    match workflow::render_workflow_prompt(w, None, user) {
                        Ok(res) => rpc_ok(&id, res),
                        Err(msg) => rpc_err(&id, -32602, &msg),
                    }
                } else if let Some(rest) = pname.strip_prefix("workflow:") {
                    match workflow::render_workflow_prompt(w, Some(rest), user) {
                        Ok(res) => rpc_ok(&id, res),
                        Err(msg) => rpc_err(&id, -32602, &msg),
                    }
                } else {
                    rpc_err(&id, -32602, &format!("Prompt không tồn tại: {}", pname))
                }
            }
            _ => rpc_err(&id, -32601, &format!("Method not found: {}", method)),
        };
        write_rpc(&mut out, &resp);
    }
    0
}
