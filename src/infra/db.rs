//! Kho dữ liệu giao dịch nhúng thuần Rust (`.team/kakuin.db.json`), ghi nguyên tử (write -> sync_all -> rename).
//! Không cần C compiler, không thêm crate, tương thích MSRV 1.75.
use crate::{
    core::{security, util::*},
    domain::engine,
};
use serde_json::{json, Map, Value};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

const MAX_REWORK: i64 = 2;
const MAX_GATE_RUNS: usize = 100;
const MAX_INBOX: usize = 200;
const MAX_EVENTS: usize = 400;
const MAX_ACTIVITIES: usize = 200;

static DB_LOCK: Mutex<()> = Mutex::new(());

pub fn db_path(w: &Path) -> PathBuf {
    team(w).join("kakuin.db.json")
}

pub fn workflows_path(w: &Path) -> PathBuf {
    team(w).join("workflows.json")
}

pub fn default_workflows() -> Vec<Value> {
    vec![
        json!({
            "id": "feature-tdd-gate",
            "name": "Feature TDD + Deterministic Gate",
            "description": "Write SPEC/AC first, author failing tests, implement minimal code, independent review, and run deterministic gate before closing.",
            "tier": "standard",
            "active": true,
            "builtin": true,
            "apply_to": ["all"],
            "rules": [
                "Report live progress via kakuin_report_activity when entering/finishing each step",
                "Enforce Maker ≠ Checker: implementer never approves its own code",
                "Run kakuin_gate and attach test/log evidence before marking complete"
            ],
            "steps": [
                { "id": "s1", "title": "Draft SPEC & AC-n criteria", "role": "requirements", "required": true },
                { "id": "s2", "title": "Write failing tests from AC", "role": "test-engineer", "required": true },
                { "id": "s3", "title": "Implement minimal solution", "role": "implementer", "required": true },
                { "id": "s4", "title": "Independent code review", "role": "reviewer", "required": true },
                { "id": "s5", "title": "Run gate & trace AC evidence", "role": "verifier", "required": true }
            ]
        }),
        json!({
            "id": "bugfix-rca",
            "name": "Bugfix Root-Cause Analysis",
            "description": "Reproduce bug with a failing test first, isolate root cause, patch minimally, and verify no regression.",
            "tier": "low",
            "active": false,
            "builtin": true,
            "apply_to": ["all"],
            "rules": [
                "Reproduce failure before editing production code",
                "Report active file and root cause summary via kakuin_report_activity",
                "Pass kakuin_gate after applying fix"
            ],
            "steps": [
                { "id": "s1", "title": "Capture repro steps & root cause", "role": "requirements", "required": true },
                { "id": "s2", "title": "Add failing regression test", "role": "test-engineer", "required": true },
                { "id": "s3", "title": "Apply minimal fix", "role": "implementer", "required": true },
                { "id": "s4", "title": "Verify fix & run gate", "role": "verifier", "required": true }
            ]
        }),
        json!({
            "id": "security-high-assurance",
            "name": "Security High-Assurance Review",
            "description": "Strict threat modeling, security audit with VETO authority, release readiness check, and full AC verification.",
            "tier": "high",
            "active": false,
            "builtin": true,
            "apply_to": ["all"],
            "rules": [
                "Security and sre-release hold VETO authority over release",
                "No secrets, traversal, or unvalidated input permitted",
                "Verify every AC-n via kakuin_trace and kakuin_gate (tier: high)"
            ],
            "steps": [
                { "id": "s1", "title": "Architecture & trust boundaries", "role": "architect", "required": true },
                { "id": "s2", "title": "Threat model & security audit", "role": "security", "required": true },
                { "id": "s3", "title": "Implement hardened change", "role": "implementer", "required": true },
                { "id": "s4", "title": "Code review & edge cases", "role": "reviewer", "required": true },
                { "id": "s5", "title": "Release readiness & rollback check", "role": "sre-release", "required": true },
                { "id": "s6", "title": "Final gate & AC trace sign-off", "role": "verifier", "required": true }
            ]
        }),
    ]
}

fn empty_db() -> Value {
    json!({
        "schema_version": 1,
        "next_gate_id": 1,
        "next_event_id": 1,
        "runs": {},
        "tasks": {},
        "verdicts": {},
        "gate_runs": [],
        "inbox_messages": [],
        "events": [],
        "user_subagent_configs": {},
        "workflows": default_workflows(),
        "agent_activities": [],
        "agent_live_status": {},
    })
}

fn load_unlocked(w: &Path) -> Value {
    read_json(&db_path(w))
        .filter(|v| v.is_object() && v["runs"].is_object())
        .unwrap_or_else(empty_db)
}

fn save_unlocked(w: &Path, db: &Value) -> Result<(), String> {
    let t = team(w);
    fs::create_dir_all(&t).map_err(|e| e.to_string())?;
    let target = db_path(w);
    let tmp = t.join("kakuin.db.json.tmp");
    let raw = serde_json::to_string_pretty(db).map_err(|e| e.to_string())? + "\n";
    {
        let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        f.write_all(raw.as_bytes()).map_err(|e| e.to_string())?;
        let _ = f.sync_all();
    }
    if fs::rename(&tmp, &target).is_err() {
        // Trên Windows, rename đè lên file đang tồn tại có thể lỗi → thay thế an toàn trong DB_LOCK
        let _ = fs::remove_file(&target);
        if fs::rename(&tmp, &target).is_err() {
            fs::copy(&tmp, &target).map_err(|e| e.to_string())?;
            let _ = fs::remove_file(&tmp);
        }
    }
    Ok(())
}

fn round_ts(t: f64) -> f64 {
    (t * 1000.0).round() / 1000.0
}

fn plan_to_tasks(plan: &Value, ts: f64) -> Value {
    let wv = engine::waves(plan);
    let mut wave_map: HashMap<String, i64> = HashMap::new();
    for (idx, group) in wv.iter().enumerate() {
        for tid in group {
            wave_map.insert(tid.clone(), (idx + 1) as i64);
        }
    }
    let mut out = Vec::new();
    if let Some(arr) = plan.as_array() {
        for t in arr {
            let tid = t["id"].as_str().unwrap_or("");
            if tid.is_empty() {
                continue;
            }
            let wave = *wave_map.get(tid).unwrap_or(&1);
            out.push(json!({
                "id": tid,
                "role": t["role"].as_str().unwrap_or("implementer"),
                "mode": t["mode"].as_str().unwrap_or("build"),
                "depends_on": t.get("depends_on").cloned().unwrap_or_else(|| json!([])),
                "wave": wave,
                "status": "pending",
                "summary": "",
                "updated_at": ts,
            }));
        }
    }
    Value::Array(out)
}

fn ensure_obj<'a>(db: &'a mut Value, key: &str) -> &'a mut Map<String, Value> {
    if !db[key].is_object() {
        db[key] = json!({});
    }
    db[key].as_object_mut().unwrap()
}

