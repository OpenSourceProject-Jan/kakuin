//! Bộ chuyển sự kiện hook (Claude Code / Antigravity) và cài/gỡ hook an toàn.
use crate::util::*;
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

const ROLES: &[&str] = &[
    "requirements",
    "architect",
    "implementer",
    "test-engineer",
    "verifier",
    "reviewer",
    "security",
    "sre-release",
];

fn role_of(name: &str) -> Option<String> {
    let n = name
        .strip_prefix("team-")
        .or_else(|| name.strip_prefix("team_"))
        .unwrap_or(name)
        .replace('_', "-");
    ROLES.contains(&n.as_str()).then_some(n)
}
fn role_in(text: &str) -> Option<String> {
    for (i, _) in text.match_indices("Role:") {
        if text[..i].trim_end().ends_with('#') {
            let name: String = text[i + 5..]
                .trim_start()
                .chars()
                .take_while(|c| c.is_ascii_lowercase() || *c == '-')
                .collect();
            if let Some(r) = role_of(&name) {
                return Some(r);
            }
        }
    }
    None
}
fn brief(args: &Value, detail: bool) -> String {
    if !detail {
        return String::new();
    }
    for k in [
        "command",
        "CommandLine",
        "file_path",
        "Path",
        "path",
        "pattern",
        "query",
        "description",
        "url",
    ] {
        if let Some(s) = args[k].as_str().filter(|s| !s.is_empty()) {
            return s.replace('\n', " ").chars().take(80).collect();
        }
    }
    String::new()
}
fn find_root(d: &Value) -> Option<PathBuf> {
    let start = d["cwd"]
        .as_str()
        .map(PathBuf::from)
        .or_else(|| std::env::current_dir().ok())?;
    let mut p = start.as_path();
    loop {
        if p.join(".team").is_dir() {
            return Some(p.to_path_buf());
        }
        p = p.parent()?;
    }
}
fn txt(v: &Value, n: usize, detail: bool) -> String {
    if detail {
        v.as_str().unwrap_or("").chars().take(n).collect()
    } else {
        String::new()
    }
}

/// `kakuin hook <claude|antigravity>`: đọc JSON từ stdin, ghi sự kiện chuẩn hóa. Luôn exit 0.
pub fn hook(src: &str) -> i32 {
    let mut s = String::new();
    let _ = std::io::stdin().read_to_string(&mut s);
    if let Ok(d) = serde_json::from_str::<Value>(&s) {
        if let Some(root) = find_root(&d) {
            let detail = std::env::var("KAKUIN_HOOK_DETAIL")
                .map(|v| v != "0")
                .unwrap_or(true);
            match src {
                "claude" => claude(&root, &d, detail),
                "antigravity" => agy(&root, &d, detail),
                _ => {}
            }
        }
    }
    if src == "antigravity" {
        print!("{{}}");
    }
    0
}

fn claude(w: &Path, d: &Value, detail: bool) {
    let ev = d["hook_event_name"].as_str().unwrap_or("");
    let at = d["agent_type"].as_str();
    let role = at.and_then(role_of).unwrap_or_else(|| {
        if d["agent_id"].is_string() {
            "agent".into()
        } else {
            "main".into()
        }
    });
    let arole = at.and_then(role_of).or(at.map(String::from));
    match ev {
        "SubagentStart" | "SubagentStop" => emit(
            w,
            if ev == "SubagentStart" {
                "agent_start"
            } else {
                "agent_end"
            },
            json!({"role": arole, "agent": d["agent_id"], "src": "claude"}),
        ),
        "PreToolUse" | "PostToolUse" | "PostToolUseFailure" => emit(
            w,
            "tool",
            json!({"role": role, "tool": d["tool_name"], "phase": match ev { "PreToolUse" => "start", "PostToolUse" => "end", _ => "fail" }, "detail": brief(&d["tool_input"], detail), "src": "claude"}),
        ),
        "UserPromptSubmit" => emit(
            w,
            "prompt",
            json!({"role": "main", "text": txt(&d["prompt"], 140, detail), "src": "claude"}),
        ),
        "Notification" => emit(
            w,
            "notify",
            json!({"role": role, "kind": d["notification_type"], "text": txt(&d["message"], 140, true), "src": "claude"}),
        ),
        "Stop" => emit(w, "turn_end", json!({"role": role, "src": "claude"})),
        "SessionStart" | "SessionEnd" => emit(w, "session", json!({"phase": ev, "src": "claude"})),
        _ => {}
    }
}

