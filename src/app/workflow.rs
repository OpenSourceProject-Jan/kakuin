//! L2.5 app: điều phối use-case dùng chung giữa HTTP adapter và MCP adapter.
//! Không phụ thuộc ngược lên `crate::adapters`.
use crate::{
    core::{security, util::*},
    domain::{engine, hooks, init, scope},
    infra::{bridge, db, git, runner, worktree},
};
use serde_json::{json, Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub fn list_runs(w: &Path) -> Vec<String> {
    db::list_run_ids(w)
}

pub fn create_run_ext(
    w: &Path,
    task: &str,
    req_tier: Option<&str>,
    answers: Option<&Value>,
    spec_md: &str,
) -> Result<Value, String> {
    let task: String = task.trim().chars().take(2000).collect();
    if task.is_empty() {
        return Err("Thiếu mô tả yêu cầu (task)".into());
    }
    let ans_val = answers.cloned().unwrap_or_else(|| json!({}));
    let mut jev = engine::eval_jev_with_answers(w, &task, &ans_val);
    let tier = req_tier
        .filter(|t| matches!(*t, "low" | "standard" | "high"))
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
    if runs_root.join(&run_id).exists() || db::get_run_detail(w, &run_id).is_some() {
        let mut n = 1u32;
        while runs_root.join(format!("{}-{}", run_id, n)).exists()
            || db::get_run_detail(w, &format!("{}-{}", run_id, n)).is_some()
        {
            n += 1;
        }
        run_id = format!("{}-{}", run_id, n);
    }
    let default_spec = if spec_md.trim().is_empty() {
        format!(
            "# {}\n- AC-1: Yêu cầu cốt lõi hoàn tất và có bằng chứng kiểm thử\n",
            task
        )
    } else {
        spec_md.to_string()
    };
    db::create_run_record(w, &run_id, &task, &tier, &jev, &plan, &default_spec)?;

    let payload = json!({"run": run_id, "task": task, "tier": tier});
    emit(w, "run_start", payload.clone());
    db::record_event(w, Some(&run_id), "run_start", Some("main"), &payload);

    Ok(json!({
        "run": run_id,
        "tier": tier,
        "jev": jev,
        "plan": plan,
        "spec_md": default_spec,
        "command": format!("/team-dev {}", task),
    }))
}

pub fn create_run(w: &Path, task: &str, req_tier: Option<&str>) -> Result<Value, String> {
    create_run_ext(w, task, req_tier, None, "")
}

pub fn state_value(
    w: &Path,
    run: Option<String>,
    bridge_state: Option<&bridge::BridgeState>,
) -> Value {
    db::sync_from_disk(w);
    let t = team(w).join("runs");
    let runs = list_runs(w);
    let run = run
        .filter(|r| security::safe_run_id(r) && runs.contains(r))
        .or_else(|| runs.last().cloned());
    let (mut tier, mut plan, mut jev, mut acs, mut report, mut spec, mut trace, mut verdicts) = (
        Value::Null,
        Value::Null,
        Value::Null,
        json!([]),
        Value::Null,
        Value::Null,
        Value::Null,
        Map::new(),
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

    let ide_sessions = bridge_state.map(|b| b.ide.list()).unwrap_or_default();
    let pending_inbox = bridge::pending_inbox_count(w);
    let wf_doc = db::list_workflows(w);
    let act_doc = db::list_agent_activities(w, 20);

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
        "ide_sessions": ide_sessions,
        "pending_inbox": pending_inbox,
        "active_workflows": wf_doc["active_workflows"],
        "live_agents": act_doc["live_agents"],
        "db_path": ".team/kakuin.db.json",
    })
}

