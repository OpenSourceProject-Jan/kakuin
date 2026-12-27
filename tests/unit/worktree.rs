use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

static WT_SEQ: AtomicUsize = AtomicUsize::new(0);

fn tmp_repo() -> PathBuf {
    let p = std::env::temp_dir().join(format!(
        "kakuin-unit-wt-{}-{}",
        std::process::id(),
        WT_SEQ.fetch_add(1, Ordering::SeqCst)
    ));
    let _ = fs::remove_dir_all(&p);
    fs::create_dir_all(&p).unwrap();
    run_git(&p, &["init"]).unwrap();
    run_git(&p, &["config", "user.email", "test@kakuin.dev"]).unwrap();
    run_git(&p, &["config", "user.name", "Kakuin Test"]).unwrap();
    run_git(&p, &["config", "core.autocrlf", "false"]).unwrap();
    fs::write(p.join("README.md"), "base\n").unwrap();
    run_git(&p, &["add", "."]).unwrap();
    run_git(&p, &["commit", "-m", "initial"]).unwrap();
    p
}

#[test]
fn worktree_isolation_gated_merge_and_cleanup() {
    let repo = tmp_repo();

    // Create worktree
    let created = create_worktree(&repo, "feat-1", None).unwrap();
    assert_eq!(created["ok"], true);
    let wt_dir = worktrees_root(&repo).join("feat-1");
    assert!(wt_dir.is_dir());

    // Edit inside worktree leaves main repo untouched
    fs::write(wt_dir.join("feat.txt"), "isolated\n").unwrap();
    assert!(!repo.join("feat.txt").exists());

    // Gated merge blocked with 409 when project checks are unconfigured/failing
    let err = merge_worktree(&repo, "feat-1", "low", false, Some("add feat")).unwrap_err();
    assert_eq!(err.0, 409);

    // Configure passing low-tier checks inside worktree and retry merge
    let ok_cmd = if cfg!(windows) {
        "cmd /C exit 0"
    } else {
        "true"
    };
    fs::create_dir_all(team(&wt_dir)).unwrap();
    fs::write(
        team(&wt_dir).join("project.json"),
        json!({"commands": {"build": ok_cmd, "test": ok_cmd}}).to_string(),
    )
    .unwrap();

    let merged = merge_worktree(&repo, "feat-1", "low", false, Some("add feat")).unwrap();
    assert_eq!(merged["ok"], true);
    assert_eq!(
        fs::read_to_string(repo.join("feat.txt")).unwrap(),
        "isolated\n"
    );

    let list = list_worktrees(&repo);
    assert_eq!(list["is_git"], true);
    assert!(list["worktrees"].as_array().unwrap().len() >= 2);

    // Remove worktree cleanly
    let rm = remove_worktree(&repo, "feat-1", false).unwrap();
    assert_eq!(rm["ok"], true);
    assert!(!wt_dir.exists());

    let _ = fs::remove_dir_all(&repo);
}