fn ensure_arr<'a>(db: &'a mut Value, key: &str) -> &'a mut Vec<Value> {
    if !db[key].is_array() {
        db[key] = json!([]);
    }
    db[key].as_array_mut().unwrap()
}

fn eval_trace_for_run(w: &Path, run_id: &str, spec_md: &str) -> (Vec<String>, Value) {
    let run_dir = team(w).join("runs").join(run_id);
    let _ = fs::create_dir_all(run_dir.join("verdicts"));
    let spec_path = run_dir.join("SPEC.md");
    if !spec_md.is_empty() || !spec_path.exists() {
        let _ = write(&spec_path, spec_md);
    }
    let acs = spec_acs(spec_md);
    let (_, mut tr) = engine::eval_trace(w, &spec_path, &run_dir.join("verdicts"));
    if let Some(obj) = tr.as_object_mut() {
        obj.insert("run".into(), json!(run_id));
    }
    (acs, tr)
}

/// Đồng bộ các run do CLI tạo trong `.team/runs/<id>` vào DB nhúng.
pub fn sync_from_disk(w: &Path) {
    let Ok(_guard) = DB_LOCK.lock() else {
        return;
    };
    let mut db = load_unlocked(w);
    let mut dirty = false;

    let runs_root = team(w).join("runs");
    if let Ok(rd) = fs::read_dir(&runs_root) {
        let mut dirs: Vec<PathBuf> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .collect();
        dirs.sort();

        for dir in dirs {
            let Some(run_id) = dir.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if !security::safe_run_id(run_id) {
                continue;
            }
            let jev = read_json(&dir.join("jev.json")).unwrap_or_else(|| json!({}));
            let tier = jev["tier"]
                .as_str()
                .filter(|t| matches!(*t, "low" | "standard" | "high"))
                .unwrap_or("standard");
            let task = jev["task"].as_str().unwrap_or(run_id);
            let plan =
                read_json(&dir.join("plan.json")).unwrap_or_else(|| engine::default_plan(w, tier));
            let spec_md = fs::read_to_string(dir.join("SPEC.md")).unwrap_or_default();
            let report_md = fs::read_to_string(dir.join("REPORT.md")).unwrap_or_default();
            let ts = round_ts(now());

            if !ensure_obj(&mut db, "runs").contains_key(run_id) {
                ensure_obj(&mut db, "runs").insert(
                    run_id.to_string(),
                    json!({
                        "id": run_id,
                        "task": task,
                        "tier": tier,
                        "status": "active",
                        "jev": jev,
                        "spec_md": spec_md,
                        "report_md": report_md,
                        "rework_count": 0,
                        "max_rework": MAX_REWORK,
                        "created_at": ts,
                        "updated_at": ts,
                    }),
                );
                ensure_obj(&mut db, "tasks").insert(run_id.to_string(), plan_to_tasks(&plan, ts));
                ensure_obj(&mut db, "verdicts").insert(run_id.to_string(), json!({}));
                dirty = true;
            } else if !spec_md.is_empty() {
                let cur_empty = db["runs"][run_id]["spec_md"]
                    .as_str()
                    .unwrap_or("")
                    .is_empty();
                if cur_empty {
                    db["runs"][run_id]["spec_md"] = json!(spec_md);
                    db["runs"][run_id]["updated_at"] = json!(ts);
                    dirty = true;
                }
            }

            if let Ok(vrd) = fs::read_dir(dir.join("verdicts")) {
                for e in vrd.flatten() {
                    let p = e.path();
                    if p.extension().and_then(|s| s.to_str()) != Some("json") {
                        continue;
                    }
                    let Some(v) = read_json(&p) else {
                        continue;
                    };
                    let fb = p.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                    let tid = v["task_id"].as_str().unwrap_or(fb).to_string();
                    if tid.is_empty() {
                        continue;
                    }
                    if !db["verdicts"][run_id].is_object() {
                        ensure_obj(&mut db, "verdicts").insert(run_id.to_string(), json!({}));
                    }
                    if !db["verdicts"][run_id]
                        .as_object()
                        .unwrap()
                        .contains_key(&tid)
                    {
                        let status = v["status"].as_str().unwrap_or("needs_info");
                        let summary = v["summary"].as_str().unwrap_or("");
                        let record = json!({
                            "task_id": tid,
                            "role": v["role"].as_str().unwrap_or("verifier"),
                            "status": status,
                            "summary": summary,
                            "evidence": v.get("evidence").cloned().unwrap_or_else(|| json!([])),
                            "created_at": ts,
                        });
                        db["verdicts"][run_id]
                            .as_object_mut()
                            .unwrap()
                            .insert(tid.clone(), record);
                        if let Some(arr) = db["tasks"][run_id].as_array_mut() {
                            if let Some(t) = arr.iter_mut().find(|x| x["id"].as_str() == Some(&tid))
                            {
                                if t["status"].as_str() == Some("pending") {
                                    t["status"] = json!(status);
                                    t["summary"] = json!(summary);
                                    t["updated_at"] = json!(ts);
                                }
                            }
                        }
                        dirty = true;
                    }
                }
            }
        }
    }

    if dirty {
        let _ = save_unlocked(w, &db);
    }
}

pub fn create_run_record(
    w: &Path,
    run_id: &str,
    task: &str,
    tier: &str,
    jev: &Value,
    plan: &Value,
    spec_md: &str,
) -> Result<(), String> {
    let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut db = load_unlocked(w);
    let ts = round_ts(now());

    ensure_obj(&mut db, "runs").insert(
        run_id.to_string(),
        json!({
            "id": run_id,
            "task": task,
            "tier": tier,
            "status": "active",
            "jev": jev,
            "spec_md": spec_md,
            "report_md": "",
            "rework_count": 0,
            "max_rework": MAX_REWORK,
            "created_at": ts,
            "updated_at": ts,
        }),
    );
    ensure_obj(&mut db, "tasks").insert(run_id.to_string(), plan_to_tasks(plan, ts));
    ensure_obj(&mut db, "verdicts").insert(run_id.to_string(), json!({}));
    save_unlocked(w, &db)?;

    // Mirror ra đĩa để tương thích CLI & skills
    let run_dir = team(w).join("runs").join(run_id);
    fs::create_dir_all(run_dir.join("verdicts")).map_err(|e| e.to_string())?;
    let _ = write(&run_dir.join("jev.json"), &pretty(jev));
    let _ = write(&run_dir.join("plan.json"), &pretty(plan));
    if !spec_md.is_empty() {
        let _ = write(&run_dir.join("SPEC.md"), spec_md);
    }
    Ok(())
}