pub fn roles_payload(w: &Path, user_id: Option<&str>) -> Result<Value, (u16, String)> {
    let uid = user_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("default");
    let user_cfg = db::get_user_subagents(w, uid)?;
    let users = db::list_subagent_users(w);
    let overrides = user_cfg["overrides"].as_object();
    let rcfg = cfg(w, "config/roles.json");
    let stats = db::role_stats(w);
    let empty_stats =
        || json!({"total_tasks": 0, "passed": 0, "vetoes": 0, "working": 0, "last_active": null});

    let merge_role = |id: &str, v: &Value, is_exp: bool| -> Value {
        let ov = overrides.and_then(|m| m.get(id)).and_then(Value::as_object);
        let default_enabled = !is_exp;
        let default_veto = if is_exp {
            false
        } else {
            v["veto"].as_bool().unwrap_or(false)
        };
        let model = ov
            .and_then(|o| o.get("model"))
            .and_then(Value::as_str)
            .or_else(|| v["model"].as_str())
            .unwrap_or("flash");
        let veto = ov
            .and_then(|o| o.get("veto"))
            .and_then(Value::as_bool)
            .unwrap_or(default_veto);
        let enabled = ov
            .and_then(|o| o.get("enabled"))
            .and_then(Value::as_bool)
            .unwrap_or(default_enabled);
        let display_name = ov
            .and_then(|o| o.get("display_name"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let custom_instructions = ov
            .and_then(|o| o.get("custom_instructions"))
            .and_then(Value::as_str)
            .unwrap_or("");
        json!({
            "id": id,
            "model": model,
            "veto": veto,
            "prompt": v["prompt"],
            "experimental": is_exp,
            "custom": false,
            "enabled": enabled,
            "customized": ov.is_some(),
            "display_name": if display_name.is_empty() { Value::Null } else { json!(display_name) },
            "custom_instructions": custom_instructions,
            "stats": stats.get(id).cloned().unwrap_or_else(empty_stats),
        })
    };

    let mut core = Vec::new();
    if let Some(m) = rcfg["roles"].as_object() {
        for (id, v) in m {
            core.push(merge_role(id, v, false));
        }
    }
    let mut experimental = Vec::new();
    if let Some(m) = rcfg["experimental"].as_object() {
        for (id, v) in m {
            experimental.push(merge_role(id, v, true));
        }
    }
    let mut custom = Vec::new();
    if let Some(arr) = user_cfg["custom_roles"].as_array() {
        for c in arr {
            let id = c["id"].as_str().unwrap_or("");
            custom.push(json!({
                "id": id,
                "model": c["model"],
                "veto": c["veto"].as_bool().unwrap_or(false),
                "prompt": format!(".team/users/{}/subagents.json#{}", uid, id),
                "experimental": false,
                "custom": true,
                "enabled": c["enabled"].as_bool().unwrap_or(true),
                "customized": true,
                "display_name": c["display_name"],
                "description": c["description"],
                "custom_instructions": c["custom_instructions"],
                "stats": stats.get(id).cloned().unwrap_or_else(empty_stats),
            }));
        }
    }
    Ok(json!({
        "user": user_cfg["user"],
        "users": users,
        "core": core,
        "experimental": experimental,
        "custom": custom,
        "max_rework": 2,
    }))
}

pub fn subagent_config_payload(w: &Path, user_id: Option<&str>) -> Result<Value, (u16, String)> {
    let uid = user_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("default");
    let cfg_doc = db::get_user_subagents(w, uid)?;
    let roles = roles_payload(w, Some(uid))?;
    let mut effective_roles: Vec<Value> = Vec::new();
    for key in ["core", "experimental", "custom"] {
        if let Some(arr) = roles[key].as_array() {
            effective_roles.extend(arr.iter().cloned());
        }
    }
    Ok(json!({
        "user": cfg_doc["user"],
        "users": roles["users"],
        "overrides": cfg_doc["overrides"],
        "custom_roles": cfg_doc["custom_roles"],
        "updated_at": cfg_doc["updated_at"],
        "effective_roles": effective_roles,
        "max_rework": 2,
    }))
}

pub fn doctor_report(root: &Path) -> Value {
    let mut checks = init::workspace_doctor_checks(root);
    let db_exists = db::db_path(root).exists();
    checks.push(json!({
        "id": "db",
        "label": ".team/kakuin.db.json",
        "status": if db_exists { "OK" } else { "WARN" },
        "ok": db_exists,
        "detail": if db_exists {
            "DB nhúng sẵn sàng".to_string()
        } else {
            "Chưa khởi tạo (tự tạo khi tạo run/gate đầu tiên)".to_string()
        },
    }));

    let hooks_status = json!({
        "claude": hooks::status("claude", root, false),
        "antigravity": hooks::status("antigravity", root, false),
    });

    let fails = checks.iter().filter(|c| c["status"] == "FAIL").count();
    let warns = checks.iter().filter(|c| c["status"] == "WARN").count();
    json!({
        "ok": fails == 0,
        "fails": fails,
        "warns": warns,
        "checks": checks,
        "hooks": hooks_status,
        "db_path": ".team/kakuin.db.json",
    })
}

pub fn workflows_with_roles(w: &Path, user_id: Option<&str>) -> Value {
    let wf_doc = db::list_workflows(w);
    let roles = roles_payload(w, user_id).unwrap_or_else(|_| json!({}));
    json!({
        "workflows": wf_doc["workflows"],
        "active_workflows": wf_doc["active_workflows"],
        "user": roles["user"],
        "roles": {
            "core": roles["core"],
            "experimental": roles["experimental"],
            "custom": roles["custom"],
        },
    })
}

pub fn apply_workflow(w: &Path, id: &str, source: &str) -> Result<Value, (u16, String)> {
    let wf = db::set_workflow_active(w, id, true)?;
    let name = wf["name"].as_str().unwrap_or(id);
    let tier = wf["tier"].as_str().unwrap_or("standard");
    let steps_txt = wf["steps"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|s| {
                    format!(
                        "{} (@{}: {})",
                        s["id"].as_str().unwrap_or("s"),
                        s["role"].as_str().unwrap_or("main"),
                        s["title"].as_str().unwrap_or("")
                    )
                })
                .collect::<Vec<_>>()
                .join(" -> ")
        })
        .unwrap_or_default();
    let rules_txt = wf["rules"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join("; ")
        })
        .unwrap_or_default();
    let directive = format!(
        "Apply workflow '{}' [{}] (tier={}). Steps: {}. Rules: {}. Report progress via kakuin_report_activity.",
        name, id, tier, steps_txt, rules_txt
    );
    let active_run = list_runs(w).last().cloned();
    let inbox_item = bridge::push_inbox(
        w,
        "main",
        "workflow",
        &directive,
        active_run.clone(),
        source,
    );
    let ev = json!({
        "workflow_id": id,
        "name": name,
        "tier": tier,
        "inbox_id": inbox_item["id"],
        "run": active_run,
        "source": source,
    });
    emit(w, "workflow_applied", ev.clone());
    db::record_event(
        w,
        active_run.as_deref(),
        "workflow_applied",
        Some("main"),
        &ev,
    );
    Ok(json!({
        "ok": true,
        "workflow": wf,
        "inbox_message": inbox_item,
    }))
}

