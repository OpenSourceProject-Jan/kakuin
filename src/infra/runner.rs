//! Active Headless Agent Runner (`src/infra/runner.rs`): dispatches allowlisted CLI agents
//! (`claude`, `codex`, `opencode`, `aider`, `mock`) directly without shell interpolation,
//! optionally inside an isolated worktree, with live activity & optional auto-gate.
//! L2 infra: depends strictly on `crate::core`, `crate::domain`, `crate::infra::db`, and `std`.
use crate::{
    core::{
        security,
        util::{emit, now, pretty, read_json, stamp, team, write},
    },
    domain::engine,
    infra::db,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Mutex, OnceLock},
    thread,
};

pub const ALLOWED_CLIS: &[&str] = &["claude", "codex", "opencode", "aider", "mock"];
const MAX_JOBS: usize = 50;
const MAX_LOG_BYTES: usize = 16 * 1024;

static RUNNER_LOCK: Mutex<()> = Mutex::new(());
static ACTIVE_PIDS: OnceLock<Mutex<HashMap<String, u32>>> = OnceLock::new();

fn active_pids() -> &'static Mutex<HashMap<String, u32>> {
    ACTIVE_PIDS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn jobs_path(w: &Path) -> PathBuf {
    team(w).join("runner_jobs.json")
}