pub fn list_runs_summary(w: &Path) -> Vec<Value> {
    sync_from_disk(w);
    let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let db = load_unlocked(w);
    let Some(runs) = db["runs"].as_object() else {
        return Vec::new();
    };
    let mut list: Vec<Value> = runs
        .iter()
        .map(|(id, r)| {
            let task_count = db["tasks"][id].as_array().map(|a| a.len()).unwrap_or(0);
            let (passed_count, veto_count) = db["verdicts"][id]
                .as_object()
                .map(|m| {
                    let p = m
                        .values()
                        .filter(|v| v["status"].as_str() == Some("pass"))
                        .count();
                    let vt = m
                        .values()
                        .filter(|v| v["status"].as_str() == Some("veto"))
                        .count();
                    (p, vt)
                })
                .unwrap_or((0, 0));
            json!({
                "id": id,
                "task": r["task"],
                "tier": r["tier"],
                "status": r["status"],
                "rework_count": r["rework_count"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
                "task_count": task_count,
                "passed_count": passed_count,
                "veto_count": veto_count,
            })
        })
        .collect();
    list.sort_by(|a, b| {
        let tb = b["created_at"].as_f64().unwrap_or(0.0);
        let ta = a["created_at"].as_f64().unwrap_or(0.0);
        tb.partial_cmp(&ta)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b["id"].as_str().cmp(&a["id"].as_str()))
    });
    list.truncate(50);
    list
}

pub fn list_run_ids(w: &Path) -> Vec<String> {
    let mut ids: Vec<String> = list_runs_summary(w)
        .into_iter()
        .filter_map(|v| v["id"].as_str().map(String::from))
        .collect();
    ids.reverse();
    ids
}

pub fn get_run_detail(w: &Path, run_id: &str) -> Option<Value> {
    if !security::safe_run_id(run_id) {
        return None;
    }
    sync_from_disk(w);
    let _guard = DB_LOCK.lock().ok()?;
    let db = load_unlocked(w);
    let run = db["runs"].as_object()?.get(run_id)?.clone();
    let spec_md = run["spec_md"].as_str().unwrap_or("").to_string();

    let tasks = db["tasks"][run_id].as_array().cloned().unwrap_or_default();
    let verdicts_map = db["verdicts"][run_id]
        .as_object()
        .cloned()
        .unwrap_or_default();
    let verdicts: Vec<Value> = verdicts_map.values().cloned().collect();

    let gate_runs: Vec<Value> = db["gate_runs"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .rev()
                .filter(|g| g["run_id"].is_null() || g["run_id"].as_str() == Some(run_id))
                .take(15)
                .cloned()
                .collect()
        })
        .unwrap_or_default();

    let inbox: Vec<Value> = db["inbox_messages"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .rev()
                .filter(|m| m["run"].is_null() || m["run"].as_str() == Some(run_id))
                .take(50)
                .cloned()
                .collect()
        })
        .unwrap_or_default();

    let events: Vec<Value> = db["events"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .rev()
                .filter(|e| e["run_id"].is_null() || e["run_id"].as_str() == Some(run_id))
                .take(60)
                .map(|e| {
                    let mut p = e["payload"].clone();
                    if let Some(obj) = p.as_object_mut() {
                        obj.entry("ts".to_string())
                            .or_insert_with(|| e["ts"].clone());
                        obj.entry("type".to_string())
                            .or_insert_with(|| e["type"].clone());
                    }
                    p
                })
                .collect()
        })
        .unwrap_or_default();

    drop(_guard);
    let (acs, trace) = eval_trace_for_run(w, run_id, &spec_md);

    Some(json!({
        "run": run,
        "tasks": tasks,
        "verdicts": verdicts,
        "verdicts_map": verdicts_map,
        "acs": acs,
        "trace": trace,
        "gate_runs": gate_runs,
        "inbox": inbox,
        "events": events,
    }))
}

pub fn update_spec(w: &Path, run_id: &str, spec_md: &str) -> Result<Value, String> {
    if !security::safe_run_id(run_id) {
        return Err("Mã run không hợp lệ".into());
    }
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        if !ensure_obj(&mut db, "runs").contains_key(run_id) {
            return Err("Không tìm thấy run".into());
        }
        let ts = round_ts(now());
        db["runs"][run_id]["spec_md"] = json!(spec_md);
        db["runs"][run_id]["updated_at"] = json!(ts);
        save_unlocked(w, &db)?;
    }
    let (acs, trace) = eval_trace_for_run(w, run_id, spec_md);
    Ok(json!({
        "ok": true,
        "run_id": run_id,
        "spec_md": spec_md,
        "acs": acs,
        "trace": trace,
    }))
}

pub fn update_task(
    w: &Path,
    run_id: &str,
    task_id: &str,
    status: &str,
    summary: &str,
) -> Result<Value, String> {
    if !security::safe_run_id(run_id) || !security::safe_run_id(task_id) {
        return Err("Mã run hoặc task không hợp lệ".into());
    }
    if !matches!(
        status,
        "pending" | "working" | "pass" | "fail" | "veto" | "rework"
    ) {
        return Err("Trạng thái task không hợp lệ".into());
    }
    let summary_clean: String = summary.trim().chars().take(500).collect();
    let role: String;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        let ts = round_ts(now());
        let found = db["tasks"][run_id].as_array_mut().and_then(|arr| {
            arr.iter_mut()
                .find(|t| t["id"].as_str() == Some(task_id))
                .map(|t| {
                    t["status"] = json!(status);
                    t["summary"] = json!(summary_clean);
                    t["updated_at"] = json!(ts);
                    t["role"].as_str().unwrap_or("implementer").to_string()
                })
        });
        let Some(r) = found else {
            return Err("Không tìm thấy task trong run".into());
        };
        role = r;
        if db["runs"][run_id].is_object() {
            db["runs"][run_id]["updated_at"] = json!(ts);
        }
        save_unlocked(w, &db)?;
    }

    let ev_ty = if status == "working" {
        "task_start"
    } else {
        "task_end"
    };
    let payload = json!({
        "run": run_id,
        "task": task_id,
        "role": role,
        "status": status,
        "summary": summary_clean,
    });
    emit(w, ev_ty, payload.clone());
    record_event(w, Some(run_id), ev_ty, Some(&role), &payload);

    Ok(json!({
        "ok": true,
        "run_id": run_id,
        "task_id": task_id,
        "role": role,
        "status": status,
        "summary": summary_clean,
    }))
}