pub fn render_workflow_prompt(
    w: &Path,
    workflow_id: Option<&str>,
    user_id: Option<&str>,
) -> Result<Value, String> {
    let wf_doc = db::list_workflows(w);
    let all = wf_doc["workflows"].as_array().cloned().unwrap_or_default();
    let selected: Vec<Value> = if let Some(target) = workflow_id {
        let hit = all
            .into_iter()
            .find(|x| x["id"].as_str() == Some(target))
            .ok_or_else(|| format!("Không tìm thấy workflow '{}'", target))?;
        vec![hit]
    } else {
        let active: Vec<Value> = all
            .iter()
            .filter(|x| x["active"].as_bool() == Some(true))
            .cloned()
            .collect();
        if active.is_empty() {
            all.into_iter().take(1).collect()
        } else {
            active
        }
    };

    let mut lines = vec![
        "# Kakuin Agent Workflow Instructions".to_string(),
        String::new(),
        "You are connected to Kakuin via MCP. Keep the live Kakuin UI synchronized with every meaningful action:".to_string(),
        "- Call `kakuin_report_activity` when starting, progressing, blocking, or finishing any step (`role`, `agent`, `action`, `status`, `detail`, optional `file`, `run`, `task`, `workflow_id`, `step_id`).".to_string(),
        "- Call `kakuin_task_update` / `kakuin_submit_verdict` / `kakuin_update_spec` when working inside a Run.".to_string(),
        "- Call `kakuin_gate` before claiming work is verified (`unverified != passed`)."
            .to_string(),
        String::new(),
    ];

    for wf in &selected {
        lines.push(format!(
            "## Workflow: {} (`{}`, tier=`{}`)",
            wf["name"].as_str().unwrap_or(""),
            wf["id"].as_str().unwrap_or(""),
            wf["tier"].as_str().unwrap_or("standard")
        ));
        if let Some(desc) = wf["description"].as_str().filter(|s| !s.is_empty()) {
            lines.push(desc.to_string());
        }
        if let Some(steps) = wf["steps"].as_array() {
            lines.push("### Steps".to_string());
            for s in steps {
                lines.push(format!(
                    "- **{}** (`@{}`{}): {}",
                    s["id"].as_str().unwrap_or(""),
                    s["role"].as_str().unwrap_or("main"),
                    if s["required"].as_bool() == Some(true) {
                        ", required"
                    } else {
                        ""
                    },
                    s["title"].as_str().unwrap_or("")
                ));
            }
        }
        if let Some(rules) = wf["rules"].as_array() {
            if !rules.is_empty() {
                lines.push("### Mandatory Rules".to_string());
                for r in rules {
                    if let Some(txt) = r.as_str() {
                        lines.push(format!("- {}", txt));
                    }
                }
            }
        }
        lines.push(String::new());
    }

    if let Ok(roles) = roles_payload(w, user_id) {
        lines.push(format!(
            "## Enabled Sub-Agents (user: `{}`)",
            roles["user"].as_str().unwrap_or("default")
        ));
        for key in ["core", "experimental", "custom"] {
            if let Some(arr) = roles[key].as_array() {
                for r in arr {
                    if r["enabled"].as_bool() == Some(false) {
                        continue;
                    }
                    let extra = r["custom_instructions"].as_str().unwrap_or("").trim();
                    let veto_mark = if r["veto"].as_bool() == Some(true) {
                        " [VETO]"
                    } else {
                        ""
                    };
                    if extra.is_empty() {
                        lines.push(format!(
                            "- `@{}` ({}){}",
                            r["id"].as_str().unwrap_or(""),
                            r["model"].as_str().unwrap_or("flash"),
                            veto_mark
                        ));
                    } else {
                        lines.push(format!(
                            "- `@{}` ({}){}: {}",
                            r["id"].as_str().unwrap_or(""),
                            r["model"].as_str().unwrap_or("flash"),
                            veto_mark,
                            extra
                        ));
                    }
                }
            }
        }
    }

    let description = selected
        .first()
        .and_then(|x| x["name"].as_str())
        .unwrap_or("Active Kakuin workflows");
    Ok(json!({
        "description": description,
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": lines.join("\n")
                }
            }
        ]
    }))
}

