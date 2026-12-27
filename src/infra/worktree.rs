//! Isolated Git Worktree Manager (`kakuin worktree`): provisions per-task branches under
//! `.team/worktrees/<id>` on `kakuin/<id>`, gates them deterministically, and merges only on pass.
//! L2 infra: depends strictly on `crate::core`, `crate::domain`, and `std` (never app/adapters/siblings).
use crate::{
    core::{
        security,
        util::{read_json, stamp, team},
    },
    domain::engine,
};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn run_git(dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .map_err(|e| format!("Không chạy được git: {}", e))
}

fn is_git_repo(w: &Path) -> bool {
    run_git(w, &["rev-parse", "--is-inside-work-tree"])
        .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).trim() == "true")
        .unwrap_or(false)
}

fn has_head(w: &Path) -> bool {
    run_git(w, &["rev-parse", "HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn worktrees_root(w: &Path) -> PathBuf {
    team(w).join("worktrees")
}

pub fn worktree_path(w: &Path, id: &str) -> Result<(String, PathBuf), (u16, String)> {
    let cid = security::safe_ident(id, 40, "");
    if cid.is_empty() {
        return Err((
            400,
            "ID worktree không hợp lệ (a-z, A-Z, 0-9, -, _, tối đa 40 ký tự).".into(),
        ));
    }
    let p = worktrees_root(w).join(&cid);
    Ok((cid, p))
}

fn valid_base_ref(raw: Option<&str>) -> Result<String, (u16, String)> {
    let b = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("HEAD");
    if b.len() > 64
        || b.starts_with('-')
        || b.contains("..")
        || !b
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '/' | '-'))
    {
        return Err((400, format!("Base ref không hợp lệ: '{}'.", b)));
    }
    Ok(b.to_string())
}

fn dirty_non_team_count(dir: &Path) -> usize {
    let Ok(o) = run_git(dir, &["status", "--porcelain=v1", "-uall"]) else {
        return 0;
    };
    if !o.status.success() {
        return 0;
    }
    String::from_utf8_lossy(&o.stdout)
        .lines()
        .filter(|line| {
            if line.len() < 4 {
                return false;
            }
            let p = line[3..]
                .split(" -> ")
                .last()
                .unwrap_or("")
                .trim()
                .trim_matches('"')
                .replace('\\', "/");
            !p.is_empty() && !p.starts_with(".team/")
        })
        .count()
}

pub fn list_worktrees(w: &Path) -> Value {
    if !is_git_repo(w) {
        return json!({
            "is_git": false,
            "worktrees": [],
        });
    }
    let managed_root = worktrees_root(w)
        .canonicalize()
        .unwrap_or_else(|_| worktrees_root(w));
    let mut items = Vec::new();
    if let Ok(out) = run_git(w, &["worktree", "list", "--porcelain"]) {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut cur_path: Option<PathBuf> = None;
            let mut cur_head = String::new();
            let mut cur_branch = String::new();

            let flush = |items: &mut Vec<Value>,
                         cp: &mut Option<PathBuf>,
                         ch: &mut String,
                         cb: &mut String| {
                let Some(p) = cp.take() else { return };
                let canon_p = p.canonicalize().unwrap_or_else(|_| p.clone());
                let managed = canon_p.starts_with(&managed_root);
                let id = p
                    .file_name()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let short_head: String = ch.chars().take(10).collect();
                let dirty = dirty_non_team_count(&p);
                let last_gate = if managed {
                    read_json(&team(&p).join("last-gate.json"))
                } else {
                    None
                };
                items.push(json!({
                    "id": id,
                    "path": p.to_string_lossy(),
                    "branch": cb.strip_prefix("refs/heads/").unwrap_or(cb.as_str()),
                    "head": short_head,
                    "managed": managed,
                    "dirty_files": dirty,
                    "last_gate": last_gate,
                }));
                ch.clear();
                cb.clear();
            };

            for line in text.lines() {
                if line.is_empty() {
                    flush(&mut items, &mut cur_path, &mut cur_head, &mut cur_branch);
                } else if let Some(rest) = line.strip_prefix("worktree ") {
                    flush(&mut items, &mut cur_path, &mut cur_head, &mut cur_branch);
                    cur_path = Some(PathBuf::from(rest.trim()));
                } else if let Some(rest) = line.strip_prefix("HEAD ") {
                    cur_head = rest.trim().to_string();
                } else if let Some(rest) = line.strip_prefix("branch ") {
                    cur_branch = rest.trim().to_string();
                }
            }
            flush(&mut items, &mut cur_path, &mut cur_head, &mut cur_branch);
        }
    }

    json!({
        "is_git": true,
        "worktrees": items,
    })
}