pub fn upsert_verdict(
    w: &Path,
    run_id: &str,
    task_id: &str,
    role: &str,
    status: &str,
    summary: &str,
    evidence: &Value,
) -> Result<Value, (u16, String)> {
    if !security::safe_run_id(run_id) || !security::safe_run_id(task_id) {
        return Err((400, "Mã run hoặc task không hợp lệ".into()));
    }
    if !matches!(status, "pass" | "fail" | "veto" | "needs_info") {
        return Err((400, "status phải là pass | fail | veto | needs_info".into()));
    }
    let role_clean = security::safe_ident(role, 40, "");
    if role_clean.is_empty() {
        return Err((400, "Thiếu role hợp lệ".into()));
    }
    // Bất biến Maker != Checker: chỉ role có cờ veto mới được phát VETO
    let roles_cfg = cfg(w, "config/roles.json");
    let can_veto = roles_cfg["roles"][role_clean.as_str()]["veto"]
        .as_bool()
        .unwrap_or(false);
    if status == "veto" && !can_veto {
        return Err((409, format!("Role '{}' không có quyền VETO.", role_clean)));
    }

    let summary_clean: String = summary.trim().chars().take(500).collect();
    let ev_arr = if evidence.is_array() {
        evidence.clone()
    } else {
        json!([])
    };
    let ts = round_ts(now());
    let spec_md: String;
    let v_obj = json!({
        "role": role_clean,
        "task_id": task_id,
        "status": status,
        "summary": summary_clean,
        "evidence": ev_arr,
        "created_at": ts,
    });

    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        let Some(run) = db["runs"].as_object().and_then(|m| m.get(run_id)) else {
            return Err((404, "Không tìm thấy run".into()));
        };
        spec_md = run["spec_md"].as_str().unwrap_or("").to_string();

        if !db["verdicts"][run_id].is_object() {
            ensure_obj(&mut db, "verdicts").insert(run_id.to_string(), json!({}));
        }
        db["verdicts"][run_id]
            .as_object_mut()
            .unwrap()
            .insert(task_id.to_string(), v_obj.clone());

        if let Some(arr) = db["tasks"][run_id].as_array_mut() {
            if let Some(t) = arr.iter_mut().find(|x| x["id"].as_str() == Some(task_id)) {
                t["status"] = json!(status);
                t["summary"] = json!(summary_clean);
                t["updated_at"] = json!(ts);
            }
        }
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }

    let v_path = team(w)
        .join("runs")
        .join(run_id)
        .join("verdicts")
        .join(format!("{}.json", task_id));
    let _ = write(&v_path, &pretty(&v_obj));

    let (_, trace) = eval_trace_for_run(w, run_id, &spec_md);
    let has_veto = trace["vetoed"]
        .as_array()
        .map(|a| !a.is_empty())
        .unwrap_or(false);
    let next_run_status = if has_veto {
        "vetoed"
    } else if trace["ok"].as_bool() == Some(true) {
        "sealed"
    } else {
        "active"
    };

    if let Ok(_guard) = DB_LOCK.lock() {
        let mut db = load_unlocked(w);
        if db["runs"][run_id].is_object() {
            db["runs"][run_id]["status"] = json!(next_run_status);
            db["runs"][run_id]["updated_at"] = json!(ts);
            let _ = save_unlocked(w, &db);
        }
    }

    let payload = json!({
        "run": run_id,
        "task": task_id,
        "role": role_clean,
        "status": status,
        "summary": summary_clean,
    });
    emit(w, "task_end", payload.clone());
    record_event(w, Some(run_id), "task_end", Some(&role_clean), &payload);

    Ok(json!({
        "ok": true,
        "verdict": v_obj,
        "run_status": next_run_status,
        "trace": trace,
    }))
}

pub fn trigger_rework(w: &Path, run_id: &str, reason: &str) -> Result<Value, (u16, String)> {
    if !security::safe_run_id(run_id) {
        return Err((400, "Mã run không hợp lệ".into()));
    }
    let reason_clean: String = reason.trim().chars().take(300).collect();
    let ts = round_ts(now());
    let next_round: i64;
    let mut reset_ids: Vec<String> = Vec::new();
    let mut cleared_v: Vec<String> = Vec::new();

    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        let Some(run) = db["runs"].as_object().and_then(|m| m.get(run_id)) else {
            return Err((404, "Không tìm thấy run".into()));
        };
        let cur = run["rework_count"].as_i64().unwrap_or(0);
        if cur >= MAX_REWORK {
            return Err((
                409,
                format!("Đã chạm giới hạn rework ({}/{}).", cur, MAX_REWORK),
            ));
        }
        next_round = cur + 1;

        if let Some(arr) = db["tasks"][run_id].as_array_mut() {
            for t in arr.iter_mut() {
                let role = t["role"].as_str().unwrap_or("");
                let st = t["status"].as_str().unwrap_or("");
                if matches!(role, "implementer" | "verifier") || matches!(st, "fail" | "veto") {
                    if let Some(id) = t["id"].as_str() {
                        reset_ids.push(id.to_string());
                    }
                    t["status"] = json!("rework");
                    t["summary"] = json!(reason_clean);
                    t["updated_at"] = json!(ts);
                }
            }
        }
        if let Some(vm) = db["verdicts"][run_id].as_object_mut() {
            for (k, v) in vm.iter() {
                if matches!(v["status"].as_str(), Some("fail" | "veto")) {
                    cleared_v.push(k.clone());
                }
            }
            for k in &cleared_v {
                vm.remove(k);
            }
        }
        db["runs"][run_id]["rework_count"] = json!(next_round);
        db["runs"][run_id]["status"] = json!("active");
        db["runs"][run_id]["updated_at"] = json!(ts);
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }

    for tid in cleared_v {
        let vp = team(w)
            .join("runs")
            .join(run_id)
            .join("verdicts")
            .join(format!("{}.json", tid));
        let _ = fs::remove_file(vp);
    }

    let payload = json!({
        "run": run_id,
        "round": next_round,
        "reset": reset_ids,
        "reason": reason_clean,
    });
    emit(w, "rework", payload.clone());
    record_event(w, Some(run_id), "rework", Some("main"), &payload);

    Ok(json!({
        "ok": true,
        "run_id": run_id,
        "round": next_round,
        "max_rework": MAX_REWORK,
        "reset": reset_ids,
    }))
}

pub fn record_gate_run(
    w: &Path,
    run_id: Option<&str>,
    tier: &str,
    allow_unverified: bool,
    exit_code: i32,
    results: &Value,
) -> i64 {
    let Ok(_guard) = DB_LOCK.lock() else {
        return 0;
    };
    let mut db = load_unlocked(w);
    let id = db["next_gate_id"].as_i64().unwrap_or(1);
    db["next_gate_id"] = json!(id + 1);
    let row = json!({
        "id": id,
        "run_id": run_id,
        "tier": tier,
        "allow_unverified": allow_unverified,
        "ok": exit_code == 0,
        "exit_code": exit_code,
        "results": results,
        "created_at": round_ts(now()),
    });
    let arr = ensure_arr(&mut db, "gate_runs");
    arr.push(row);
    if arr.len() > MAX_GATE_RUNS {
        let excess = arr.len() - MAX_GATE_RUNS;
        arr.drain(0..excess);
    }
    let _ = save_unlocked(w, &db);
    id
}

