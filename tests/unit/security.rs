use super::*;

#[test]
fn ct_eq_truth_table() {
    assert!(ct_eq(b"", b""));
    assert!(ct_eq(b"deadbeef", b"deadbeef"));
    assert!(!ct_eq(b"deadbeef", b"eeadbeef"));
    assert!(!ct_eq(b"deadbeef", b"deadaeef"));
    assert!(!ct_eq(b"deadbeef", b"deadbeee"));
    assert!(!ct_eq(b"abc", b"abcd"));
    assert!(!ct_eq(b"abcd", b"abc"));
    assert!(!ct_eq(b"", b"a"));
}

#[test]
fn generate_token_format_and_uniqueness() {
    let t1 = generate_token();
    let t2 = generate_token();
    assert_eq!(t1.len(), 32);
    assert_eq!(t2.len(), 32);
    assert!(t1
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    assert_ne!(t1, t2);
}

#[test]
fn safe_ident_and_safe_run_id_validation() {
    assert_eq!(safe_ident("  impl_1-ok  ", 20, "fb"), "impl_1-ok");
    assert_eq!(safe_ident("", 20, "fb"), "fb");
    assert_eq!(safe_ident("   ", 20, "fb"), "fb");
    assert_eq!(safe_ident("too-long-identifier", 8, "fb"), "fb");
    assert_eq!(safe_ident("bad space", 20, "fb"), "fb");
    assert_eq!(safe_ident("bad/slash", 20, "fb"), "fb");
    assert_eq!(safe_ident("việt", 20, "fb"), "fb");

    assert!(safe_run_id("20261227-120000-1"));
    assert!(!safe_run_id(""));
    assert!(!safe_run_id(".."));
    assert!(!safe_run_id("a/../b"));
    assert!(!safe_run_id("a/b"));
    assert!(!safe_run_id(r"a\b"));
}

#[test]
fn safe_rel_path_blocks_traversal_and_absolute_paths() {
    let root = Path::new("workspace");
    assert_eq!(safe_rel_path(root, "SPEC.md"), Some(root.join("SPEC.md")));
    assert_eq!(
        safe_rel_path(root, "runs/r1/verdicts"),
        Some(root.join("runs").join("r1").join("verdicts"))
    );
    assert!(safe_rel_path(root, "").is_none());
    assert!(safe_rel_path(root, "  SPEC.md").is_none());
    assert!(safe_rel_path(root, "SPEC.md\0.txt").is_none());
    assert!(safe_rel_path(root, "../secret").is_none());
    assert!(safe_rel_path(root, "a/../../b").is_none());
    assert!(safe_rel_path(root, "/etc/passwd").is_none());
    assert!(safe_rel_path(root, r"C:\Windows\System32").is_none());
}
