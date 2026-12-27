//! HTTP REST route handlers for GET, POST, PUT, PATCH, and embedded static assets.
use super::{
    protocol::{authorize_write, ctype, header_val, query, reply, reply_json, HttpRequest},
    sse::handle_sse,
};
use crate::{
    app::workflow,
    core::{security, util::*},
    domain::{connect, engine, hooks, init},
    infra::{bridge, db},
};
use serde_json::{json, Map, Value};
use std::{
    net::TcpStream,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

struct GateBusyGuard(Arc<AtomicBool>);
impl Drop for GateBusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub(super) fn handle_write(
    s: &mut TcpStream,
    w: &Path,
    path: &str,
    q: &str,
    req: &HttpRequest,
    bridge_state: &Arc<bridge::BridgeState>,
) {
    let method = req.method.as_str();
    let headers = req.headers.as_slice();
    let body = req.body.as_slice();
    let origin = header_val(headers, "origin");
    let auth_kind = match authorize_write(headers, &bridge_state.token) {
        Ok(k) => k,
        Err((code, msg)) => return reply_json(s, code, &json!({"error": msg}), origin),
    };
    let payload: Value = if body.is_empty() {
        json!({})
    } else {
        match serde_json::from_slice(body) {
            Ok(v) => v,
            Err(_) => return reply_json(s, 400, &json!({"error": "JSON không hợp lệ"}), origin),
        }
    };

    // Dynamic routes under /api/worktrees/<id>/...
    if let Some(rest) = path.strip_prefix("/api/worktrees/") {
        let segs: Vec<&str> = rest.split('/').filter(|x| !x.is_empty()).collect();
        if segs.len() == 2 && segs[1] == "gate" && method == "POST" {
            let tier = payload["tier"].as_str().unwrap_or("standard");
            let allow_unverified = payload["allow_unverified"].as_bool().unwrap_or(false);
            return match workflow::gate_worktree(w, segs[0], tier, allow_unverified) {
                Ok((_, val)) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 2 && segs[1] == "merge" && method == "POST" {
            let tier = payload["tier"].as_str().unwrap_or("standard");
            let allow_unverified = payload["allow_unverified"].as_bool().unwrap_or(false);
            let commit_msg = payload["commit_message"].as_str();
            return match workflow::merge_worktree(w, segs[0], tier, allow_unverified, commit_msg) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 1 && method == "DELETE" {
            let force = query(q, "force").as_deref() == Some("1")
                || payload["force"].as_bool().unwrap_or(false);
            return match workflow::remove_worktree(w, segs[0], force) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
    }

    // Dynamic routes under /api/runner/jobs/<id>/cancel
    if let Some(rest) = path.strip_prefix("/api/runner/jobs/") {
        let segs: Vec<&str> = rest.split('/').filter(|x| !x.is_empty()).collect();
        if segs.len() == 2 && segs[1] == "cancel" && method == "POST" {
            return match workflow::cancel_runner_job(w, segs[0]) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
    }

    // Dynamic routes under /api/workflows/<id>/...
    if let Some(rest) = path.strip_prefix("/api/workflows/") {
        let segs: Vec<&str> = rest.split('/').filter(|x| !x.is_empty()).collect();
        if segs.len() == 2 && segs[1] == "toggle" && method == "PATCH" {
            let active = payload["active"].as_bool().unwrap_or(true);
            return match db::set_workflow_active(w, segs[0], active) {
                Ok(val) => reply_json(s, 200, &json!({"ok": true, "workflow": val}), origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 2 && segs[1] == "apply" && method == "POST" {
            return match workflow::apply_workflow(w, segs[0], auth_kind) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 1 && method == "DELETE" {
            return match db::delete_workflow(w, segs[0]) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
    }

    // Dynamic routes under /api/runs/<id>/...
    if let Some(rest) = path.strip_prefix("/api/runs/") {
        let segs: Vec<&str> = rest.split('/').filter(|x| !x.is_empty()).collect();
        if let Some(run_id) = segs.first() {
            if run_id.contains('%') || !security::safe_run_id(run_id) {
                return reply_json(s, 400, &json!({"error": "Mã run không hợp lệ"}), origin);
            }
        }
        if segs.len() == 2 && segs[1] == "spec" && method == "PATCH" {
            let spec_md = payload["spec_md"].as_str().unwrap_or("");
            return match db::update_spec(w, segs[0], spec_md) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err(msg) => reply_json(s, 404, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 3 && segs[1] == "tasks" && method == "PATCH" {
            let status = payload["status"].as_str().unwrap_or("");
            let summary = payload["summary"].as_str().unwrap_or("");
            return match db::update_task(w, segs[0], segs[2], status, summary) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err(msg) => reply_json(s, 400, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 2 && segs[1] == "verdicts" && method == "POST" {
            let task_id = payload["task_id"].as_str().unwrap_or("");
            let role = payload["role"].as_str().unwrap_or("");
            let status = payload["status"].as_str().unwrap_or("");
            let summary = payload["summary"].as_str().unwrap_or("");
            let evidence = &payload["evidence"];
            return match db::upsert_verdict(w, segs[0], task_id, role, status, summary, evidence) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
        if segs.len() == 2 && segs[1] == "rework" && method == "POST" {
            let reason = payload["reason"]
                .as_str()
                .unwrap_or("Rework requested via UI");
            return match db::trigger_rework(w, segs[0], reason) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            };
        }
    }

    match (method, path) {
        ("POST", "/api/jev") => {
            let task = payload["task"].as_str().unwrap_or("").trim();
            let answers = payload.get("answers").cloned().unwrap_or_else(|| json!({}));
            reply_json(
                s,
                200,
                &engine::eval_jev_with_answers(w, task, &answers),
                origin,
            );
        }
        ("POST", "/api/runs") => {
            let task = payload["task"].as_str().unwrap_or("").trim();
            let req_tier = payload["tier"]
                .as_str()
                .filter(|t| matches!(*t, "low" | "standard" | "high"));
            let answers = payload.get("answers");
            let spec_md = payload["spec_md"].as_str().unwrap_or("");
            match workflow::create_run_ext(w, task, req_tier, answers, spec_md) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err(msg) => reply_json(s, 400, &json!({"error": msg}), origin),
            }
        }
        ("PUT", "/api/project/checks") => {
            let Some(cmds) = payload["commands"].as_object() else {
                return reply_json(s, 400, &json!({"error": "Thiếu object commands"}), origin);
            };
            let mut clean = Map::new();
            let allowed = ["build", "lint", "test", "coverage", "sast", "sca"];
            for (k, v) in cmds {
                if !allowed.contains(&k.as_str()) {
                    continue;
                }
                if let Some(cmd) = v.as_str() {
                    let t = cmd.trim();
                    if !t.is_empty() {
                        clean.insert(k.clone(), json!(t.chars().take(300).collect::<String>()));
                    }
                }
            }
            let ppath = team(w).join("project.json");
            let mut existing = read_json(&ppath).unwrap_or_else(|| json!({}));
            if !existing.is_object() {
                existing = json!({});
            }
            existing["commands"] = Value::Object(clean.clone());
            if let Err(e) = write(&ppath, &pretty(&existing)) {
                return reply_json(s, 500, &json!({"error": e.to_string()}), origin);
            }
            reply_json(s, 200, &json!({"ok": true, "commands": clean}), origin);
        }
        ("POST", "/api/gate") => {
            let tier = payload["tier"].as_str().unwrap_or("standard");
            let allow_unverified = payload["allow_unverified"].as_bool().unwrap_or(false);
            let run_id = payload["run_id"]
                .as_str()
                .filter(|r| security::safe_run_id(r));
            if bridge_state
                .gate_busy
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
            {
                return reply_json(
                    s,
                    409,
                    &json!({"error": "Đang chạy gate, vui lòng đợi hoàn tất."}),
                    origin,
                );
            }
            let _guard = GateBusyGuard(bridge_state.gate_busy.clone());
            match engine::eval_gate(w, tier, allow_unverified) {
                Ok((code, mut val)) => {
                    let gid = db::record_gate_run(
                        w,
                        run_id,
                        tier,
                        allow_unverified,
                        code,
                        &val["results"],
                    );
                    if let Some(obj) = val.as_object_mut() {
                        obj.insert("gate_run_id".into(), json!(gid));
                        obj.insert("exit_code".into(), json!(code));
                    }
                    db::record_event(w, run_id, "gate", Some("verifier"), &val);
                    reply_json(s, 200, &val, origin)
                }
                Err(msg) => reply_json(s, 400, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/trace") => {
            let runs = workflow::list_runs(w);
            let run_id = payload["run"]
                .as_str()
                .map(String::from)
                .or_else(|| runs.last().cloned());
            let Some(run_id) = run_id else {
                return reply_json(
                    s,
                    404,
                    &json!({"error": "Chưa có run nào để trace."}),
                    origin,
                );
            };
            if !security::safe_run_id(&run_id) {
                return reply_json(s, 400, &json!({"error": "Mã run không hợp lệ."}), origin);
            }
            let run_dir = team(w).join("runs").join(&run_id);
            if !run_dir.is_dir() {
                return reply_json(
                    s,
                    404,
                    &json!({"error": "Không tìm thấy thư mục run."}),
                    origin,
                );
            }
            let (_, mut val) =
                engine::eval_trace(w, &run_dir.join("SPEC.md"), &run_dir.join("verdicts"));
            if let Some(obj) = val.as_object_mut() {
                obj.insert("run".into(), json!(run_id));
            }
            let ev_payload = json!({
                "run": run_id,
                "ok": val["ok"],
                "missing": val["missing"],
                "vetoed": val["vetoed"],
            });
            emit(w, "trace", ev_payload.clone());
            db::record_event(w, Some(&run_id), "trace", Some("verifier"), &ev_payload);
            reply_json(s, 200, &val, origin);
        }
        ("POST", "/api/roles/check-pair") => {
            let maker = payload["maker"].as_str().unwrap_or("");
            let checker = payload["checker"].as_str().unwrap_or("");
            let roles_cfg = cfg(w, "config/roles.json");
            let checker_veto = roles_cfg["roles"][checker]["veto"]
                .as_bool()
                .unwrap_or(false);
            let same = !maker.is_empty() && maker == checker;
            let status = if same {
                "blocked"
            } else if checker_veto {
                "ok"
            } else {
                "warn"
            };
            let message = if same {
                "Vi phạm Maker ≠ Checker: một role không được tự kiểm tra bài mình làm."
            } else if checker_veto {
                "Hợp lệ: người kiểm độc lập và có quyền VETO."
            } else {
                "Khác role nhưng người kiểm chưa có quyền VETO."
            };
            reply_json(
                s,
                200,
                &json!({
                    "ok": !same,
                    "status": status,
                    "maker": maker,
                    "checker": checker,
                    "checker_veto": checker_veto,
                    "message": message,
                }),
                origin,
            );
        }
        ("PUT", "/api/subagents/config") => {
            let user_id = payload["user"].as_str().unwrap_or("default");
            let empty_obj = json!({});
            let empty_arr = json!([]);
            let overrides = payload.get("overrides").unwrap_or(&empty_obj);
            let custom_roles = payload.get("custom_roles").unwrap_or(&empty_arr);
            match db::save_user_subagents(w, user_id, overrides, custom_roles) {
                Ok(_) => match workflow::subagent_config_payload(w, Some(user_id)) {
                    Ok(mut out) => {
                        if let Some(obj) = out.as_object_mut() {
                            obj.insert("ok".into(), json!(true));
                        }
                        reply_json(s, 200, &out, origin);
                    }
                    Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
                },
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("DELETE", "/api/subagents/config") => {
            let user_id = query(q, "user")
                .or_else(|| payload["user"].as_str().map(String::from))
                .unwrap_or_else(|| "default".into());
            match db::delete_user_subagents(w, &user_id) {
                Ok(()) => match workflow::subagent_config_payload(w, Some(&user_id)) {
                    Ok(mut out) => {
                        if let Some(obj) = out.as_object_mut() {
                            obj.insert("ok".into(), json!(true));
                            obj.insert("reset".into(), json!(true));
                        }
                        reply_json(s, 200, &out, origin);
                    }
                    Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
                },
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/init") => {
            let ai = payload["ai"].as_str().unwrap_or("auto");
            let force = payload["force"].as_bool().unwrap_or(false);
            let dry_run = payload["dry_run"].as_bool().unwrap_or(true);
            let user_id = payload["user"].as_str();
            let rep = init::init_report_for_user(w, ai, force, dry_run, user_id);
            let code = if rep["ok"].as_bool() == Some(true) {
                200
            } else {
                400
            };
            reply_json(s, code, &rep, origin);
        }
        ("POST", "/api/hooks") => {
            let action = payload["action"].as_str().unwrap_or("status");
            let ai = payload["ai"].as_str().unwrap_or("all");
            let shared = payload["shared"].as_bool().unwrap_or(false);
            let dry_run = payload["dry_run"].as_bool().unwrap_or(false);
            let list: Vec<String> = if ai == "all" {
                vec!["claude".into(), "antigravity".into()]
            } else {
                ai.split(',')
                    .map(|x| x.trim().to_string())
                    .filter(|t| t == "claude" || t == "antigravity")
                    .collect()
            };
            let abs_w = w.canonicalize().unwrap_or_else(|_| w.to_path_buf());
            let mut results = Map::new();
            for t in list {
                let msg = match action {
                    "install" => hooks::install(&t, &abs_w, shared, dry_run),
                    "uninstall" => hooks::uninstall(&t, &abs_w, shared, dry_run),
                    _ => hooks::status(&t, &abs_w, shared),
                };
                results.insert(t, json!(msg));
            }
            reply_json(
                s,
                200,
                &json!({"ok": true, "action": action, "dry_run": dry_run, "results": results}),
                origin,
            );
        }
        ("POST", "/api/message") => {
            let text = payload["text"].as_str().unwrap_or("").trim();
            if text.is_empty() {
                return reply_json(
                    s,
                    400,
                    &json!({"error": "Nội dung tin nhắn đang trống."}),
                    origin,
                );
            }
            let role = payload["role"].as_str().unwrap_or("main");
            let kind = payload["kind"].as_str().unwrap_or("directive");
            let run_opt = payload["run"].as_str().map(String::from);
            let item = bridge::push_inbox(w, role, kind, text, run_opt, auth_kind);
            reply_json(
                s,
                200,
                &json!({
                    "ok": true,
                    "id": item["id"],
                    "role": item["role"],
                    "text": item["text"],
                    "kind": item["kind"],
                    "run": item["run"],
                    "inbox": item["inbox"],
                }),
                origin,
            );
        }
        ("POST", "/api/inbox/ack") => {
            let id = payload["id"].as_str().unwrap_or("").trim();
            if id.is_empty() {
                return reply_json(s, 400, &json!({"error": "Thiếu message id."}), origin);
            }
            let client = payload["client"].as_str().unwrap_or("ide");
            let reply_txt = payload["reply"].as_str();
            match bridge::ack_inbox(w, id, client, reply_txt) {
                Ok(item) => reply_json(s, 200, &json!({"ok": true, "message": item}), origin),
                Err(msg) => reply_json(s, 404, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/events") => {
            let raw_ty = payload["type"].as_str().unwrap_or("").trim();
            if raw_ty.is_empty()
                || raw_ty.len() > 40
                || !raw_ty
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                return reply_json(
                    s,
                    400,
                    &json!({"error": "Loại sự kiện (type) không hợp lệ."}),
                    origin,
                );
            }
            let mut fields = match payload.get("data").cloned() {
                Some(Value::Object(m)) => m,
                _ => Map::new(),
            };
            for k in ["role", "task", "status", "summary", "run", "source", "file"] {
                if let Some(v) = payload[k].as_str().filter(|s| !s.is_empty()) {
                    fields.insert(k.into(), json!(v.chars().take(240).collect::<String>()));
                }
            }
            if !fields.contains_key("source") {
                fields.insert("source".into(), json!(auth_kind));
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
            reply_json(
                s,
                200,
                &json!({"ok": true, "type": raw_ty, "next_offset": next}),
                origin,
            );
        }
        ("POST", "/api/ide/register") => {
            let client = payload["client"].as_str().unwrap_or("vscode");
            let name = payload["name"].as_str().unwrap_or(client);
            let version = payload["version"].as_str().unwrap_or("");
            let workspace = payload["workspace"].as_str().unwrap_or("");
            let caps: Vec<String> = payload["capabilities"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(|s| s.chars().take(32).collect()))
                        .take(16)
                        .collect()
                })
                .unwrap_or_default();
            let sess = bridge_state
                .ide
                .register(client, name, version, workspace, caps);
            emit(
                w,
                "ide_connected",
                json!({
                    "session_id": sess["id"],
                    "client": sess["client"],
                    "name": sess["name"],
                }),
            );
            reply_json(s, 200, &json!({"ok": true, "session": sess}), origin);
        }
        ("PUT", "/api/workflows") => match db::upsert_workflow(w, &payload) {
            Ok(val) => reply_json(s, 200, &json!({"ok": true, "workflow": val}), origin),
            Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
        },
        ("POST", "/api/activity") => match db::record_agent_activity(w, &payload) {
            Ok(val) => reply_json(s, 200, &val, origin),
            Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
        },
        ("POST", "/api/git/checkpoint") => {
            let label = payload["label"].as_str().unwrap_or("");
            let role = payload["role"].as_str();
            let run_id = payload["run"].as_str();
            match workflow::create_checkpoint(w, label, role, run_id) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/git/rollback") => {
            let id = payload["id"]
                .as_str()
                .or_else(|| payload["checkpoint_id"].as_str())
                .unwrap_or("");
            match workflow::rollback_checkpoint(w, id) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/scope/check") => {
            let run_id = payload["run"].as_str();
            let files: Option<Vec<String>> = payload["files"].as_array().map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            });
            reply_json(
                s,
                200,
                &workflow::check_scope(w, run_id, files.as_deref()),
                origin,
            )
        }
        ("POST", "/api/worktrees") => {
            let id = payload["id"].as_str().unwrap_or("");
            let base = payload["base"].as_str();
            match workflow::create_worktree(w, id, base) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/runner/dispatch") => match workflow::dispatch_runner(w, &payload) {
            Ok(val) => reply_json(s, 200, &val, origin),
            Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
        },
        ("POST", "/api/ide/connect") => {
            let ide = payload["ide"].as_str().unwrap_or("").trim();
            let disconnect = payload["disconnect"].as_bool().unwrap_or(false);
            let dry_run = payload["dry_run"].as_bool().unwrap_or(false);
            let with_hooks = payload["with_hooks"].as_bool().unwrap_or(false);
            match connect::connect_one(ide, w, disconnect, dry_run) {
                Ok(mut val) => {
                    if with_hooks && (ide == "claude" || ide == "antigravity") {
                        let abs_w = w.canonicalize().unwrap_or_else(|_| w.to_path_buf());
                        let hook_msg = if disconnect {
                            hooks::uninstall(ide, &abs_w, false, dry_run)
                        } else {
                            hooks::install(ide, &abs_w, false, dry_run)
                        };
                        if let Some(obj) = val.as_object_mut() {
                            obj.insert("hook_result".into(), json!(hook_msg));
                        }
                    }
                    if !dry_run {
                        emit(
                            w,
                            if disconnect {
                                "ide_disconnected"
                            } else {
                                "ide_configured"
                            },
                            json!({
                                "ide": ide,
                                "action": val["action"],
                                "config_path": val["config_path"],
                            }),
                        );
                    }
                    reply_json(s, 200, &val, origin)
                }
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        ("POST", "/api/ide/heartbeat") => {
            let id = payload["session_id"]
                .as_str()
                .or_else(|| payload["id"].as_str())
                .unwrap_or("");
            let active_file = payload["active_file"].as_str().map(String::from);
            let diagnostics = payload.get("diagnostics").cloned();
            if bridge_state.ide.heartbeat(id, active_file, diagnostics) {
                reply_json(s, 200, &json!({"ok": true}), origin);
            } else {
                reply_json(
                    s,
                    404,
                    &json!({"error": "Phiên IDE không tồn tại hoặc đã hết hạn."}),
                    origin,
                );
            }
        }
        _ => reply_json(s, 404, &json!({"error": "not found"}), origin),
    }
}

pub(super) fn handle_get(
    s: &mut TcpStream,
    w: &Path,
    path: &str,
    q: &str,
    headers: &[(String, String)],
    origin: Option<&str>,
    bridge_state: &Arc<bridge::BridgeState>,
) {
    if let Some(run_id) = path.strip_prefix("/api/runs/") {
        let run_id = run_id.trim_end_matches('/');
        if !run_id.is_empty() && !run_id.contains('/') {
            if run_id.contains('%') || !security::safe_run_id(run_id) {
                return reply_json(s, 400, &json!({"error": "Mã run không hợp lệ"}), origin);
            }
            return match db::get_run_detail(w, run_id) {
                Some(val) => reply_json(s, 200, &val, origin),
                None => reply_json(s, 404, &json!({"error": "Không tìm thấy run."}), origin),
            };
        }
    }
    match path {
        "/api/health" => reply_json(
            s,
            200,
            &json!({
                "ok": true,
                "version": env!("CARGO_PKG_VERSION"),
                "protocol": "kakuin-bridge/1",
                "pid": std::process::id(),
                "workdir": w.to_string_lossy(),
                "db_path": ".team/kakuin.db.json",
                "ide_sessions": bridge_state.ide.list().len(),
                "pending_inbox": bridge::pending_inbox_count(w),
            }),
            origin,
        ),
        "/api/state" => reply_json(
            s,
            200,
            &workflow::state_value(w, query(q, "run"), Some(bridge_state)),
            origin,
        ),
        "/api/runs" => reply_json(s, 200, &json!({"runs": db::list_runs_summary(w)}), origin),
        "/api/project/checks" => {
            let proj = read_json(&team(w).join("project.json")).unwrap_or_else(|| json!({}));
            let gates = cfg(w, "config/gates.json");
            reply_json(
                s,
                200,
                &json!({
                    "commands": proj.get("commands").cloned().unwrap_or_else(|| json!({})),
                    "tiers": gates["tiers"],
                }),
                origin,
            )
        }
        "/api/gates/history" => {
            let limit = query(q, "limit")
                .and_then(|v| v.parse().ok())
                .unwrap_or(20)
                .min(100);
            reply_json(
                s,
                200,
                &json!({"history": db::list_gate_runs(w, limit)}),
                origin,
            )
        }
        "/api/roles" => {
            let user = query(q, "user");
            match workflow::roles_payload(w, user.as_deref()) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        "/api/subagents/config" => {
            let user = query(q, "user");
            match workflow::subagent_config_payload(w, user.as_deref()) {
                Ok(val) => reply_json(s, 200, &val, origin),
                Err((code, msg)) => reply_json(s, code, &json!({"error": msg}), origin),
            }
        }
        "/api/doctor" => reply_json(s, 200, &workflow::doctor_report(w), origin),
        "/api/events" => {
            let (ev, next) = events_read(
                w,
                query(q, "since").and_then(|v| v.parse().ok()).unwrap_or(0),
            );
            reply_json(s, 200, &json!({"events": ev, "next": next}), origin)
        }
        "/api/stream" => handle_sse(s, w, q, headers, origin),
        "/api/inbox" => {
            let st = query(q, "status");
            let role = query(q, "role");
            reply_json(
                s,
                200,
                &bridge::read_inbox(w, st.as_deref(), role.as_deref()),
                origin,
            )
        }
        "/api/git/diff" => {
            let run = query(q, "run");
            reply_json(
                s,
                200,
                &workflow::git_diff_with_scope(w, run.as_deref()),
                origin,
            )
        }
        "/api/worktrees" => reply_json(s, 200, &workflow::list_worktrees(w), origin),
        "/api/runner/jobs" => reply_json(s, 200, &workflow::list_runner_jobs(w), origin),
        "/api/workflows" => reply_json(s, 200, &db::list_workflows(w), origin),
        "/api/activity" => {
            let limit = query(q, "limit")
                .and_then(|v| v.parse().ok())
                .unwrap_or(50)
                .min(200);
            reply_json(s, 200, &db::list_agent_activities(w, limit), origin)
        }
        "/api/ide/connectors" => reply_json(s, 200, &connect::status_all(w), origin),
        "/api/ide/sessions" => reply_json(
            s,
            200,
            &json!({"sessions": bridge_state.ide.list()}),
            origin,
        ),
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
                Some((n, b)) if !rel.contains("..") => reply(s, 200, ctype(n), b),
                _ if WEB.is_empty() => reply(
                    s,
                    200,
                    "text/plain; charset=utf-8",
                    "Giao diện chưa được nhúng: chạy `npm run build` trong site/ rồi `cargo build`.\nAPI vẫn dùng được: /api/state, /api/events".as_bytes(),
                ),
                _ => reply(s, 404, "text/plain", b"not found"),
            }
        }
    }
}