pub fn create_worktree(w: &Path, id: &str, base: Option<&str>) -> Result<Value, (u16, String)> {
    if !is_git_repo(w) {
        return Err((400, "Workspace không phải Git repository.".into()));
    }
    if !has_head(w) {
        return Err((
            400,
            "Git repository chưa có commit đầu tiên để tạo worktree.".into(),
        ));
    }
    let (cid, wt_path) = worktree_path(w, id)?;
    if wt_path.exists() {
        return Err((409, format!("Worktree '{}' đã tồn tại.", cid)));
    }
    let base_ref = valid_base_ref(base)?;
    let branch = format!("kakuin/{}", cid);
    fs::create_dir_all(worktrees_root(w)).map_err(|e| (500, e.to_string()))?;

    let wt_str = wt_path.to_string_lossy().into_owned();
    let out = run_git(w, &["worktree", "add", "-b", &branch, &wt_str, &base_ref])
        .map_err(|e| (500, e))?;
    if !out.status.success() {
        return Err((
            500,
            format!(
                "Không tạo được worktree '{}': {}",
                cid,
                String::from_utf8_lossy(&out.stderr).trim()
            ),
        ));
    }

    // Copy .team/project.json so deterministic gate commands run identically inside the worktree
    let src_proj = team(w).join("project.json");
    if src_proj.exists() {
        let dst_team = team(&wt_path);
        let _ = fs::create_dir_all(&dst_team);
        let _ = fs::copy(&src_proj, dst_team.join("project.json"));
    }

    Ok(json!({
        "ok": true,
        "worktree": {
            "id": cid,
            "path": wt_str,
            "branch": branch,
            "base": base_ref,
            "managed": true,
            "dirty_files": 0,
        }
    }))
}

pub fn gate_worktree(
    w: &Path,
    id: &str,
    tier: &str,
    allow_unverified: bool,
) -> Result<(i32, Value), (u16, String)> {
    let (cid, wt_path) = worktree_path(w, id)?;
    if !wt_path.is_dir() {
        return Err((404, format!("Không tìm thấy worktree '{}'.", cid)));
    }
    let (code, mut val) =
        engine::eval_gate(&wt_path, tier, allow_unverified).map_err(|e| (400, e))?;
    if let Some(obj) = val.as_object_mut() {
        obj.insert("worktree_id".into(), json!(cid));
        obj.insert("exit_code".into(), json!(code));
    }
    Ok((code, val))
}

pub fn merge_worktree(
    w: &Path,
    id: &str,
    tier: &str,
    allow_unverified: bool,
    commit_message: Option<&str>,
) -> Result<Value, (u16, String)> {
    let (cid, wt_path) = worktree_path(w, id)?;
    if !wt_path.is_dir() {
        return Err((404, format!("Không tìm thấy worktree '{}'.", cid)));
    }

    // Evidence over Claims: gate MUST pass inside worktree before merge is allowed
    let (code, gate_val) = gate_worktree(w, &cid, tier, allow_unverified)?;
    if code != 0 {
        return Err((
            409,
            format!(
                "Từ chối merge worktree '{}': gate tier='{}' chưa đạt (exit {}).",
                cid, tier, code
            ),
        ));
    }

    if dirty_non_team_count(&wt_path) > 0 {
        let msg = commit_message
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                (
                    400,
                    format!(
                        "Worktree '{}' còn thay đổi chưa commit. Hãy nhập commit_message hoặc commit trước khi merge.",
                        cid
                    ),
                )
            })?;
        let add = run_git(&wt_path, &["add", "-A", "--", ".", ":!.team"]).map_err(|e| (500, e))?;
        if !add.status.success() {
            return Err((
                500,
                format!(
                    "git add thất bại: {}",
                    String::from_utf8_lossy(&add.stderr).trim()
                ),
            ));
        }
        let clean_msg: String = msg.chars().take(200).collect();
        let com = run_git(&wt_path, &["commit", "-m", &clean_msg]).map_err(|e| (500, e))?;
        if !com.status.success() {
            return Err((
                500,
                format!(
                    "git commit thất bại: {}",
                    String::from_utf8_lossy(&com.stderr).trim()
                ),
            ));
        }
    }

    let branch = format!("kakuin/{}", cid);
    let merge_msg = format!("Merge {} (gate {} passed at {})", branch, tier, stamp());
    let m = run_git(w, &["merge", "--no-ff", &branch, "-m", &merge_msg]).map_err(|e| (500, e))?;
    if !m.status.success() {
        let _ = run_git(w, &["merge", "--abort"]);
        return Err((
            409,
            format!(
                "Merge conflict khi gộp '{}' (đã tự abort): {}",
                branch,
                String::from_utf8_lossy(&m.stderr).trim()
            ),
        ));
    }

    Ok(json!({
        "ok": true,
        "worktree_id": cid,
        "branch": branch,
        "gate": gate_val,
        "merged": true,
    }))
}

pub fn remove_worktree(w: &Path, id: &str, force: bool) -> Result<Value, (u16, String)> {
    let (cid, wt_path) = worktree_path(w, id)?;
    let wt_str = wt_path.to_string_lossy().into_owned();
    let effective_force = force || (wt_path.is_dir() && dirty_non_team_count(&wt_path) == 0);
    let rm_args = if effective_force {
        vec!["worktree", "remove", "--force", &wt_str]
    } else {
        vec!["worktree", "remove", &wt_str]
    };
    let out = run_git(w, &rm_args).map_err(|e| (500, e))?;
    if !out.status.success() {
        return Err((
            409,
            format!(
                "Không gỡ được worktree '{}': {}",
                cid,
                String::from_utf8_lossy(&out.stderr).trim()
            ),
        ));
    }
    let branch = format!("kakuin/{}", cid);
    let del_flag = if effective_force { "-D" } else { "-d" };
    let _ = run_git(w, &["branch", del_flag, &branch]);

    Ok(json!({
        "ok": true,
        "removed": cid,
        "branch": branch,
    }))
}

#[cfg(test)]
#[path = "../../tests/unit/worktree.rs"]
mod tests;