/// Auto-captures Claude Code / Antigravity hook payloads into BOTH `.team/events.ndjson`
/// and live `agent_activities` DB so the Office UI lights up without requiring manual MCP calls.
pub fn cmd_hook(src: &str) -> i32 {
    use std::io::Read;
    let mut s = String::new();
    let _ = std::io::stdin().read_to_string(&mut s);
    if let Ok(d) = serde_json::from_str::<Value>(&s) {
        if let Some(root) = hooks::hook_root(&d) {
            let detail = std::env::var("KAKUIN_HOOK_DETAIL")
                .map(|v| v != "0")
                .unwrap_or(true);
            let acts = hooks::parse_and_emit(src, &root, &d, detail);
            for a in acts {
                let _ = db::record_agent_activity(
                    &root,
                    &json!({
                        "role": a.role,
                        "agent": a.agent,
                        "action": a.action,
                        "status": a.status,
                        "detail": a.detail,
                        "file": a.file,
                    }),
                );
            }
        }
    }
    if src == "antigravity" {
        print!("{{}}");
    }
    0
}

fn spec_md_for_run(w: &Path, run_id: Option<&str>) -> Option<String> {
    let rid = run_id.filter(|s| !s.trim().is_empty() && security::safe_run_id(s))?;
    db::get_run_detail(w, rid)
        .and_then(|d| d["run"]["spec_md"].as_str().map(String::from))
        .or_else(|| fs::read_to_string(team(w).join("runs").join(rid).join("SPEC.md")).ok())
}

