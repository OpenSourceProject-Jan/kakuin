use super::*;

#[test]
fn matches_glob_prefix_and_exact_patterns() {
    assert!(matches_pattern("src/domain/engine.rs", "src/**"));
    assert!(matches_pattern("src/main.rs", "src/*.rs"));
    assert!(!matches_pattern("src/domain/engine.rs", "src/*.rs"));
    assert!(matches_pattern("site/app/page.tsx", "site/"));
    assert!(matches_pattern("site/app/page.tsx", "site"));
    assert!(matches_pattern(".env", ".env"));
    assert!(matches_pattern(".env.production", ".env*"));
    assert!(matches_pattern("a/b/c.rs", "a/**/c.rs"));
    assert!(matches_pattern("a/c.rs", "a/**/c.rs"));
}

#[test]
fn parse_spec_scope_supports_all_directives() {
    let md = r#"
# Task Spec
allowed_paths: src/**, ./tests/**
forbidden_paths: .env, Cargo.lock
- allow: docs/
- forbid: `secrets/**`
- AC-1: Works cleanly
"#;
    let r = parse_spec_scope(md);
    assert_eq!(r.allowed_paths, vec!["src/**", "tests/**", "docs/"]);
    assert_eq!(r.forbidden_paths, vec![".env", "Cargo.lock", "secrets/**"]);
}

#[test]
fn evaluate_scope_ignores_team_dir_and_enforces_forbidden_precedence() {
    let changed = vec![
        ".team/events.ndjson".into(),
        "src/lib.rs".into(),
        "src/secret.env".into(),
        "README.md".into(),
    ];
    let allowed = vec!["src/**".into()];
    let forbidden = vec!["**/*.env".into()];
    let res = evaluate_scope(&changed, &allowed, &forbidden);
    assert_eq!(res["configured"], true);
    assert_eq!(res["ok"], false);
    assert_eq!(res["status"], "fail");
    assert_eq!(res["in_scope"], json!(["src/lib.rs"]));
    let viols = res["violations"].as_array().unwrap();
    assert_eq!(viols.len(), 2);
    assert_eq!(viols[0]["path"], "src/secret.env");
    assert_eq!(viols[0]["reason"], "forbidden");
    assert_eq!(viols[1]["path"], "README.md");
    assert_eq!(viols[1]["reason"], "out_of_scope");

    let uncfg = evaluate_scope(&changed, &[], &[]);
    assert_eq!(uncfg["configured"], false);
    assert_eq!(uncfg["status"], "unconfigured");
    assert_eq!(uncfg["ok"], true);
}
