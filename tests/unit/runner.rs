use super::*;
use std::{
    sync::atomic::{AtomicUsize, Ordering},
    time::Duration,
};

static RUN_SEQ: AtomicUsize = AtomicUsize::new(0);

fn tmp_dir() -> PathBuf {
    let p = std::env::temp_dir().join(format!(
        "kakuin-unit-runner-{}-{}",
        std::process::id(),
        RUN_SEQ.fetch_add(1, Ordering::SeqCst)
    ));
    std::fs::create_dir_all(team(&p)).unwrap();
    p
}

#[test]
fn runner_validates_cli_and_worktree_and_completes_mock_with_auto_gate() {
    let w = tmp_dir();
    let ok_cmd = if cfg!(windows) {
        "cmd /C exit 0"
    } else {
        "true"
    };
    write(
        &team(&w).join("project.json"),
        &json!({"commands": {"build": ok_cmd, "test": ok_cmd}}).to_string(),
    )
    .unwrap();

    // Disallowed CLI -> 400
    assert_eq!(
        dispatch_job(&w, &json!({"cli": "powershell", "prompt": "hi"}))
            .unwrap_err()
            .0,
        400
    );

    // Missing worktree -> 404
    assert_eq!(
        dispatch_job(
            &w,
            &json!({"cli": "mock", "prompt": "hi", "worktree_id": "missing-wt"})
        )
        .unwrap_err()
        .0,
        404
    );

    // Dispatch mock job with auto_gate
    let res = dispatch_job(
        &w,
        &json!({
            "cli": "mock",
            "role": "implementer",
            "prompt": "Implement cache layer",
            "auto_gate": true,
            "gate_tier": "low"
        }),
    )
    .unwrap();
    let job_id = res["job"]["id"].as_str().unwrap().to_string();

    // Poll until background thread finishes (max 5s)
    let mut final_job = Value::Null;
    for _ in 0..100 {
        let list = list_jobs(&w);
        if let Some(j) = list["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["id"].as_str() == Some(&job_id))
        {
            if j["status"].as_str() != Some("running") {
                final_job = j.clone();
                break;
            }
        }
        thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(final_job["status"], "completed", "{}", final_job);
    assert_eq!(final_job["gate"]["ok"], true);
    assert!(final_job["log_tail"]
        .as_str()
        .unwrap()
        .contains("kakuin mock runner"));

    let acts = db::list_agent_activities(&w, 10);
    assert!(acts["activities"].as_array().unwrap().len() >= 2);

    let _ = std::fs::remove_dir_all(&w);
}
