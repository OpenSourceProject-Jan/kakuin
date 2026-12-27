use super::*;
use std::path::PathBuf;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

struct TempDir(PathBuf);
impl TempDir {
    fn new(label: &str) -> Self {
        let p = std::env::temp_dir().join(format!(
            "kakuin-unit-bridge-{}-{}-{}",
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
fn ide_registry_register_dedup_and_heartbeat() {
    let reg = IdeRegistry::new();
    let s1 = reg.register("vscode", "VS Code", "1.95", "/repo/a", vec!["sse".into()]);
    let id1 = s1["id"].as_str().unwrap().to_string();

    // Re-registering same (client, workspace) updates instead of duplicating
    let s1_upd = reg.register(
        "vscode",
        "VS Code Insiders",
        "1.96",
        "/repo/a",
        vec!["sse".into(), "inbox".into()],
    );
    assert_eq!(s1_upd["id"], id1);
    assert_eq!(s1_upd["version"], "1.96");
    assert_eq!(reg.list().len(), 1);

    // Distinct workspace creates a second session
    let s2 = reg.register("vscode", "VS Code", "1.95", "/repo/b", vec![]);
    assert_ne!(s2["id"], id1);
    assert_eq!(reg.list().len(), 2);

    // Heartbeat updates active_file and diagnostics
    assert!(reg.heartbeat(
        &id1,
        Some("src/main.rs".into()),
        Some(json!({"errors": 1, "warnings": 2}))
    ));
    let found = reg.list().into_iter().find(|x| x["id"] == id1).unwrap();
    assert_eq!(found["active_file"], "src/main.rs");
    assert_eq!(found["diagnostics"]["errors"], 1);

    // Whitespace-only active_file clears it
    assert!(reg.heartbeat(&id1, Some("   ".into()), None));
    let cleared = reg.list().into_iter().find(|x| x["id"] == id1).unwrap();
    assert!(cleared["active_file"].is_null());

    // Unknown session returns false
    assert!(!reg.heartbeat("ide-missing", None, None));
}

#[test]
fn inbox_push_read_filter_and_idempotent_ack() {
    let tmp = TempDir::new("inbox");
    let w = &tmp.0;

    let m1 = push_inbox(w, "implementer", "directive", "Fix UTF-8", None, "ui");
    let m2 = push_inbox(w, "security", "note", "Audit JWT", None, "ui");
    let id1 = m1["id"].as_str().unwrap();
    let id2 = m2["id"].as_str().unwrap();

    assert_eq!(pending_inbox_count(w), 2);
    let filtered = read_inbox(w, Some("pending"), Some("security"));
    assert_eq!(filtered["messages"].as_array().unwrap().len(), 1);
    assert_eq!(filtered["messages"][0]["id"], id2);

    let ack1 = ack_inbox(w, id1, "vscode", Some("Done!")).unwrap();
    assert_eq!(ack1["status"], "acked");
    assert_eq!(ack1["acked_by"], "vscode");
    assert_eq!(ack1["reply"], "Done!");
    assert_eq!(pending_inbox_count(w), 1);

    let ack_again = ack_inbox(w, id1, "vscode", None).unwrap();
    assert_eq!(ack_again["already_acked"], true);

    assert!(ack_inbox(w, "msg-does-not-exist", "vscode", None).is_err());

    let acked_only = read_inbox(w, Some("acked"), None);
    assert_eq!(acked_only["messages"].as_array().unwrap().len(), 1);
    assert_eq!(acked_only["messages"][0]["id"], id1);
}
