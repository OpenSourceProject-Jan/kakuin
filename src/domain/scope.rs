//! Spec Scope Guard (Anti-Drift): parses allowed/forbidden path patterns from SPEC.md and active workflows,
//! evaluates changed files without shell interpolation, and flags drift deterministically.
//! L1 domain: depends strictly on `crate::core` and `std` (never infra, app, or adapters).
use crate::core::util::{read_json, team};
use serde_json::{json, Value};
use std::{fs, path::Path, process::Command};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ScopeRules {
    pub allowed_paths: Vec<String>,
    pub forbidden_paths: Vec<String>,
}

fn norm_path(raw: &str) -> String {
    let mut s = raw.trim().replace('\\', "/");
    while let Some(rest) = s.strip_prefix("./") {
        s = rest.to_string();
    }
    s.trim_start_matches('/').to_string()
}

fn push_unique(out: &mut Vec<String>, raw: &str) {
    let n = norm_path(raw);
    if !n.is_empty() && !out.iter().any(|x| x == &n) {
        out.push(n);
    }
}

fn split_csv(val: &str, out: &mut Vec<String>) {
    for part in val.split(',') {
        let cleaned = part
            .trim()
            .trim_matches('`')
            .trim_matches('"')
            .trim_matches('\'');
        push_unique(out, cleaned);
    }
}

/// Parses scope directives from Markdown SPEC lines:
/// - `allowed_paths: src/**, tests/**`
/// - `forbidden_paths: .env, infra/**`
/// - `- allow: src/domain/`
/// - `- forbid: Cargo.lock`
pub fn parse_spec_scope(spec_md: &str) -> ScopeRules {
    let mut rules = ScopeRules::default();
    for line in spec_md.lines() {
        let t = line.trim();
        let low = t.to_ascii_lowercase();
        if let Some(rest) = low.strip_prefix("allowed_paths:") {
            let orig = &t[t.len() - rest.len()..];
            split_csv(orig, &mut rules.allowed_paths);
        } else if let Some(rest) = low.strip_prefix("forbidden_paths:") {
            let orig = &t[t.len() - rest.len()..];
            split_csv(orig, &mut rules.forbidden_paths);
        } else if let Some(rest) = low.strip_prefix("- allow:") {
            let orig = &t[t.len() - rest.len()..];
            split_csv(orig, &mut rules.allowed_paths);
        } else if let Some(rest) = low.strip_prefix("- forbid:") {
            let orig = &t[t.len() - rest.len()..];
            split_csv(orig, &mut rules.forbidden_paths);
        }
    }
    rules
}

/// O(|pat| * |txt|) DP glob matcher supporting `**/` (0+ dirs), `**` (any chars incl `/`),
/// `*` (any chars except `/`), and `?` (single char except `/`). Zero ReDoS risk, MSRV 1.75.
fn glob_match_bytes(pat: &[u8], txt: &[u8]) -> bool {
    #[derive(Clone, Copy)]
    enum Tok {
        Lit(u8),
        AnyChar,
        Star,
        GlobStar,
        GlobStarSlash,
    }
    let mut toks: Vec<Tok> = Vec::with_capacity(pat.len());
    let mut i = 0;
    while i < pat.len() {
        if pat[i] == b'*' && pat.get(i + 1) == Some(&b'*') {
            if pat.get(i + 2) == Some(&b'/') {
                toks.push(Tok::GlobStarSlash);
                i += 3;
            } else {
                toks.push(Tok::GlobStar);
                i += 2;
            }
        } else if pat[i] == b'*' {
            toks.push(Tok::Star);
            i += 1;
        } else if pat[i] == b'?' {
            toks.push(Tok::AnyChar);
            i += 1;
        } else {
            toks.push(Tok::Lit(pat[i]));
            i += 1;
        }
    }

    let m = toks.len();
    let n = txt.len();
    let mut dp = vec![vec![false; n + 1]; m + 1];
    dp[0][0] = true;
    for r in 1..=m {
        dp[r][0] = match toks[r - 1] {
            Tok::Star | Tok::GlobStar | Tok::GlobStarSlash => dp[r - 1][0],
            _ => false,
        };
        for c in 1..=n {
            let ch = txt[c - 1];
            dp[r][c] = match toks[r - 1] {
                Tok::Lit(b) => dp[r - 1][c - 1] && ch == b,
                Tok::AnyChar => dp[r - 1][c - 1] && ch != b'/',
                Tok::Star => dp[r - 1][c] || (dp[r][c - 1] && ch != b'/'),
                Tok::GlobStar => dp[r - 1][c] || dp[r][c - 1],
                Tok::GlobStarSlash => {
                    dp[r - 1][c]
                        || (ch == b'/' && (dp[r - 1][c - 1] || dp[r][c - 1]))
                        || (ch != b'/' && dp[r][c - 1])
                }
            };
        }
    }
    dp[m][n]
}