pub fn check_scope(w: &Path, run_id: Option<&str>, files_override: Option<&[String]>) -> Value {
    let spec = spec_md_for_run(w, run_id);
    let rules = scope::workspace_scope_rules(w, spec.as_deref());
    let changed = match files_override {
        Some(list) => list.to_vec(),
        None => scope::git_changed_files(w),
    };
    scope::evaluate_scope(&changed, &rules.allowed_paths, &rules.forbidden_paths)
}

pub fn git_diff_with_scope(w: &Path, run_id: Option<&str>) -> Value {
    let mut diff = git::diff_summary(w);
    let scope_res = check_scope(w, run_id, None);
    if let Some(obj) = diff.as_object_mut() {
        obj.insert("scope".into(), scope_res);
    }
    diff
}

pub fn create_checkpoint(
    w: &Path,
    label: &str,
    role: Option<&str>,
    run_id: Option<&str>,
) -> Result<Value, (u16, String)> {
    let res = git::create_checkpoint(w, label, role, run_id)?;
    let cp = &res["checkpoint"];
    let ev = json!({
        "id": cp["id"],
        "label": cp["label"],
        "role": cp["role"],
        "sha": cp["sha"],
        "run": run_id,
    });
    emit(w, "checkpoint_created", ev.clone());
    db::record_event(w, run_id, "checkpoint_created", role, &ev);
    Ok(res)
}

pub fn rollback_checkpoint(w: &Path, checkpoint_id: &str) -> Result<Value, (u16, String)> {
    let res = git::rollback_checkpoint(w, checkpoint_id)?;
    let ev = json!({
        "checkpoint_id": res["checkpoint_id"],
        "restored_ref": res["restored_ref"],
    });
    emit(w, "checkpoint_restored", ev.clone());
    db::record_event(w, None, "checkpoint_restored", Some("main"), &ev);
    Ok(res)
}

// ---------------------------------------------------------------------------
// P1: Git Worktree Manager & Active Headless Agent Runner
// ---------------------------------------------------------------------------

pub fn list_worktrees(w: &Path) -> Value {
    worktree::list_worktrees(w)
}

pub fn create_worktree(w: &Path, id: &str, base: Option<&str>) -> Result<Value, (u16, String)> {
    let res = worktree::create_worktree(w, id, base)?;
    let wt = &res["worktree"];
    let ev = json!({
        "id": wt["id"],
        "branch": wt["branch"],
        "path": wt["path"],
    });
    emit(w, "worktree_created", ev.clone());
    db::record_event(w, None, "worktree_created", Some("main"), &ev);
    Ok(res)
}

pub fn gate_worktree(
    w: &Path,
    id: &str,
    tier: &str,
    allow_unverified: bool,
) -> Result<(i32, Value), (u16, String)> {
    let (code, val) = worktree::gate_worktree(w, id, tier, allow_unverified)?;
    let ev = json!({
        "worktree_id": id,
        "tier": tier,
        "ok": code == 0,
        "exit_code": code,
    });
    emit(w, "gate", ev.clone());
    db::record_event(w, None, "gate", Some("verifier"), &ev);
    Ok((code, val))
}

