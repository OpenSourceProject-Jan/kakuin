use super::*;
use std::{
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
};

static TMP_SEQ: AtomicUsize = AtomicUsize::new(0);

struct TempDir(PathBuf);
impl TempDir {
    fn new(label: &str) -> Self {
        let p = std::env::temp_dir().join(format!(
            "kakuin-unit-engine-{}-{}-{}",
            label,
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::SeqCst)
        ));
        fs::create_dir_all(&p).unwrap();
        Self(p)
    }
}
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn waves_topological_ordering_and_cycle_safety() {
    assert!(waves(&json!([])).is_empty());

    let linear = json!([
        {"id": "T1", "depends_on": []},
        {"id": "T2", "depends_on": ["T1"]},
        {"id": "T3", "depends_on": ["T2"]},
    ]);
    assert_eq!(waves(&linear), vec![vec!["T1"], vec!["T2"], vec!["T3"]]);

    let diamond = json!([
        {"id": "T1", "depends_on": []},
        {"id": "T2", "depends_on": ["T1"]},
        {"id": "T3", "depends_on": ["T1"]},
        {"id": "T4", "depends_on": ["T2", "T3"]},
    ]);
    assert_eq!(
        waves(&diamond),
        vec![vec!["T1"], vec!["T2", "T3"], vec!["T4"]]
    );

    let cyclic = json!([
        {"id": "A", "depends_on": ["B"]},
        {"id": "B", "depends_on": ["A"]},
    ]);
    assert!(waves(&cyclic).is_empty());
}

#[test]
fn eval_jev_triggers_en_and_vi() {
    let tmp = TempDir::new("jev");
    let w = &tmp.0;

    let high_en = eval_jev(w, "Add payment token auth with latency <= 200ms");
    assert_eq!(high_en["tier"], "high");
    assert_eq!(high_en["decisions"]["task.type"]["answer"], "feature");
    assert_eq!(high_en["decisions"]["ambiguity.acceptance"]["answer"], "đủ");

    let high_vi = eval_jev(w, "Sửa lỗi bảo mật đăng nhập mật khẩu");
    assert_eq!(high_vi["tier"], "high");
    assert_eq!(high_vi["decisions"]["task.type"]["answer"], "bugfix");

    let low = eval_jev(w, "Fix typo in README docs");
    assert_eq!(low["tier"], "low");

    let amb = eval_jev(w, "Update dashboard layout");
    assert!(amb["tier"].is_null());
    assert!(amb["handoff"]
        .as_array()
        .unwrap()
        .iter()
        .any(|q| q["id"] == "risk.tier"));
}

#[test]
fn eval_jev_with_answers_overrides_and_plan_derivation() {
    let tmp = TempDir::new("jev-ans");
    let w = &tmp.0;

    let res = eval_jev_with_answers(
        w,
        "Update dashboard layout",
        &json!({
            "task.type": "refactor",
            "risk.tier": "high",
            "ambiguity.acceptance": "đủ"
        }),
    );
    assert_eq!(res["tier"], "high");
    assert_eq!(res["active_tier"], "high");
    assert!(res["handoff"].as_array().unwrap().iter().all(|q| {
        q["id"] != "task.type" && q["id"] != "risk.tier" && q["id"] != "ambiguity.acceptance"
    }));
    assert_eq!(
        res["veto_roles"],
        json!(["reviewer", "security", "sre-release"])
    );
    assert!(res["checks"]
        .as_array()
        .unwrap()
        .iter()
        .any(|c| c == "sast"));

    let all_answered = eval_jev_with_answers(
        w,
        "Update dashboard layout",
        &json!({
            "task.type": "refactor",
            "risk.tier": "high",
            "ambiguity.goal": "đủ",
            "ambiguity.scope": "đủ",
            "ambiguity.acceptance": "đủ",
            "ambiguity.constraints": "đủ",
            "ambiguity.integration": "đủ"
        }),
    );
    assert!(all_answered["handoff"].as_array().unwrap().is_empty());

    let low_ov = eval_jev_with_answers(w, "Refactor auth helper", &json!({"risk.tier": "low"}));
    assert_eq!(low_ov["tier"], "low");
    assert_eq!(low_ov["active_tier"], "low");
    assert_eq!(low_ov["veto_roles"], json!([]));

    let invalid_ov =
        eval_jev_with_answers(w, "Update button color", &json!({"risk.tier": "extreme"}));
    assert!(invalid_ov["tier"].is_null());
    assert_eq!(invalid_ov["active_tier"], "standard");
}