pub fn list_gate_runs(w: &Path, limit: usize) -> Vec<Value> {
    let Ok(_guard) = DB_LOCK.lock() else {
        return Vec::new();
    };
    let db = load_unlocked(w);
    db["gate_runs"]
        .as_array()
        .map(|arr| arr.iter().rev().take(limit).cloned().collect())
        .unwrap_or_default()
}

pub fn insert_inbox(w: &Path, item: &Value) {
    let Ok(_guard) = DB_LOCK.lock() else {
        return;
    };
    let mut db = load_unlocked(w);
    let arr = ensure_arr(&mut db, "inbox_messages");
    arr.push(item.clone());
    if arr.len() > MAX_INBOX {
        let excess = arr.len() - MAX_INBOX;
        arr.drain(0..excess);
    }
    let _ = save_unlocked(w, &db);
}

pub fn read_inbox(
    w: &Path,
    status_filter: Option<&str>,
    role_filter: Option<&str>,
) -> Option<Value> {
    let _guard = DB_LOCK.lock().ok()?;
    let db = load_unlocked(w);
    let arr = db["inbox_messages"].as_array()?;
    let pending_count = arr
        .iter()
        .filter(|m| m["status"].as_str() == Some("pending"))
        .count();
    let messages: Vec<Value> = arr
        .iter()
        .filter(|m| match status_filter {
            Some("all") | None => true,
            Some(st) => m["status"].as_str() == Some(st),
        })
        .filter(|m| match role_filter {
            Some(r) if !r.is_empty() && r != "all" => m["role"].as_str() == Some(r),
            _ => true,
        })
        .cloned()
        .collect();
    Some(json!({
        "messages": messages,
        "pending_count": pending_count,
    }))
}

pub fn ack_inbox(w: &Path, id: &str, client: &str, reply: Option<&str>) -> Result<Value, String> {
    let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut db = load_unlocked(w);
    let arr = ensure_arr(&mut db, "inbox_messages");
    let Some(item) = arr.iter_mut().find(|m| m["id"].as_str() == Some(id)) else {
        return Err("Không tìm thấy message id trong hàng đợi.".into());
    };
    if item["status"].as_str() == Some("acked") {
        let mut out = item.clone();
        if let Some(obj) = out.as_object_mut() {
            obj.insert("already_acked".into(), json!(true));
        }
        return Ok(out);
    }
    let by = security::safe_ident(client, 40, "ide");
    let at = stamp();
    let reply_clean = reply
        .map(|s| s.trim().chars().take(500).collect::<String>())
        .filter(|s| !s.is_empty());
    if let Some(obj) = item.as_object_mut() {
        obj.insert("status".into(), json!("acked"));
        obj.insert("acked_by".into(), json!(by));
        obj.insert("acked_at".into(), json!(at));
        if let Some(ref r) = reply_clean {
            obj.insert("reply".into(), json!(r));
        }
    }
    let out = item.clone();
    save_unlocked(w, &db)?;
    Ok(out)
}

pub fn pending_inbox_count(w: &Path) -> usize {
    let Ok(_guard) = DB_LOCK.lock() else {
        return 0;
    };
    let db = load_unlocked(w);
    db["inbox_messages"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter(|m| m["status"].as_str() == Some("pending"))
                .count()
        })
        .unwrap_or(0)
}

pub fn record_event(w: &Path, run_id: Option<&str>, ty: &str, role: Option<&str>, payload: &Value) {
    let Ok(_guard) = DB_LOCK.lock() else {
        return;
    };
    let mut db = load_unlocked(w);
    let id = db["next_event_id"].as_i64().unwrap_or(1);
    db["next_event_id"] = json!(id + 1);
    let row = json!({
        "id": id,
        "ts": round_ts(now()),
        "run_id": run_id,
        "type": ty,
        "role": role,
        "payload": payload,
    });
    let arr = ensure_arr(&mut db, "events");
    arr.push(row);
    if arr.len() > MAX_EVENTS {
        let excess = arr.len() - MAX_EVENTS;
        arr.drain(0..excess);
    }
    let _ = save_unlocked(w, &db);
}

pub fn role_stats(w: &Path) -> Value {
    sync_from_disk(w);
    let Ok(_guard) = DB_LOCK.lock() else {
        return json!({});
    };
    let db = load_unlocked(w);
    let mut counts: HashMap<String, (i64, i64, i64, i64, f64)> = HashMap::new();
    if let Some(tasks_by_run) = db["tasks"].as_object() {
        for arr in tasks_by_run.values().filter_map(|v| v.as_array()) {
            for t in arr {
                let role = t["role"].as_str().unwrap_or("").to_string();
                if role.is_empty() {
                    continue;
                }
                let entry = counts.entry(role).or_insert((0, 0, 0, 0, 0.0));
                entry.0 += 1;
                match t["status"].as_str().unwrap_or("") {
                    "pass" => entry.1 += 1,
                    "veto" => entry.2 += 1,
                    "working" => entry.3 += 1,
                    _ => {}
                }
                let ts = t["updated_at"].as_f64().unwrap_or(0.0);
                if ts > entry.4 {
                    entry.4 = ts;
                }
            }
        }
    }
    let mut map = Map::new();
    for (role, (total, passed, vetoes, working, last_active)) in counts {
        map.insert(
            role,
            json!({
                "total_tasks": total,
                "passed": passed,
                "vetoes": vetoes,
                "working": working,
                "last_active": if last_active > 0.0 { json!(last_active) } else { Value::Null },
            }),
        );
    }
    Value::Object(map)
}

const BUILTIN_ROLES: &[&str] = &[
    "requirements",
    "architect",
    "implementer",
    "test-engineer",
    "verifier",
    "reviewer",
    "security",
    "sre-release",
    "red-team",
    "privacy-audit",
    "perf-chaos",
    "infrasec",
    "client-sdk",
    "posix-qa",
];

fn user_subagents_path(w: &Path, uid: &str) -> PathBuf {
    team(w).join("users").join(uid).join("subagents.json")
}

fn validate_user_id(user_id: &str) -> Result<String, (u16, String)> {
    let uid = security::safe_ident(user_id, 32, "");
    if uid.is_empty() {
        return Err((
            400,
            "user_id không hợp lệ (chỉ dùng a-z, A-Z, 0-9, -, _, tối đa 32 ký tự).".into(),
        ));
    }
    Ok(uid)
}

fn valid_custom_role_id(id: &str) -> bool {
    let b = id.as_bytes();
    if b.len() < 2 || b.len() > 32 {
        return false;
    }
    if !(b[0].is_ascii_lowercase() || b[0].is_ascii_digit()) {
        return false;
    }
    b.iter()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-' || *c == b'_')
}