pub fn merge_worktree(
    w: &Path,
    id: &str,
    tier: &str,
    allow_unverified: bool,
    commit_message: Option<&str>,
) -> Result<Value, (u16, String)> {
    let res = worktree::merge_worktree(w, id, tier, allow_unverified, commit_message)?;
    let ev = json!({
        "worktree_id": id,
        "branch": res["branch"],
        "tier": tier,
    });
    emit(w, "worktree_merged", ev.clone());
    db::record_event(w, None, "worktree_merged", Some("main"), &ev);
    Ok(res)
}

pub fn remove_worktree(w: &Path, id: &str, force: bool) -> Result<Value, (u16, String)> {
    let res = worktree::remove_worktree(w, id, force)?;
    let ev = json!({ "worktree_id": id, "branch": res["branch"] });
    emit(w, "worktree_removed", ev.clone());
    db::record_event(w, None, "worktree_removed", Some("main"), &ev);
    Ok(res)
}

pub fn cmd_worktree(w: &Path, args: &[String]) -> i32 {
    let opt_val = |k: &str| {
        args.iter()
            .position(|x| x == k)
            .and_then(|i| args.get(i + 1).map(String::as_str))
    };
    let has_flag = |k: &str| args.iter().any(|x| x == k);
    let action = args.first().map(String::as_str).unwrap_or("list");
    let as_json = has_flag("--json");
    let res: Result<Value, (u16, String)> = match action {
        "list" => Ok(list_worktrees(w)),
        "create" => {
            let id = args.get(1).map(String::as_str).unwrap_or("");
            create_worktree(w, id, opt_val("--base"))
        }
        "gate" => {
            let id = args.get(1).map(String::as_str).unwrap_or("");
            let tier = opt_val("--tier").unwrap_or("standard");
            match gate_worktree(w, id, tier, has_flag("--allow-unverified")) {
                Ok((code, val)) => {
                    println!("{}", pretty(&val));
                    return code;
                }
                Err(e) => Err(e),
            }
        }
        "merge" => {
            let id = args.get(1).map(String::as_str).unwrap_or("");
            let tier = opt_val("--tier").unwrap_or("standard");
            merge_worktree(
                w,
                id,
                tier,
                has_flag("--allow-unverified"),
                opt_val("--message"),
            )
        }
        "remove" => {
            let id = args.get(1).map(String::as_str).unwrap_or("");
            remove_worktree(w, id, has_flag("--force"))
        }
        _ => {
            eprintln!("Dùng: kakuin worktree list|create|gate|merge|remove <id>");
            return 2;
        }
    };

    match res {
        Ok(val) => {
            if as_json || action != "list" {
                println!("{}", pretty(&val));
            } else if let Some(arr) = val["worktrees"].as_array() {
                for wt in arr {
                    let mark = if wt["managed"].as_bool() == Some(true) {
                        "WT "
                    } else {
                        "TOP"
                    };
                    println!(
                        "  [{}] {:<16} {:<24} dirty={} {}",
                        mark,
                        wt["id"].as_str().unwrap_or(""),
                        wt["branch"].as_str().unwrap_or(""),
                        wt["dirty_files"].as_u64().unwrap_or(0),
                        wt["path"].as_str().unwrap_or("")
                    );
                }
            }
            0
        }
        Err((_, msg)) => {
            eprintln!("{}", msg);
            1
        }
    }
}

pub fn list_runner_jobs(w: &Path) -> Value {
    runner::list_jobs(w)
}

pub fn dispatch_runner(w: &Path, input: &Value) -> Result<Value, (u16, String)> {
    runner::dispatch_job(w, input)
}

pub fn cancel_runner_job(w: &Path, job_id: &str) -> Result<Value, (u16, String)> {
    runner::cancel_job(w, job_id)
}
