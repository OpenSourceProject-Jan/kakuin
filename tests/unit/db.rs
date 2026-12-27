use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

static TMP_SEQ: AtomicUsize = AtomicUsize::new(0);

struct TempDir(PathBuf);
impl TempDir {
    fn new(label: &str) -> Self {
        let p = std::env::temp_dir().join(format!(
            "kakuin-unit-db-{}-{}-{}",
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

fn seed_run(w: &Path, id: &str, tier: &str, spec_md: &str) {
    let jev = json!({"task": "Test task", "tier": tier});
    let plan = engine::default_plan(w, tier);
    create_run_record(w, id, "Test task", tier, &jev, &plan, spec_md).unwrap();
}

#[test]
fn run_lifecycle_crud_and_spec_update() {
    let tmp = TempDir::new("crud");
    let w = &tmp.0;
    seed_run(w, "r-1", "standard", "- AC-1: initial\n");

    assert!(db_path(w).exists());
    assert!(team(w).join("runs/r-1/jev.json").exists());
    assert!(team(w).join("runs/r-1/plan.json").exists());
    assert!(team(w).join("runs/r-1/SPEC.md").exists());

    let summaries = list_runs_summary(w);
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0]["id"], "r-1");

    let detail = get_run_detail(w, "r-1").unwrap();
    assert_eq!(detail["acs"], json!(["AC-1"]));
    assert!(get_run_detail(w, "../escape").is_none());

    let upd = update_spec(w, "r-1", "- AC-1: updated\n- AC-2: added\n").unwrap();
    assert_eq!(upd["acs"], json!(["AC-1", "AC-2"]));
    assert!(update_spec(w, "missing", "- AC-1: x\n").is_err());
}

#[test]
fn update_task_validation_and_role_stats() {
    let tmp = TempDir::new("tasks");
    let w = &tmp.0;
    seed_run(w, "r-2", "low", "- AC-1: test\n");

    assert!(update_task(w, "r-2", "T1", "unknown_status", "x").is_err());
    assert!(update_task(w, "r-2", "../bad", "working", "x").is_err());
    assert!(update_task(w, "r-2", "T99", "working", "x").is_err());

    let u1 = update_task(w, "r-2", "T1", "pass", "implemented").unwrap();
    assert_eq!(u1["status"], "pass");
    let u2 = update_task(w, "r-2", "T2", "working", "checking").unwrap();
    assert_eq!(u2["status"], "working");

    let stats = role_stats(w);
    assert_eq!(stats["implementer"]["total_tasks"], 1);
    assert_eq!(stats["implementer"]["passed"], 1);
    assert_eq!(stats["verifier"]["working"], 1);
}

#[test]
fn upsert_verdict_enforces_maker_checker_and_run_status() {
    let tmp = TempDir::new("verdict");
    let w = &tmp.0;
    seed_run(w, "r-3", "high", "- AC-1: secure\n");

    assert_eq!(
        upsert_verdict(w, "r-3", "T4", "implementer", "invalid", "x", &json!([]))
            .unwrap_err()
            .0,
        400
    );
    assert_eq!(
        upsert_verdict(w, "r-3", "T4", "", "pass", "x", &json!([]))
            .unwrap_err()
            .0,
        400
    );
    assert_eq!(
        upsert_verdict(w, "missing", "T4", "verifier", "pass", "x", &json!([]))
            .unwrap_err()
            .0,
        404
    );
    assert_eq!(
        upsert_verdict(w, "r-3", "T4", "implementer", "veto", "nope", &json!([]))
            .unwrap_err()
            .0,
        409
    );

    let veto = upsert_verdict(
        w,
        "r-3",
        "T2",
        "security",
        "veto",
        "timing leak",
        &json!([]),
    )
    .unwrap();
    assert_eq!(veto["run_status"], "vetoed");

    let rw = trigger_rework(w, "r-3", "fix timing leak").unwrap();
    assert_eq!(rw["round"], 1);

    let sealed = upsert_verdict(
        w,
        "r-3",
        "T5",
        "test-engineer",
        "pass",
        "green",
        &json!([{"ac": "AC-1", "type": "test", "ref": "tests/auth.rs"}]),
    )
    .unwrap();
    assert_eq!(sealed["run_status"], "sealed");
}

#[test]
fn trigger_rework_clears_veto_and_enforces_max_rework() {
    let tmp = TempDir::new("rework");
    let w = &tmp.0;
    seed_run(w, "r-4", "high", "- AC-1: safe\n");

    upsert_verdict(w, "r-4", "T2", "security", "veto", "bug1", &json!([])).unwrap();
    let vp = team(w).join("runs/r-4/verdicts/T2.json");
    assert!(vp.exists());

    let r1 = trigger_rework(w, "r-4", "round 1").unwrap();
    assert_eq!(r1["round"], 1);
    assert!(!vp.exists());

    let r2 = trigger_rework(w, "r-4", "round 2").unwrap();
    assert_eq!(r2["round"], 2);

    let err = trigger_rework(w, "r-4", "round 3").unwrap_err();
    assert_eq!(err.0, 409);
}

#[test]
fn gate_runs_and_sync_from_disk() {
    let tmp = TempDir::new("sync");
    let w = &tmp.0;

    let g1 = record_gate_run(w, None, "low", false, 0, &json!({}));
    let g2 = record_gate_run(w, Some("cli-1"), "high", false, 1, &json!({}));
    assert!(g2 > g1);

    let recent = list_gate_runs(w, 1);
    assert_eq!(recent.len(), 1);
    assert_eq!(recent[0]["id"], g2);

    // Simulate CLI-created run on disk without touching DB
    let run_dir = team(w).join("runs/cli-1");
    fs::create_dir_all(run_dir.join("verdicts")).unwrap();
    fs::write(
        run_dir.join("jev.json"),
        json!({"task": "CLI task", "tier": "low"}).to_string(),
    )
    .unwrap();
    fs::write(run_dir.join("SPEC.md"), "- AC-1: cli\n").unwrap();
    fs::write(
        run_dir.join("verdicts/T2.json"),
        json!({
            "task_id": "T2",
            "role": "verifier",
            "status": "pass",
            "summary": "ok",
            "evidence": [{"ac": "AC-1", "type": "test", "ref": "t.rs"}]
        })
        .to_string(),
    )
    .unwrap();

    sync_from_disk(w);
    let detail = get_run_detail(w, "cli-1").unwrap();
    assert_eq!(detail["run"]["task"], "CLI task");
    assert_eq!(detail["verdicts"].as_array().unwrap().len(), 1);
    assert_eq!(detail["trace"]["ok"], true);
}

#[test]
fn user_subagent_config_isolation_maker_checker_and_reset() {
    let tmp = TempDir::new("user-subagents");
    let w = &tmp.0;

    // Maker != Checker: implementer cannot receive veto authority
    let err = save_user_subagents(
        w,
        "alice",
        &json!({"implementer": {"veto": true}}),
        &json!([]),
    )
    .unwrap_err();
    assert_eq!(err.0, 409);

    // Invalid user ID and built-in role collision rejected with 400
    assert_eq!(
        save_user_subagents(w, "../evil", &json!({}), &json!([]))
            .unwrap_err()
            .0,
        400
    );
    assert_eq!(
        save_user_subagents(
            w,
            "alice",
            &json!({}),
            &json!([{"id": "reviewer", "model": "pro"}])
        )
        .unwrap_err()
        .0,
        400
    );

    // Save distinct configs for alice and bob
    save_user_subagents(
        w,
        "alice",
        &json!({
            "red-team": {"enabled": true, "model": "pro", "custom_instructions": "Focus on SSRF"}
        }),
        &json!([{
            "id": "frontend-ux",
            "display_name": "Frontend UX",
            "model": "flash",
            "veto": false,
            "enabled": true,
            "description": "Audit accessibility",
            "custom_instructions": "Check WCAG AA contrast"
        }]),
    )
    .unwrap();
    assert!(team(w).join("users/alice/subagents.json").exists());

    let alice = get_user_subagents(w, "alice").unwrap();
    let bob = get_user_subagents(w, "bob").unwrap();
    assert_eq!(alice["overrides"]["red-team"]["enabled"], true);
    assert_eq!(alice["custom_roles"].as_array().unwrap().len(), 1);
    assert_eq!(bob["overrides"], json!({}));
    assert_eq!(bob["custom_roles"], json!([]));

    let users = list_subagent_users(w);
    assert!(users.contains(&"default".to_string()));
    assert!(users.contains(&"alice".to_string()));

    // Reset alice cleanly
    delete_user_subagents(w, "alice").unwrap();
    assert!(!team(w).join("users/alice/subagents.json").exists());
    let alice_after = get_user_subagents(w, "alice").unwrap();
    assert_eq!(alice_after["overrides"], json!({}));
    assert_eq!(alice_after["custom_roles"], json!([]));
}

#[test]
fn workflows_crud_builtin_guard_and_agent_activity_sync() {
    let tmp = TempDir::new("workflows");
    let w = &tmp.0;
    seed_run(w, "r-wf", "standard", "- AC-1: wf\n");

    // Built-in defaults seeded cleanly
    let seeded = list_workflows(w);
    assert_eq!(seeded["workflows"].as_array().unwrap().len(), 3);
    assert_eq!(seeded["active_workflows"].as_array().unwrap().len(), 1);
    assert_eq!(seeded["active_workflows"][0]["id"], "feature-tdd-gate");

    // Cannot delete builtin workflow (409)
    assert_eq!(delete_workflow(w, "feature-tdd-gate").unwrap_err().0, 409);

    // Create custom workflow + toggle + delete
    let created = upsert_workflow(
        w,
        &json!({
            "id": "custom-ui-audit",
            "name": "UI Accessibility Audit",
            "description": "Check contrast and keyboard flow",
            "tier": "low",
            "active": false,
            "rules": ["Run axe check"],
            "steps": [
                {"id": "s1", "title": "Inspect contrast", "role": "reviewer", "required": true}
            ]
        }),
    )
    .unwrap();
    assert_eq!(created["id"], "custom-ui-audit");
    assert!(workflows_path(w).exists());

    let toggled = set_workflow_active(w, "custom-ui-audit", true).unwrap();
    assert_eq!(toggled["active"], true);

    assert_eq!(delete_workflow(w, "custom-ui-audit").unwrap()["ok"], true);
    assert_eq!(delete_workflow(w, "custom-ui-audit").unwrap_err().0, 404);

    // Record live agent activity and verify task sync
    let act = record_agent_activity(
        w,
        &json!({
            "role": "reviewer",
            "agent": "cursor-agent",
            "action": "Auditing auth middleware",
            "status": "working",
            "detail": "Checking HMAC ct_eq",
            "file": "src/core/security.rs",
            "run": "r-wf",
            "task": "T1",
            "workflow_id": "feature-tdd-gate",
            "step_id": "s4"
        }),
    )
    .unwrap();
    assert_eq!(act["ok"], true);
    assert_eq!(act["task_synced"], true);

    let feed = list_agent_activities(w, 10);
    assert_eq!(feed["activities"].as_array().unwrap().len(), 1);
    assert_eq!(feed["live_agents"]["reviewer"]["agent"], "cursor-agent");
    assert_eq!(feed["live_agents"]["reviewer"]["status"], "working");

    // Validation error on empty action
    assert_eq!(
        record_agent_activity(w, &json!({"role": "reviewer", "action": "  "}))
            .unwrap_err()
            .0,
        400
    );
}
