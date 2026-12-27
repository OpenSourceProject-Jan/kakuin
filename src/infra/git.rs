//! Local Git diff viewer and pinned 1-click checkpoint/rollback store (`.team/checkpoints.json`).
//! L2 infra: depends strictly on `crate::core` and `std` (never `app`, `adapters`, or other infra siblings).
use crate::core::{
    security,
    util::{now, pretty, read_json, stamp, team, write},
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Command,
};

const MAX_CHECKPOINTS: usize = 30;
const MAX_PATCH_BYTES: usize = 48 * 1024;

pub fn checkpoints_path(w: &Path) -> PathBuf {
    team(w).join("checkpoints.json")
}

fn run_git(w: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git")
        .args(args)
        .current_dir(w)
        .output()
        .map_err(|e| format!("Không chạy được git: {}", e))
}

pub fn is_git_repo(w: &Path) -> bool {
    run_git(w, &["rev-parse", "--is-inside-work-tree"])
        .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).trim() == "true")
        .unwrap_or(false)
}

fn current_branch(w: &Path) -> String {
    run_git(w, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_else(|| "detached".into())
}

fn head_sha(w: &Path) -> Option<String> {
    run_git(w, &["rev-parse", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn list_checkpoints(w: &Path) -> Vec<Value> {
    let mut items = read_json(&checkpoints_path(w))
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    items.reverse();
    items
}

fn save_checkpoints(w: &Path, items: &[Value]) -> Result<(), String> {
    let trimmed = if items.len() > MAX_CHECKPOINTS {
        &items[items.len() - MAX_CHECKPOINTS..]
    } else {
        items
    };
    write(
        &checkpoints_path(w),
        &pretty(&Value::Array(trimmed.to_vec())),
    )
    .map_err(|e| e.to_string())
}

fn norm_rel(raw: &str) -> String {
    raw.trim()
        .trim_matches('"')
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_string()
}

pub fn diff_summary(w: &Path) -> Value {
    if !is_git_repo(w) {
        return json!({
            "is_git": false,
            "branch": null,
            "head": null,
            "files": [],
            "untracked": [],
            "patch": "",
            "truncated": false,
            "checkpoints": list_checkpoints(w),
        });
    }

    let branch = current_branch(w);
    let head = head_sha(w);
    let head_short = head
        .as_deref()
        .map(|s| s.chars().take(10).collect::<String>());

    // Parse numstat against HEAD (fallback to unstaged diff if no commits)
    let mut stats: HashMap<String, (u64, u64)> = HashMap::new();
    let numstat_args = if head.is_some() {
        vec!["-c", "core.quotepath=false", "diff", "HEAD", "--numstat"]
    } else {
        vec!["-c", "core.quotepath=false", "diff", "--numstat"]
    };
    if let Ok(o) = run_git(w, &numstat_args) {
        if o.status.success() {
            for line in String::from_utf8_lossy(&o.stdout).lines() {
                let parts: Vec<&str> = line.split('\t').collect();
                if parts.len() >= 3 {
                    let add = parts[0].parse::<u64>().unwrap_or(0);
                    let del = parts[1].parse::<u64>().unwrap_or(0);
                    let p = norm_rel(parts[2]);
                    if !p.starts_with(".team/") {
                        stats.insert(p, (add, del));
                    }
                }
            }
        }
    }

    let mut files = Vec::new();
    let mut untracked = Vec::new();
    if let Ok(o) = run_git(
        w,
        &[
            "-c",
            "core.quotepath=false",
            "status",
            "--porcelain=v1",
            "-uall",
        ],
    ) {
        if o.status.success() {
            for line in String::from_utf8_lossy(&o.stdout).lines() {
                if line.len() < 4 {
                    continue;
                }
                let xy = &line[0..2];
                let raw = &line[3..];
                let p = norm_rel(raw.split(" -> ").last().unwrap_or(raw));
                if p.is_empty() || p.starts_with(".team/") {
                    continue;
                }
                if xy == "??" {
                    untracked.push(p.clone());
                    files.push(json!({
                        "path": p,
                        "status": "untracked",
                        "additions": 0,
                        "deletions": 0,
                    }));
                } else {
                    let (add, del) = stats.get(&p).copied().unwrap_or((0, 0));
                    let st = if xy.contains('D') {
                        "deleted"
                    } else if xy.contains('A') {
                        "added"
                    } else if xy.contains('R') {
                        "renamed"
                    } else {
                        "modified"
                    };
                    files.push(json!({
                        "path": p,
                        "status": st,
                        "additions": add,
                        "deletions": del,
                    }));
                }
            }
        }
    }

    let patch_args = if head.is_some() {
        vec![
            "-c",
            "core.quotepath=false",
            "diff",
            "HEAD",
            "--",
            ".",
            ":!.team",
        ]
    } else {
        vec!["-c", "core.quotepath=false", "diff", "--", ".", ":!.team"]
    };
    let (patch, truncated) = match run_git(w, &patch_args) {
        Ok(o) if o.status.success() => {
            let full = String::from_utf8_lossy(&o.stdout).into_owned();
            if full.len() > MAX_PATCH_BYTES {
                let mut end = MAX_PATCH_BYTES;
                while !full.is_char_boundary(end) && end > 0 {
                    end -= 1;
                }
                (full[..end].to_string(), true)
            } else {
                (full, false)
            }
        }
        _ => (String::new(), false),
    };

    json!({
        "is_git": true,
        "branch": branch,
        "head": head_short,
        "files": files,
        "untracked": untracked,
        "patch": patch,
        "truncated": truncated,
        "checkpoints": list_checkpoints(w),
    })
}

fn has_tracked_changes(w: &Path) -> bool {
    run_git(w, &["diff", "HEAD", "--quiet"])
        .map(|o| !o.status.success())
        .unwrap_or(false)
}

pub fn create_checkpoint(
    w: &Path,
    label: &str,
    role: Option<&str>,
    run_id: Option<&str>,
) -> Result<Value, (u16, String)> {
    if !is_git_repo(w) {
        return Err((400, "Workspace không phải Git repository.".into()));
    }
    let Some(head) = head_sha(w) else {
        return Err((
            400,
            "Git repository chưa có commit đầu tiên để tạo checkpoint.".into(),
        ));
    };
    let clean_label: String = {
        let t = label.trim();
        if t.is_empty() {
            format!("checkpoint-{}", stamp())
        } else {
            t.chars().take(120).collect()
        }
    };
    let clean_role = role
        .map(|r| security::safe_ident(r, 40, "main"))
        .unwrap_or_else(|| "main".into());
    let clean_run = run_id
        .map(str::trim)
        .filter(|s| !s.is_empty() && security::safe_run_id(s))
        .map(String::from);

    let id_base = format!("cp-{}", stamp());
    let mut existing = read_json(&checkpoints_path(w))
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    let mut cp_id = id_base.clone();
    let mut n = 1u32;
    while existing.iter().any(|x| x["id"].as_str() == Some(&cp_id)) {
        cp_id = format!("{}-{}", id_base, n);
        n += 1;
    }

    let msg = format!("kakuin-checkpoint: {}", clean_label);
    let stash_out = run_git(w, &["stash", "create", &msg]).map_err(|e| (500, e))?;
    let stash_sha = String::from_utf8_lossy(&stash_out.stdout)
        .trim()
        .to_string();
    let (target_sha, clean) = if stash_out.status.success() && !stash_sha.is_empty() {
        (stash_sha, false)
    } else {
        (head, true)
    };

    let ref_name = format!("refs/kakuin/checkpoints/{}", cp_id);
    let upd = run_git(w, &["update-ref", &ref_name, &target_sha]).map_err(|e| (500, e))?;
    if !upd.status.success() {
        return Err((
            500,
            format!(
                "Không tạo được git ref checkpoint: {}",
                String::from_utf8_lossy(&upd.stderr).trim()
            ),
        ));
    }

    let record = json!({
        "id": cp_id,
        "label": clean_label,
        "role": clean_role,
        "run": clean_run,
        "ref": ref_name,
        "sha": target_sha.chars().take(12).collect::<String>(),
        "full_sha": target_sha,
        "clean": clean,
        "ts": (now() * 1000.0).round() / 1000.0,
    });
    existing.push(record.clone());
    save_checkpoints(w, &existing).map_err(|e| (500, e))?;

    Ok(json!({
        "ok": true,
        "checkpoint": record,
    }))
}

pub fn rollback_checkpoint(w: &Path, checkpoint_id: &str) -> Result<Value, (u16, String)> {
    if !is_git_repo(w) {
        return Err((400, "Workspace không phải Git repository.".into()));
    }
    let cid = security::safe_ident(checkpoint_id, 48, "");
    if cid.is_empty() {
        return Err((400, "Mã checkpoint không hợp lệ.".into()));
    }
    let items = read_json(&checkpoints_path(w))
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    let Some(entry) = items
        .iter()
        .find(|x| x["id"].as_str() == Some(&cid))
        .cloned()
    else {
        return Err((404, format!("Không tìm thấy checkpoint '{}'.", cid)));
    };
    let ref_name = entry["ref"].as_str().unwrap_or("");
    let full_sha = entry["full_sha"].as_str().unwrap_or("");
    let restore_target = if !ref_name.is_empty() {
        ref_name
    } else {
        full_sha
    };
    if restore_target.is_empty() {
        return Err((500, "Checkpoint thiếu thông tin ref/sha.".into()));
    }

    // Create automatic safety backup before overwriting tracked dirty files
    let safety_backup = if has_tracked_changes(w) {
        create_checkpoint(w, &format!("pre-rollback-{}", stamp()), Some("main"), None)
            .ok()
            .and_then(|v| v["checkpoint"].as_object().cloned())
            .map(Value::Object)
    } else {
        None
    };

    let co = run_git(w, &["checkout", restore_target, "--", "."]).map_err(|e| (500, e))?;
    if !co.status.success() {
        return Err((
            500,
            format!(
                "Rollback thất bại: {}",
                String::from_utf8_lossy(&co.stderr).trim()
            ),
        ));
    }

    Ok(json!({
        "ok": true,
        "checkpoint_id": cid,
        "restored_ref": restore_target,
        "safety_backup": safety_backup,
    }))
}

#[cfg(test)]
#[path = "../../tests/unit/git.rs"]
mod tests;