pub fn list_subagent_users(w: &Path) -> Vec<String> {
    let mut users: Vec<String> = vec!["default".into()];
    if let Ok(_guard) = DB_LOCK.lock() {
        let db = load_unlocked(w);
        if let Some(m) = db["user_subagent_configs"].as_object() {
            for k in m.keys() {
                if !users.contains(k) {
                    users.push(k.clone());
                }
            }
        }
    }
    let users_dir = team(w).join("users");
    if let Ok(rd) = fs::read_dir(users_dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.join("subagents.json").is_file() {
                if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                    if !security::safe_ident(name, 32, "").is_empty()
                        && !users.iter().any(|u| u == name)
                    {
                        users.push(name.to_string());
                    }
                }
            }
        }
    }
    users.sort();
    users
}

pub fn get_user_subagents(w: &Path, user_id: &str) -> Result<Value, (u16, String)> {
    let uid = validate_user_id(user_id)?;
    let from_db = {
        let Ok(_guard) = DB_LOCK.lock() else {
            return Err((500, "DB lock poisoned".into()));
        };
        let db = load_unlocked(w);
        db["user_subagent_configs"]
            .as_object()
            .and_then(|m| m.get(&uid))
            .cloned()
    };
    if let Some(v) = from_db {
        return Ok(v);
    }
    if let Some(disk) = read_json(&user_subagents_path(w, &uid)) {
        if disk.is_object() {
            return Ok(disk);
        }
    }
    Ok(json!({
        "user": uid,
        "overrides": {},
        "custom_roles": [],
        "updated_at": Value::Null,
    }))
}

pub fn save_user_subagents(
    w: &Path,
    user_id: &str,
    overrides: &Value,
    custom_roles: &Value,
) -> Result<Value, (u16, String)> {
    let uid = validate_user_id(user_id)?;
    let ov_map = overrides
        .as_object()
        .ok_or_else(|| (400, "overrides phải là object JSON.".into()))?;
    let mut clean_ov = Map::new();
    for (role_id, cfg_val) in ov_map {
        if !BUILTIN_ROLES.contains(&role_id.as_str()) {
            return Err((400, format!("Role mặc định không hợp lệ: '{}'.", role_id)));
        }
        let Some(obj) = cfg_val.as_object() else {
            return Err((400, format!("Cấu hình role '{}' phải là object.", role_id)));
        };
        // Maker != Checker invariant: implementer can never hold VETO authority.
        if role_id == "implementer" && obj.get("veto").and_then(Value::as_bool) == Some(true) {
            return Err((
                409,
                "Vi phạm Maker ≠ Checker: role 'implementer' không được cấp quyền VETO.".into(),
            ));
        }
        let mut entry = Map::new();
        if let Some(en) = obj.get("enabled").and_then(Value::as_bool) {
            entry.insert("enabled".into(), json!(en));
        }
        if let Some(model) = obj.get("model").and_then(Value::as_str) {
            if !matches!(model, "pro" | "flash" | "flash_lite") {
                return Err((400, format!("Model tier không hợp lệ: '{}'.", model)));
            }
            entry.insert("model".into(), json!(model));
        }
        if let Some(veto) = obj.get("veto").and_then(Value::as_bool) {
            entry.insert("veto".into(), json!(veto));
        }
        if let Some(dn) = obj.get("display_name").and_then(Value::as_str) {
            let trimmed: String = dn.trim().chars().take(64).collect();
            if !trimmed.is_empty() {
                entry.insert("display_name".into(), json!(trimmed));
            }
        }
        if let Some(ci) = obj.get("custom_instructions").and_then(Value::as_str) {
            let trimmed: String = ci.trim().chars().take(2000).collect();
            entry.insert("custom_instructions".into(), json!(trimmed));
        }
        if !entry.is_empty() {
            clean_ov.insert(role_id.clone(), Value::Object(entry));
        }
    }

    let cr_arr = custom_roles
        .as_array()
        .ok_or_else(|| (400, "custom_roles phải là array JSON.".into()))?;
    if cr_arr.len() > 20 {
        return Err((400, "Tối đa 20 custom sub-agent cho mỗi user.".into()));
    }
    let mut clean_cr: Vec<Value> = Vec::new();
    let mut seen_ids: Vec<String> = Vec::new();
    for item in cr_arr {
        let Some(obj) = item.as_object() else {
            return Err((400, "Mỗi custom sub-agent phải là object JSON.".into()));
        };
        let rid = obj
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        if !valid_custom_role_id(rid) {
            return Err((
                400,
                format!(
                    "ID custom sub-agent không hợp lệ: '{}' (2-32 ký tự a-z, 0-9, -, _).",
                    rid
                ),
            ));
        }
        if BUILTIN_ROLES.contains(&rid) {
            return Err((
                400,
                format!("ID '{}' trùng với role mặc định của Kakuin.", rid),
            ));
        }
        if seen_ids.iter().any(|x| x == rid) {
            return Err((400, format!("ID custom sub-agent bị trùng: '{}'.", rid)));
        }
        seen_ids.push(rid.to_string());

        let model = obj.get("model").and_then(Value::as_str).unwrap_or("flash");
        if !matches!(model, "pro" | "flash" | "flash_lite") {
            return Err((400, format!("Model tier không hợp lệ: '{}'.", model)));
        }
        let display_name: String = obj
            .get("display_name")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(64).collect())
            .filter(|s: &String| !s.is_empty())
            .unwrap_or_else(|| rid.to_string());
        let description: String = obj
            .get("description")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(240).collect())
            .unwrap_or_default();
        let custom_instructions: String = obj
            .get("custom_instructions")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(2000).collect())
            .unwrap_or_default();
        let veto = obj.get("veto").and_then(Value::as_bool).unwrap_or(false);
        let enabled = obj.get("enabled").and_then(Value::as_bool).unwrap_or(true);

        clean_cr.push(json!({
            "id": rid,
            "display_name": display_name,
            "model": model,
            "veto": veto,
            "enabled": enabled,
            "description": description,
            "custom_instructions": custom_instructions,
        }));
    }

    let ts = round_ts(now());
    let record = json!({
        "user": uid,
        "overrides": Value::Object(clean_ov),
        "custom_roles": Value::Array(clean_cr),
        "updated_at": ts,
    });

    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        ensure_obj(&mut db, "user_subagent_configs").insert(uid.clone(), record.clone());
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }

    write(&user_subagents_path(w, &uid), &pretty(&record)).map_err(|e| (500, e.to_string()))?;

    let payload = json!({
        "user": uid,
        "updated_at": ts,
    });
    emit(w, "subagents_config_updated", payload.clone());
    record_event(w, None, "subagents_config_updated", Some("main"), &payload);
    Ok(record)
}