pub fn matches_pattern(path: &str, pattern: &str) -> bool {
    let p = norm_path(path);
    let pat = norm_path(pattern);
    if pat.is_empty() {
        return false;
    }
    if pat.ends_with('/') {
        return p.starts_with(&pat);
    }
    if !pat.contains('*') && !pat.contains('?') {
        return p == pat || p.starts_with(&format!("{}/", pat));
    }
    glob_match_bytes(pat.as_bytes(), p.as_bytes())
}

pub fn evaluate_scope(changed_files: &[String], allowed: &[String], forbidden: &[String]) -> Value {
    let clean_allowed: Vec<String> = allowed
        .iter()
        .map(|s| norm_path(s))
        .filter(|s| !s.is_empty())
        .collect();
    let clean_forbidden: Vec<String> = forbidden
        .iter()
        .map(|s| norm_path(s))
        .filter(|s| !s.is_empty())
        .collect();
    let files: Vec<String> = changed_files
        .iter()
        .map(|s| norm_path(s))
        .filter(|s| !s.is_empty() && !s.starts_with(".team/"))
        .collect();

    if clean_allowed.is_empty() && clean_forbidden.is_empty() {
        return json!({
            "configured": false,
            "ok": true,
            "status": "unconfigured",
            "allowed_paths": clean_allowed,
            "forbidden_paths": clean_forbidden,
            "changed_files": files,
            "in_scope": files,
            "violations": [],
        });
    }

    let mut in_scope = Vec::new();
    let mut violations = Vec::new();

    for f in &files {
        if let Some(rule) = clean_forbidden.iter().find(|r| matches_pattern(f, r)) {
            violations.push(json!({
                "path": f,
                "reason": "forbidden",
                "rule": rule,
            }));
            continue;
        }
        if !clean_allowed.is_empty() && !clean_allowed.iter().any(|r| matches_pattern(f, r)) {
            violations.push(json!({
                "path": f,
                "reason": "out_of_scope",
                "rule": clean_allowed.join(", "),
            }));
            continue;
        }
        in_scope.push(f.clone());
    }

    let ok = violations.is_empty();
    json!({
        "configured": true,
        "ok": ok,
        "status": if ok { "pass" } else { "fail" },
        "allowed_paths": clean_allowed,
        "forbidden_paths": clean_forbidden,
        "changed_files": files,
        "in_scope": in_scope,
        "violations": violations,
    })
}

fn latest_spec_md(w: &Path) -> Option<String> {
    let runs_dir = team(w).join("runs");
    let mut dirs: Vec<_> = fs::read_dir(runs_dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    let spec_path = dirs.last()?.join("SPEC.md");
    fs::read_to_string(spec_path).ok()
}

/// Merges scope rules from `spec_md` (or latest `.team/runs/*/SPEC.md`) and active workflows in `.team/workflows.json`.
pub fn workspace_scope_rules(w: &Path, spec_md: Option<&str>) -> ScopeRules {
    let mut rules = ScopeRules::default();
    if let Some(s) = spec_md {
        let parsed = parse_spec_scope(s);
        for p in parsed.allowed_paths {
            push_unique(&mut rules.allowed_paths, &p);
        }
        for p in parsed.forbidden_paths {
            push_unique(&mut rules.forbidden_paths, &p);
        }
    } else if let Some(s) = latest_spec_md(w) {
        let parsed = parse_spec_scope(&s);
        for p in parsed.allowed_paths {
            push_unique(&mut rules.allowed_paths, &p);
        }
        for p in parsed.forbidden_paths {
            push_unique(&mut rules.forbidden_paths, &p);
        }
    }

    if let Some(wf_doc) = read_json(&team(w).join("workflows.json")) {
        if let Some(arr) = wf_doc["workflows"].as_array() {
            for wf in arr {
                if wf["active"].as_bool() != Some(true) {
                    continue;
                }
                if let Some(ap) = wf["allowed_paths"].as_array() {
                    for v in ap {
                        if let Some(s) = v.as_str() {
                            push_unique(&mut rules.allowed_paths, s);
                        }
                    }
                }
                if let Some(fp) = wf["forbidden_paths"].as_array() {
                    for v in fp {
                        if let Some(s) = v.as_str() {
                            push_unique(&mut rules.forbidden_paths, s);
                        }
                    }
                }
            }
        }
    }
    rules
}

/// Reads modified and untracked workspace files via `git status --porcelain=v1 -uall` (no shell).
pub fn git_changed_files(w: &Path) -> Vec<String> {
    let Ok(out) = Command::new("git")
        .args(["status", "--porcelain=v1", "-uall"])
        .current_dir(w)
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut files = Vec::new();
    for line in text.lines() {
        if line.len() < 4 {
            continue;
        }
        let raw = &line[3..];
        let picked = raw.split(" -> ").last().unwrap_or(raw).trim();
        let unquoted = picked.trim_matches('"');
        let n = norm_path(unquoted);
        if !n.is_empty() && !n.starts_with(".team/") {
            push_unique(&mut files, &n);
        }
    }
    files
}

#[cfg(test)]
#[path = "../../tests/unit/scope.rs"]
mod tests;
