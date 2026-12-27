use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

static GIT_SEQ: AtomicUsize = AtomicUsize::new(0);

fn tmp_repo() -> PathBuf {
    let p = std::env::temp_dir().join(format!(
        "kakuin-unit-git-{}-{}",
        std::process::id(),
        GIT_SEQ.fetch_add(1, Ordering::SeqCst)
    ));
    let _ = std::fs::remove_dir_all(&p);
    std::fs::create_dir_all(&p).unwrap();
    run_git(&p, &["init"]).unwrap();
    run_git(&p, &["config", "user.email", "test@kakuin.dev"]).unwrap();
    run_git(&p, &["config", "user.name", "Kakuin Test"]).unwrap();
    run_git(&p, &["config", "core.autocrlf", "false"]).unwrap();
    std::fs::write(p.join("app.txt"), "v1\n").unwrap();
    run_git(&p, &["add", "."]).unwrap();
    run_git(&p, &["commit", "-m", "initial"]).unwrap();
    p
}

#[test]
fn diff_checkpoint_rollback_and_unknown_404() {
    let repo = tmp_repo();
    assert!(is_git_repo(&repo));

    // Edit file -> verify diff summary lists it
    std::fs::write(repo.join("app.txt"), "v2\n").unwrap();
    let d1 = diff_summary(&repo);
    assert_eq!(d1["is_git"], true);
    assert!(d1["files"]
        .as_array()
        .unwrap()
        .iter()
        .any(|f| f["path"] == "app.txt" && f["status"] == "modified"));
    assert!(d1["patch"].as_str().unwrap().contains("+v2"));

    // Save checkpoint at v2
    let cp = create_checkpoint(&repo, "at-v2", Some("implementer"), None).unwrap();
    let cp_id = cp["checkpoint"]["id"].as_str().unwrap().to_string();
    assert_eq!(cp["checkpoint"]["clean"], false);

    // Mutate to v3 and rollback to v2
    std::fs::write(repo.join("app.txt"), "v3-broken\n").unwrap();
    let rb = rollback_checkpoint(&repo, &cp_id).unwrap();
    assert_eq!(rb["ok"], true);
    assert!(rb["safety_backup"].is_object());
    assert_eq!(
        std::fs::read_to_string(repo.join("app.txt")).unwrap(),
        "v2\n"
    );

    // Unknown checkpoint returns 404
    assert_eq!(rollback_checkpoint(&repo, "cp-missing").unwrap_err().0, 404);

    let _ = std::fs::remove_dir_all(&repo);
}