pub fn delete_user_subagents(w: &Path, user_id: &str) -> Result<(), (u16, String)> {
    let uid = validate_user_id(user_id)?;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        ensure_obj(&mut db, "user_subagent_configs").remove(&uid);
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }
    let path = user_subagents_path(w, &uid);
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    let payload = json!({ "user": uid, "reset": true });
    emit(w, "subagents_config_updated", payload.clone());
    record_event(w, None, "subagents_config_updated", Some("main"), &payload);
    Ok(())
}

// ---------------------------------------------------------------------------
// User Workflows & Live MCP Agent Activities
// ---------------------------------------------------------------------------

fn ensure_workflows_seeded(db: &mut Value) {
    let needs_seed = !db["workflows"].is_array()
        || db["workflows"]
            .as_array()
            .map(|a| a.is_empty())
            .unwrap_or(true);
    if needs_seed {
        db["workflows"] = Value::Array(default_workflows());
    }
}

fn mirror_workflows_disk(w: &Path, workflows: &[Value]) {
    let doc = json!({
        "workflows": workflows,
        "updated_at": round_ts(now()),
    });
    let _ = write(&workflows_path(w), &pretty(&doc));
}

pub fn list_workflows(w: &Path) -> Value {
    let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut db = load_unlocked(w);
    let was_empty = !db["workflows"].is_array()
        || db["workflows"]
            .as_array()
            .map(|a| a.is_empty())
            .unwrap_or(true);
    ensure_workflows_seeded(&mut db);
    if was_empty && db_path(w).exists() {
        let _ = save_unlocked(w, &db);
    }
    let workflows = db["workflows"].as_array().cloned().unwrap_or_default();
    let active: Vec<Value> = workflows
        .iter()
        .filter(|wf| wf["active"].as_bool() == Some(true))
        .cloned()
        .collect();
    json!({
        "workflows": workflows,
        "active_workflows": active,
    })
}

pub fn upsert_workflow(w: &Path, wf: &Value) -> Result<Value, (u16, String)> {
    let obj = wf
        .as_object()
        .ok_or_else(|| (400, "Workflow phải là JSON object.".into()))?;
    let raw_id = obj
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let id = security::safe_ident(raw_id, 48, "");
    if id.is_empty() {
        return Err((
            400,
            "ID workflow không hợp lệ (a-z, A-Z, 0-9, -, _, tối đa 48 ký tự).".into(),
        ));
    }
    let name: String = obj
        .get("name")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(120).collect())
        .unwrap_or_default();
    if name.is_empty() {
        return Err((400, "Thiếu tên workflow (name).".into()));
    }
    let description: String = obj
        .get("description")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(400).collect())
        .unwrap_or_default();
    let tier = obj
        .get("tier")
        .and_then(Value::as_str)
        .unwrap_or("standard");
    if !matches!(tier, "low" | "standard" | "high") {
        return Err((400, "tier phải là low | standard | high.".into()));
    }
    let active = obj.get("active").and_then(Value::as_bool).unwrap_or(false);

    let steps_in = obj
        .get("steps")
        .and_then(Value::as_array)
        .ok_or_else(|| (400, "steps phải là mảng JSON.".into()))?;
    if steps_in.len() > 20 {
        return Err((400, "Tối đa 20 bước (steps) cho mỗi workflow.".into()));
    }
    let mut clean_steps = Vec::with_capacity(steps_in.len());
    for (idx, st) in steps_in.iter().enumerate() {
        let Some(so) = st.as_object() else {
            return Err((400, "Mỗi step phải là JSON object.".into()));
        };
        let fallback_sid = format!("s{}", idx + 1);
        let sid = security::safe_ident(
            so.get("id")
                .and_then(Value::as_str)
                .unwrap_or(&fallback_sid),
            32,
            &fallback_sid,
        );
        let title: String = so
            .get("title")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(160).collect())
            .unwrap_or_default();
        if title.is_empty() {
            return Err((400, format!("Bước '{}' thiếu title.", sid)));
        }
        let role = security::safe_ident(
            so.get("role")
                .and_then(Value::as_str)
                .unwrap_or("implementer"),
            40,
            "implementer",
        );
        let required = so.get("required").and_then(Value::as_bool).unwrap_or(true);
        clean_steps.push(json!({
            "id": sid,
            "title": title,
            "role": role,
            "required": required,
        }));
    }

    let rules: Vec<Value> = obj
        .get("rules")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    v.as_str()
                        .map(|s| s.trim().chars().take(240).collect::<String>())
                })
                .filter(|s| !s.is_empty())
                .take(20)
                .map(|s| json!(s))
                .collect()
        })
        .unwrap_or_default();

    let apply_to: Vec<Value> = obj
        .get("apply_to")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| security::safe_ident(s, 40, "")))
                .filter(|s| !s.is_empty())
                .take(16)
                .map(|s| json!(s))
                .collect()
        })
        .filter(|v: &Vec<Value>| !v.is_empty())
        .unwrap_or_else(|| vec![json!("all")]);

    let clean_paths = |key: &str| -> Vec<Value> {
        obj.get(key)
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| {
                        v.as_str()
                            .map(|s| s.trim().chars().take(160).collect::<String>())
                    })
                    .filter(|s| !s.is_empty())
                    .take(30)
                    .map(|s| json!(s))
                    .collect()
            })
            .unwrap_or_default()
    };
    let allowed_paths = clean_paths("allowed_paths");
    let forbidden_paths = clean_paths("forbidden_paths");

    let ts = round_ts(now());
    let saved_wf: Value;
    let all_wfs: Vec<Value>;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        ensure_workflows_seeded(&mut db);
        let arr = ensure_arr(&mut db, "workflows");
        let is_builtin = arr
            .iter()
            .find(|x| x["id"].as_str() == Some(id.as_str()))
            .and_then(|x| x["builtin"].as_bool())
            .unwrap_or(false);
        let record = json!({
            "id": id,
            "name": name,
            "description": description,
            "tier": tier,
            "active": active,
            "builtin": is_builtin,
            "apply_to": apply_to,
            "allowed_paths": allowed_paths,
            "forbidden_paths": forbidden_paths,
            "rules": rules,
            "steps": clean_steps,
            "updated_at": ts,
        });
        if let Some(pos) = arr
            .iter()
            .position(|x| x["id"].as_str() == Some(id.as_str()))
        {
            arr[pos] = record.clone();
        } else {
            arr.push(record.clone());
        }
        all_wfs = arr.clone();
        saved_wf = record;
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }

    mirror_workflows_disk(w, &all_wfs);
    let payload = json!({ "id": id, "name": name, "active": active, "tier": tier });
    emit(w, "workflow_updated", payload.clone());
    record_event(w, None, "workflow_updated", Some("main"), &payload);
    Ok(saved_wf)
}