fn find_in_path(bin: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let exts: Vec<&str> = if cfg!(windows) {
        vec![".exe", ".cmd", ".bat", ""]
    } else {
        vec![""]
    };
    for dir in std::env::split_paths(&path_var) {
        for ext in &exts {
            let cand = dir.join(format!("{}{}", bin, ext));
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

pub fn detect_available_clis() -> Vec<String> {
    let mut out = Vec::new();
    for cli in ALLOWED_CLIS {
        if *cli == "mock" || find_in_path(cli).is_some() {
            out.push((*cli).to_string());
        }
    }
    out
}

fn load_jobs_unlocked(w: &Path) -> Vec<Value> {
    read_json(&jobs_path(w))
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn save_jobs_unlocked(w: &Path, jobs: &[Value]) {
    let trimmed = if jobs.len() > MAX_JOBS {
        &jobs[jobs.len() - MAX_JOBS..]
    } else {
        jobs
    };
    let _ = write(&jobs_path(w), &pretty(&Value::Array(trimmed.to_vec())));
}

fn update_job<F: FnOnce(&mut Value)>(w: &Path, job_id: &str, f: F) -> Option<Value> {
    let _guard = RUNNER_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut jobs = load_jobs_unlocked(w);
    let pos = jobs.iter().position(|j| j["id"].as_str() == Some(job_id))?;
    f(&mut jobs[pos]);
    let updated = jobs[pos].clone();
    save_jobs_unlocked(w, &jobs);
    Some(updated)
}

fn cap_tail(mut s: String) -> String {
    if s.len() > MAX_LOG_BYTES {
        let mut start = s.len() - MAX_LOG_BYTES;
        while !s.is_char_boundary(start) && start < s.len() {
            start += 1;
        }
        s = s[start..].to_string();
    }
    s
}

fn build_cli_command(cli: &str, resolved: &Path, prompt: &str, workdir: &Path) -> Command {
    let cli_args: Vec<String> = match cli {
        "claude" => vec!["-p".into(), prompt.into()],
        "codex" => vec!["exec".into(), prompt.into()],
        "opencode" => vec!["run".into(), prompt.into()],
        "aider" => vec!["--yes-always".into(), "--message".into(), prompt.into()],
        _ => vec![prompt.into()],
    };
    let is_win_cmd = cfg!(windows)
        && resolved
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
            .unwrap_or(false);

    let mut cmd = if is_win_cmd {
        let mut c = Command::new("cmd.exe");
        c.args(["/d", "/s", "/c"]);
        c.arg(resolved);
        c
    } else {
        Command::new(resolved)
    };
    cmd.args(cli_args)
        .current_dir(workdir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}

pub fn list_jobs(w: &Path) -> Value {
    let _guard = RUNNER_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut jobs = load_jobs_unlocked(w);
    jobs.reverse();
    json!({
        "available_clis": detect_available_clis(),
        "jobs": jobs,
    })
}

pub fn dispatch_job(w: &Path, input: &Value) -> Result<Value, (u16, String)> {
    let obj = input
        .as_object()
        .ok_or_else(|| (400, "Payload dispatch phải là JSON object.".into()))?;
    let cli = obj
        .get("cli")
        .and_then(Value::as_str)
        .unwrap_or("mock")
        .trim();
    if !ALLOWED_CLIS.contains(&cli) {
        return Err((
            400,
            format!(
                "CLI '{}' không được phép. Hỗ trợ: {}",
                cli,
                ALLOWED_CLIS.join(", ")
            ),
        ));
    }
    let prompt: String = obj
        .get("prompt")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(4000).collect())
        .unwrap_or_default();
    if prompt.is_empty() {
        return Err((400, "Thiếu nội dung prompt.".into()));
    }
    let role = security::safe_ident(
        obj.get("role")
            .and_then(Value::as_str)
            .unwrap_or("implementer"),
        40,
        "implementer",
    );
    let auto_gate = obj
        .get("auto_gate")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let gate_tier = obj
        .get("gate_tier")
        .and_then(Value::as_str)
        .filter(|t| matches!(*t, "low" | "standard" | "high"))
        .unwrap_or("standard")
        .to_string();

    let worktree_id: Option<String> = match obj
        .get("worktree_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw_wt) => {
            let cid = security::safe_ident(raw_wt, 40, "");
            if cid.is_empty() {
                return Err((400, "Mã worktree không hợp lệ.".into()));
            }
            let wt_dir = team(w).join("worktrees").join(&cid);
            if !wt_dir.is_dir() {
                return Err((404, format!("Không tìm thấy worktree '{}'.", cid)));
            }
            Some(cid)
        }
        None => None,
    };

    let workdir = match &worktree_id {
        Some(wt) => team(w).join("worktrees").join(wt),
        None => w.to_path_buf(),
    };

    let resolved_bin = if cli == "mock" {
        None
    } else {
        Some(find_in_path(cli).ok_or_else(|| {
            (
                400,
                format!(
                    "Không tìm thấy CLI '{}' trên PATH. Hãy cài đặt hoặc dùng 'mock'.",
                    cli
                ),
            )
        })?)
    };

    let ts = (now() * 1000.0).round() / 1000.0;
    let job_id = format!("job-{}-{}", stamp(), (ts * 1000.0) as u64 % 10000);
    let job = json!({
        "id": job_id,
        "cli": cli,
        "role": role,
        "prompt": prompt,
        "worktree_id": worktree_id,
        "workdir": workdir.to_string_lossy(),
        "auto_gate": auto_gate,
        "gate_tier": gate_tier,
        "status": "running",
        "exit_code": Value::Null,
        "log_tail": "",
        "gate": Value::Null,
        "started_at": ts,
        "finished_at": Value::Null,
    });

    {
        let _guard = RUNNER_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut jobs = load_jobs_unlocked(w);
        jobs.push(job.clone());
        save_jobs_unlocked(w, &jobs);
    }

    let _ = db::record_agent_activity(
        w,
        &json!({
            "role": role,
            "agent": format!("runner:{}", cli),
            "action": format!("Dispatched {}", cli),
            "status": "working",
            "detail": prompt.chars().take(160).collect::<String>(),
        }),
    );
    emit(
        w,
        "runner_started",
        json!({ "job_id": job_id, "cli": cli, "role": role, "worktree_id": worktree_id }),
    );

    let root_clone = w.to_path_buf();
    let job_id_clone = job_id.clone();
    let cli_clone = cli.to_string();
    let role_clone = role.clone();
    let prompt_clone = prompt.clone();
    let workdir_clone = workdir.clone();

    thread::spawn(move || {
        let (exit_code, mut log_text) = if cli_clone == "mock" {
            let txt = format!(
                "[kakuin mock runner]\nrole: {}\nworkdir: {}\nprompt: {}\nstatus: completed\n",
                role_clone,
                workdir_clone.display(),
                prompt_clone.chars().take(240).collect::<String>()
            );
            (0, txt)
        } else {
            let bin = resolved_bin.expect("checked Some for non-mock");
            match build_cli_command(&cli_clone, &bin, &prompt_clone, &workdir_clone).spawn() {
                Ok(mut child) => {
                    let pid = child.id();
                    if let Ok(mut map) = active_pids().lock() {
                        map.insert(job_id_clone.clone(), pid);
                    }
                    let mut out_buf = Vec::new();
                    let mut err_buf = Vec::new();
                    if let Some(mut so) = child.stdout.take() {
                        let _ = so.read_to_end(&mut out_buf);
                    }
                    if let Some(mut se) = child.stderr.take() {
                        let _ = se.read_to_end(&mut err_buf);
                    }
                    let status = child.wait().ok();
                    if let Ok(mut map) = active_pids().lock() {
                        map.remove(&job_id_clone);
                    }
                    let mut combined = String::from_utf8_lossy(&out_buf).into_owned();
                    let err_s = String::from_utf8_lossy(&err_buf);
                    if !err_s.trim().is_empty() {
                        combined.push_str("\n[stderr]\n");
                        combined.push_str(&err_s);
                    }
                    (
                        status.and_then(|s| s.code()).unwrap_or(1),
                        cap_tail(combined),
                    )
                }
                Err(e) => (1, format!("Failed to spawn '{}': {}", cli_clone, e)),
            }
        };

        let gate_result = if auto_gate {
            match engine::eval_gate(&workdir_clone, &gate_tier, false) {
                Ok((g_code, mut g_val)) => {
                    if let Some(o) = g_val.as_object_mut() {
                        o.insert("exit_code".into(), json!(g_code));
                    }
                    log_text.push_str(&format!(
                        "\n[auto_gate tier={}] exit={}\n",
                        gate_tier, g_code
                    ));
                    Some((g_code, g_val))
                }
                Err(e) => {
                    log_text.push_str(&format!("\n[auto_gate error] {}\n", e));
                    Some((1, json!({"ok": false, "error": e})))
                }
            }
        } else {
            None
        };

        let final_status = {
            let mut st = if exit_code == 0 {
                if let Some((gc, _)) = &gate_result {
                    if *gc == 0 {
                        "completed"
                    } else {
                        "gate_failed"
                    }
                } else {
                    "completed"
                }
            } else {
                "failed"
            };
            // Preserve cancellation if user cancelled while finishing
            let _guard = RUNNER_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let jobs = load_jobs_unlocked(&root_clone);
            if let Some(cur) = jobs
                .iter()
                .find(|j| j["id"].as_str() == Some(&job_id_clone))
            {
                if cur["status"].as_str() == Some("cancelled") {
                    st = "cancelled";
                }
            }
            st
        };

        let finished_ts = (now() * 1000.0).round() / 1000.0;
        let gate_json = gate_result
            .as_ref()
            .map(|(_, v)| v.clone())
            .unwrap_or(Value::Null);
        let tail_capped = cap_tail(log_text);

        let _ = update_job(&root_clone, &job_id_clone, |j| {
            j["status"] = json!(final_status);
            j["exit_code"] = json!(exit_code);
            j["log_tail"] = json!(tail_capped);
            j["gate"] = gate_json;
            j["finished_at"] = json!(finished_ts);
        });

        let act_status = if final_status == "completed" {
            "pass"
        } else {
            "fail"
        };
        let _ = db::record_agent_activity(
            &root_clone,
            &json!({
                "role": role_clone,
                "agent": format!("runner:{}", cli_clone),
                "action": format!("Runner {} ({})", final_status, cli_clone),
                "status": act_status,
                "detail": format!("job {} exit={}", job_id_clone, exit_code),
            }),
        );
        emit(
            &root_clone,
            "runner_finished",
            json!({
                "job_id": job_id_clone,
                "cli": cli_clone,
                "role": role_clone,
                "status": final_status,
                "exit_code": exit_code,
            }),
        );
    });

    Ok(json!({
        "ok": true,
        "job": job,
    }))
}

pub fn cancel_job(w: &Path, job_id: &str) -> Result<Value, (u16, String)> {
    let jid = security::safe_ident(job_id, 64, "");
    if jid.is_empty() {
        return Err((400, "Mã job không hợp lệ.".into()));
    }
    let pid_opt = active_pids()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&jid);
    if let Some(pid) = pid_opt {
        #[cfg(windows)]
        {
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .output();
        }
        #[cfg(unix)]
        {
            let _ = Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .output();
        }
    }
    let ts = (now() * 1000.0).round() / 1000.0;
    let updated = update_job(w, &jid, |j| {
        j["status"] = json!("cancelled");
        j["finished_at"] = json!(ts);
    })
    .ok_or_else(|| (404, format!("Không tìm thấy job '{}'.", jid)))?;

    emit(w, "runner_cancelled", json!({ "job_id": jid }));
    Ok(json!({ "ok": true, "job": updated }))
}

#[cfg(test)]
#[path = "../../tests/unit/runner.rs"]
mod tests;