#[test]
fn validate_verdict_and_eval_trace_exit_codes() {
    let tmp = TempDir::new("trace");
    let w = &tmp.0;
    let vdir = w.join("verdicts");
    fs::create_dir_all(&vdir).unwrap();

    // Direct validate_verdict checks
    assert!(!validate_verdict(&json!("not-an-object")).is_empty());
    assert!(!validate_verdict(&json!({"role": "verifier"})).is_empty());
    assert!(!validate_verdict(&json!({
        "role": "verifier",
        "task_id": "T1",
        "status": "maybe",
        "summary": "bad status"
    }))
    .is_empty());
    assert!(!validate_verdict(&json!({
        "role": "verifier",
        "task_id": "T1",
        "status": "pass",
        "summary": "bad ac",
        "evidence": [{"ac": "WRONG", "type": "test", "ref": "t.rs"}]
    }))
    .is_empty());

    // Empty SPEC -> exit 1
    let empty_spec = w.join("EMPTY.md");
    fs::write(&empty_spec, "No acceptance criteria here.").unwrap();
    let (code, val) = eval_trace(w, &empty_spec, &vdir);
    assert_eq!(code, 1);
    assert_eq!(val["ok"], false);

    let spec = w.join("SPEC.md");
    fs::write(&spec, "- AC-1: a\n- AC-2: b\n").unwrap();

    // Valid pass verdict with non-qualifying `note` evidence -> missing AC, exit 1
    fs::write(
        vdir.join("T1.json"),
        json!({
            "role": "verifier",
            "task_id": "T1",
            "status": "pass",
            "summary": "note only",
            "evidence": [{"ac": "AC-1", "type": "note", "ref": "memo"}]
        })
        .to_string(),
    )
    .unwrap();
    let (code, val) = eval_trace(w, &spec, &vdir);
    assert_eq!(code, 1);
    assert_eq!(val["missing"], json!(["AC-1", "AC-2"]));

    // Passing test + log evidence covering all ACs -> exit 0
    fs::write(
        vdir.join("T1.json"),
        json!({
            "role": "verifier",
            "task_id": "T1",
            "status": "pass",
            "summary": "covered",
            "evidence": [
                {"ac": "AC-1", "type": "test", "ref": "tests/a.rs"},
                {"ac": "AC-2", "type": "log", "ref": "ci.log"}
            ]
        })
        .to_string(),
    )
    .unwrap();
    let (code, val) = eval_trace(w, &spec, &vdir);
    assert_eq!(code, 0);
    assert_eq!(val["ok"], true);

    // Invalid verdict JSON -> exit 1
    fs::write(vdir.join("BAD.json"), "{broken json").unwrap();
    let (code, val) = eval_trace(w, &spec, &vdir);
    assert_eq!(code, 1);
    assert_eq!(val["invalid"].as_array().unwrap().len(), 1);
    fs::remove_file(vdir.join("BAD.json")).unwrap();

    // Non-veto role emitting veto -> failing (exit 1), NOT vetoed
    fs::write(
        vdir.join("T2.json"),
        json!({
            "role": "implementer",
            "task_id": "T2",
            "status": "veto",
            "summary": "unauthorized veto",
            "evidence": []
        })
        .to_string(),
    )
    .unwrap();
    let (code, val) = eval_trace(w, &spec, &vdir);
    assert_eq!(code, 1);
    assert_eq!(val["failing"], json!(["T2"]));
    assert_eq!(val["vetoed"], json!([]));

    // Veto role emitting veto -> vetoed (exit 2)
    fs::write(
        vdir.join("T2.json"),
        json!({
            "role": "security",
            "task_id": "T2",
            "status": "veto",
            "summary": "SQLi",
            "evidence": []
        })
        .to_string(),
    )
    .unwrap();
    let (code, val) = eval_trace(w, &spec, &vdir);
    assert_eq!(code, 2);
    assert_eq!(val["vetoed"], json!(["T2"]));
}