pub fn set_workflow_active(w: &Path, id: &str, active: bool) -> Result<Value, (u16, String)> {
    let cid = security::safe_ident(id, 48, "");
    if cid.is_empty() {
        return Err((400, "ID workflow không hợp lệ.".into()));
    }
    let ts = round_ts(now());
    let updated: Value;
    let all_wfs: Vec<Value>;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        ensure_workflows_seeded(&mut db);
        let arr = ensure_arr(&mut db, "workflows");
        let Some(pos) = arr
            .iter()
            .position(|x| x["id"].as_str() == Some(cid.as_str()))
        else {
            return Err((404, format!("Không tìm thấy workflow '{}'.", cid)));
        };
        arr[pos]["active"] = json!(active);
        arr[pos]["updated_at"] = json!(ts);
        updated = arr[pos].clone();
        all_wfs = arr.clone();
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }
    mirror_workflows_disk(w, &all_wfs);
    let payload = json!({ "id": cid, "active": active });
    emit(w, "workflow_updated", payload.clone());
    record_event(w, None, "workflow_updated", Some("main"), &payload);
    Ok(updated)
}

pub fn delete_workflow(w: &Path, id: &str) -> Result<Value, (u16, String)> {
    let cid = security::safe_ident(id, 48, "");
    if cid.is_empty() {
        return Err((400, "ID workflow không hợp lệ.".into()));
    }
    let all_wfs: Vec<Value>;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        ensure_workflows_seeded(&mut db);
        let arr = ensure_arr(&mut db, "workflows");
        let Some(pos) = arr
            .iter()
            .position(|x| x["id"].as_str() == Some(cid.as_str()))
        else {
            return Err((404, format!("Không tìm thấy workflow '{}'.", cid)));
        };
        if arr[pos]["builtin"].as_bool() == Some(true) {
            return Err((
                409,
                format!(
                    "Không thể xóa workflow mặc định '{}'. Hãy tắt active thay thế.",
                    cid
                ),
            ));
        }
        arr.remove(pos);
        all_wfs = arr.clone();
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }
    mirror_workflows_disk(w, &all_wfs);
    let payload = json!({ "id": cid, "deleted": true });
    emit(w, "workflow_updated", payload.clone());
    record_event(w, None, "workflow_updated", Some("main"), &payload);
    Ok(json!({ "ok": true, "deleted": cid }))
}

pub fn record_agent_activity(w: &Path, input: &Value) -> Result<Value, (u16, String)> {
    let obj = input
        .as_object()
        .ok_or_else(|| (400, "Activity payload phải là JSON object.".into()))?;
    let role = security::safe_ident(
        obj.get("role").and_then(Value::as_str).unwrap_or("main"),
        40,
        "main",
    );
    let agent: String = obj
        .get("agent")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(64).collect())
        .filter(|s: &String| !s.is_empty())
        .unwrap_or_else(|| "ide-agent".into());
    let action: String = obj
        .get("action")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(120).collect())
        .unwrap_or_default();
    if action.is_empty() {
        return Err((400, "Thiếu mô tả hành động (action).".into()));
    }
    let status = obj
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("working");
    if !matches!(
        status,
        "working" | "idle" | "pass" | "fail" | "veto" | "blocked"
    ) {
        return Err((
            400,
            "status phải là working | idle | pass | fail | veto | blocked.".into(),
        ));
    }
    let detail: String = obj
        .get("detail")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(500).collect())
        .unwrap_or_default();
    let file: Option<String> = obj
        .get("file")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(240).collect::<String>())
        .filter(|s| !s.is_empty());
    let run_id: Option<String> = obj
        .get("run")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && security::safe_run_id(s))
        .map(String::from);
    let task_id: Option<String> = obj
        .get("task")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && security::safe_run_id(s))
        .map(String::from);
    let workflow_id: Option<String> = obj
        .get("workflow_id")
        .and_then(Value::as_str)
        .map(|s| security::safe_ident(s, 48, ""))
        .filter(|s| !s.is_empty());
    let step_id: Option<String> = obj
        .get("step_id")
        .and_then(Value::as_str)
        .map(|s| security::safe_ident(s, 32, ""))
        .filter(|s| !s.is_empty());

    let ts = round_ts(now());
    let act_id = format!("act-{}", (ts * 1000.0) as i64);
    let entry = json!({
        "id": act_id,
        "ts": ts,
        "role": role,
        "agent": agent,
        "action": action,
        "status": status,
        "detail": detail,
        "file": file,
        "run": run_id,
        "task": task_id,
        "workflow_id": workflow_id,
        "step_id": step_id,
    });

    let mut synced_task = false;
    {
        let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut db = load_unlocked(w);
        let acts = ensure_arr(&mut db, "agent_activities");
        acts.push(entry.clone());
        if acts.len() > MAX_ACTIVITIES {
            let drain = acts.len() - MAX_ACTIVITIES;
            acts.drain(0..drain);
        }
        ensure_obj(&mut db, "agent_live_status").insert(role.clone(), entry.clone());

        if let (Some(rid), Some(tid)) = (run_id.as_deref(), task_id.as_deref()) {
            if matches!(status, "working" | "pass" | "fail" | "veto") {
                if let Some(arr) = db["tasks"][rid].as_array_mut() {
                    if let Some(t) = arr.iter_mut().find(|x| x["id"].as_str() == Some(tid)) {
                        t["status"] = json!(status);
                        let summary_text = if detail.is_empty() { &action } else { &detail };
                        t["summary"] = json!(summary_text);
                        t["updated_at"] = json!(ts);
                        synced_task = true;
                    }
                }
            }
        }
        save_unlocked(w, &db).map_err(|e| (500, e))?;
    }

    let summary_ev = if detail.is_empty() {
        format!("[{}] {}", agent, action)
    } else {
        format!("[{}] {} — {}", agent, action, detail)
    };
    let ev_payload = json!({
        "id": act_id,
        "role": role,
        "agent": agent,
        "action": action,
        "status": status,
        "summary": summary_ev,
        "file": file,
        "run": run_id,
        "task": task_id,
        "workflow_id": workflow_id,
        "step_id": step_id,
    });
    emit(w, "agent_activity", ev_payload.clone());
    record_event(
        w,
        run_id.as_deref(),
        "agent_activity",
        Some(&role),
        &ev_payload,
    );

    Ok(json!({
        "ok": true,
        "activity": entry,
        "task_synced": synced_task,
    }))
}

pub fn list_agent_activities(w: &Path, limit: usize) -> Value {
    let cap = limit.clamp(1, MAX_ACTIVITIES);
    let _guard = DB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let db = load_unlocked(w);
    let mut acts = db["agent_activities"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    acts.reverse();
    acts.truncate(cap);
    let live_agents = if db["agent_live_status"].is_object() {
        db["agent_live_status"].clone()
    } else {
        json!({})
    };
    json!({
        "live_agents": live_agents,
        "activities": acts,
    })
}

#[cfg(test)]
#[path = "../../tests/unit/db.rs"]
mod tests;
