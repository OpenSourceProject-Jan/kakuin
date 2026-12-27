use super::*;

#[test]
fn role_of_strips_prefixes_and_normalizes_underscores() {
    assert_eq!(role_of("team-reviewer"), Some("reviewer".into()));
    assert_eq!(role_of("team_sre_release"), Some("sre-release".into()));
    assert_eq!(role_of("test-engineer"), Some("test-engineer".into()));
    assert_eq!(role_of("unknown-role"), None);
    assert_eq!(role_of(""), None);
}

#[test]
fn role_in_parses_heading_only() {
    assert_eq!(
        role_in("# Role: security (veto)\ndetails"),
        Some("security".into())
    );
    assert_eq!(
        role_in("## Role: test-engineer\nmore"),
        Some("test-engineer".into())
    );
    assert_eq!(role_in("Role: security without hash"), None);
    assert_eq!(role_in("# Role: nonexistent"), None);
}

#[test]
fn brief_extracts_priority_keys_strips_newlines_and_truncates() {
    let long_cmd = format!("line1\n{}", "a".repeat(120));
    let args = json!({"command": long_cmd, "file_path": "src/lib.rs"});
    assert_eq!(brief(&args, false), "");
    let b = brief(&args, true);
    assert_eq!(b.chars().count(), 80);
    assert!(!b.contains('\n'));
    assert!(b.starts_with("line1 "));

    let fallback = json!({"file_path": "src/main.rs", "url": "https://example.com"});
    assert_eq!(brief(&fallback, true), "src/main.rs");
    assert_eq!(brief(&json!({}), true), "");
}