fn agy(w: &Path, d: &Value, detail: bool) {
    let ev = d["hookEventName"].as_str().unwrap_or("");
    let conv = d["conversationId"].as_str().unwrap_or("").to_string();
    let sub = conv != d["rootConversationId"].as_str().unwrap_or(&conv);
    let sp = team(w).join(".hook_state.json");
    let mut st = read_json(&sp).unwrap_or(json!({}));
    let mut role = st[&conv].as_str().map(String::from);
    if role.is_none() {
        if let Some(r) = role_in(d["lastUserInput"].as_str().unwrap_or("")) {
            st[&conv] = json!(r);
            let _ = write(&sp, &st.to_string());
            role = Some(r);
        }
    }
    let role = role.unwrap_or_else(|| if sub { "agent".into() } else { "main".into() });
    let tc = &d["toolCall"];
    match ev {
        "PreToolUse" | "PostToolUse" => {
            if ev == "PreToolUse" && tc["name"] == "invoke_subagent" {
                for s in tc["args"]["Subagents"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                {
                    let r = s["TypeName"]
                        .as_str()
                        .and_then(role_of)
                        .or_else(|| s["Role"].as_str().and_then(role_of))
                        .or_else(|| role_in(s["Prompt"].as_str().unwrap_or("")))
                        .or_else(|| s["TypeName"].as_str().map(String::from));
                    emit(w, "agent_start", json!({"role": r, "src": "antigravity"}));
                }
            }
            let phase = if ev == "PreToolUse" {
                "start"
            } else if d["error"].is_null() {
                "end"
            } else {
                "fail"
            };
            emit(
                w,
                "tool",
                json!({"role": role, "tool": tc["name"], "phase": phase, "detail": brief(&tc["args"], detail), "src": "antigravity"}),
            );
        }
        "Stop" => emit(w, "turn_end", json!({"role": role, "src": "antigravity"})),
        "SessionStart" => emit(w, "session", json!({"phase": ev, "src": "antigravity"})),
        _ => {}
    }
}

// ---- cài / gỡ hook ----
const CLAUDE: &[(&str, bool)] = &[
    ("SessionStart", false),
    ("UserPromptSubmit", false),
    ("PreToolUse", true),
    ("PostToolUse", true),
    ("PostToolUseFailure", true),
    ("SubagentStart", true),
    ("SubagentStop", true),
    ("Notification", false),
    ("Stop", false),
    ("SessionEnd", false),
];
const GROUP: &str = "kakuin";

fn ours(g: &Value) -> bool {
    g["hooks"]
        .as_array()
        .map(|a| {
            a.iter().any(|h| {
                h["command"]
                    .as_str()
                    .map(|c| c.contains("--kakuin"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false)
}
pub fn path(ai: &str, root: &Path, shared: bool) -> PathBuf {
    if ai == "claude" {
        root.join(".claude").join(if shared {
            "settings.json"
        } else {
            "settings.local.json"
        })
    } else {
        root.join(".agents").join("hooks.json")
    }
}
fn load(p: &Path) -> Value {
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(json!({}))
}
fn save(p: &Path, cfg: &Value, dry: bool) {
    if dry {
        return;
    }
    if p.exists() {
        let _ = fs::copy(
            p,
            p.with_file_name(format!(
                "{}.bak-{}",
                p.file_name().unwrap().to_string_lossy(),
                stamp()
            )),
        );
    }
    let _ = write(p, &pretty(cfg));
}

pub fn install(ai: &str, root: &Path, shared: bool, dry: bool) -> String {
    let exe = std::env::current_exe()
        .map(|e| e.display().to_string())
        .unwrap_or_else(|_| "kakuin".into());
    let cmd = format!("\"{}\" hook {} --kakuin", exe, ai);
    let p = path(ai, root, shared);
    let mut cfg = load(&p);
    let h = || json!({"type": "command", "command": cmd, "timeout": 10});
    if ai == "claude" {
        if !cfg["hooks"].is_object() {
            cfg["hooks"] = json!({});
        }
        for (ev, matcher) in CLAUDE {
            let mut groups: Vec<Value> = cfg["hooks"][*ev]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter(|g| !ours(g))
                .collect();
            let mut g = json!({"hooks": [h()]});
            if *matcher {
                g["matcher"] = json!("*");
            }
            groups.push(g);
            cfg["hooks"][*ev] = json!(groups);
        }
    } else {
        cfg[GROUP] = json!({"PreToolUse": [{"matcher": "*", "hooks": [h()]}], "PostToolUse": [{"matcher": "*", "hooks": [h()]}], "SessionStart": [h()], "Stop": [h()]});
    }
    save(&p, &cfg, dry);
    format!(
        "{}: đã cài hook vào {}{}",
        ai,
        p.display(),
        if dry { " (dry-run)" } else { "" }
    )
}

pub fn uninstall(ai: &str, root: &Path, shared: bool, dry: bool) -> String {
    let p = path(ai, root, shared);
    if !p.exists() {
        return format!("{}: không có {}", ai, p.display());
    }
    let mut cfg = load(&p);
    if ai == "claude" {
        if let Some(hooks) = cfg["hooks"].as_object_mut() {
            let keys: Vec<String> = hooks.keys().cloned().collect();
            for k in keys {
                let kept: Vec<Value> = hooks[&k]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|g| !ours(g))
                    .collect();
                if kept.is_empty() {
                    hooks.remove(&k);
                } else {
                    hooks[&k] = json!(kept);
                }
            }
            if hooks.is_empty() {
                cfg.as_object_mut().unwrap().remove("hooks");
            }
        }
    } else if let Some(o) = cfg.as_object_mut() {
        o.remove(GROUP);
    }
    save(&p, &cfg, dry);
    format!("{}: đã gỡ hook của kakuin khỏi {}", ai, p.display())
}

pub fn status(ai: &str, root: &Path, shared: bool) -> String {
    let p = path(ai, root, shared);
    let cfg = load(&p);
    let on = if ai == "claude" {
        cfg["hooks"]
            .as_object()
            .map(|h| {
                h.values()
                    .any(|gs| gs.as_array().map(|a| a.iter().any(ours)).unwrap_or(false))
            })
            .unwrap_or(false)
    } else {
        cfg.get(GROUP).is_some()
    };
    format!(
        "{}: {} ({})",
        ai,
        if on { "ĐÃ CÀI" } else { "chưa cài" },
        p.display()
    )
}
