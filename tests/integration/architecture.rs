//! Architecture boundary fitness tests enforcing the strict 5-layer dependency DAG:
//! L0 core -> L1 domain -> L2 infra -> L2.5 app -> L3 adapters.
use std::{
    fs,
    path::{Path, PathBuf},
};

fn walk_rs(dir: &Path, out: &mut Vec<PathBuf>) {
    if let Ok(rd) = fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk_rs(&p, out);
            } else if p.extension().and_then(|s| s.to_str()) == Some("rs") {
                out.push(p);
            }
        }
    }
}

fn code_lines(path: &Path) -> String {
    fs::read_to_string(path)
        .unwrap()
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn assert_layer_forbids(dir: &str, forbidden: &[&str]) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join(dir);
    let mut files = Vec::new();
    walk_rs(&root, &mut files);
    assert!(!files.is_empty(), "No .rs files found in {}", dir);
    for f in files {
        let src = code_lines(&f);
        for pat in forbidden {
            assert!(
                !src.contains(pat),
                "Architecture violation in {}: forbidden dependency '{}'",
                f.display(),
                pat
            );
        }
    }
}

#[test]
fn core_layer_has_no_upward_dependencies() {
    assert_layer_forbids(
        "src/core",
        &[
            "crate::domain",
            "crate::infra",
            "crate::app",
            "crate::adapters",
        ],
    );
}

#[test]
fn domain_layer_depends_only_on_core() {
    assert_layer_forbids(
        "src/domain",
        &["crate::infra", "crate::app", "crate::adapters"],
    );
}

#[test]
fn infra_layer_has_no_upward_deps_and_db_does_not_import_bridge() {
    assert_layer_forbids("src/infra", &["crate::app", "crate::adapters"]);
    let db_src = code_lines(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src/infra/db.rs"));
    assert!(
        !db_src.contains("bridge"),
        "Architecture violation: src/infra/db.rs must not depend on bridge"
    );
}

#[test]
fn app_layer_does_not_depend_on_adapters() {
    assert_layer_forbids("src/app", &["crate::adapters"]);
}

#[test]
fn sibling_adapters_are_strictly_isolated() {
    assert_layer_forbids(
        "src/adapters/http",
        &["crate::adapters::mcp", "adapters::mcp", "mcp::"],
    );
    assert_layer_forbids(
        "src/adapters/mcp",
        &["crate::adapters::http", "adapters::http", "http::"],
    );
}
