//! 1-Click IDE MCP Connector Engine for VS Code, Cursor, Claude Code, Antigravity, Windsurf, and Codex CLI.
//! L1 domain: depends strictly on `crate::core` (never infra, app, or adapters).
use crate::core::util::{pretty, read_json, stamp, write};
use serde_json::{json, Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

const CODEX_BEGIN: &str = "# kakuin:mcp:begin";
const CODEX_END: &str = "# kakuin:mcp:end";

pub const ALL_IDES: &[&str] = &[
    "vscode",
    "cursor",
    "claude",
    "antigravity",
    "windsurf",
    "codex",
];

#[derive(Clone, Copy)]
struct IdeSpec {
    id: &'static str,
    label: &'static str,
    scope: &'static str,
    format: &'static str,
    json_root_key: &'static str,
    supports_hooks: bool,
    vsix_compatible: bool,
}

fn spec_for(ide: &str) -> Option<IdeSpec> {
    match ide {
        "vscode" => Some(IdeSpec {
            id: "vscode",
            label: "VS Code",
            scope: "workspace",
            format: "json",
            json_root_key: "servers",
            supports_hooks: false,
            vsix_compatible: true,
        }),
        "cursor" => Some(IdeSpec {
            id: "cursor",
            label: "Cursor",
            scope: "workspace",
            format: "json",
            json_root_key: "mcpServers",
            supports_hooks: false,
            vsix_compatible: true,
        }),
        "claude" => Some(IdeSpec {
            id: "claude",
            label: "Claude Code",
            scope: "workspace",
            format: "json",
            json_root_key: "mcpServers",
            supports_hooks: true,
            vsix_compatible: false,
        }),
        "antigravity" => Some(IdeSpec {
            id: "antigravity",
            label: "Antigravity",
            scope: "user",
            format: "json",
            json_root_key: "mcpServers",
            supports_hooks: true,
            vsix_compatible: true,
        }),
        "windsurf" => Some(IdeSpec {
            id: "windsurf",
            label: "Windsurf",
            scope: "user",
            format: "json",
            json_root_key: "mcpServers",
            supports_hooks: false,
            vsix_compatible: true,
        }),
        "codex" => Some(IdeSpec {
            id: "codex",
            label: "Codex CLI",
            scope: "workspace",
            format: "toml",
            json_root_key: "",
            supports_hooks: false,
            vsix_compatible: false,
        }),
        _ => None,
    }
}

fn strip_win_verbatim(p: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let s = p.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{}", rest));
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    p
}

fn clean_abs_path(p: &Path) -> PathBuf {
    let abs = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    strip_win_verbatim(abs)
}

pub fn resolve_binary() -> String {
    std::env::current_exe()
        .map(strip_win_verbatim)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "kakuin".into())
}

fn resolve_home() -> Option<PathBuf> {
    if let Some(ov) = std::env::var_os("KAKUIN_HOME_OVERRIDE") {
        let p = PathBuf::from(ov);
        if !p.as_os_str().is_empty() {
            return Some(p);
        }
    }
    #[cfg(windows)]
    {
        if let Some(p) = std::env::var_os("USERPROFILE") {
            if !p.is_empty() {
                return Some(PathBuf::from(p));
            }
        }
    }
    std::env::var_os("HOME")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
}

fn config_path_for(spec: IdeSpec, w: &Path) -> Result<PathBuf, (u16, String)> {
    match spec.id {
        "vscode" => Ok(w.join(".vscode").join("mcp.json")),
        "cursor" => Ok(w.join(".cursor").join("mcp.json")),
        "claude" => Ok(w.join(".mcp.json")),
        "codex" => Ok(w.join(".codex").join("config.toml")),
        "antigravity" => {
            let home = resolve_home().ok_or_else(|| {
                (
                    500,
                    "Không xác định được thư mục home người dùng cho Antigravity.".into(),
                )
            })?;
            Ok(home.join(".gemini").join("config").join("mcp_config.json"))
        }
        "windsurf" => {
            let home = resolve_home().ok_or_else(|| {
                (
                    500,
                    "Không xác định được thư mục home người dùng cho Windsurf.".into(),
                )
            })?;
            Ok(home
                .join(".codeium")
                .join("windsurf")
                .join("mcp_config.json"))
        }
        _ => Err((400, format!("IDE không được hỗ trợ: {}", spec.id))),
    }
}

fn mcp_entry_json(spec: IdeSpec, bin: &str, abs_w: &str) -> Value {
    let args = json!(["mcp", "--workdir", abs_w]);
    if spec.id == "vscode" {
        json!({
            "type": "stdio",
            "command": bin,
            "args": args,
        })
    } else {
        json!({
            "command": bin,
            "args": args,
        })
    }
}

fn codex_block(bin: &str, abs_w: &str) -> String {
    let cmd_esc = serde_json::to_string(bin).unwrap_or_else(|_| "\"kakuin\"".into());
    let arg_w_esc = serde_json::to_string(abs_w).unwrap_or_else(|_| "\".\"".into());
    format!(
        "{}\n[mcp_servers.kakuin]\ncommand = {}\nargs = [\"mcp\", \"--workdir\", {}]\n{}\n",
        CODEX_BEGIN, cmd_esc, arg_w_esc, CODEX_END
    )
}

fn find_codex_block(content: &str) -> Option<(usize, usize)> {
    let start = content.find(CODEX_BEGIN)?;
    let tail = &content[start..];
    let rel_end = tail.find(CODEX_END)?;
    let mut end = start + rel_end + CODEX_END.len();
    if content[end..].starts_with("\r\n") {
        end += 2;
    } else if content[end..].starts_with('\n') {
        end += 1;
    }
    Some((start, end))
}

fn backup_file(path: &Path) -> Result<Option<PathBuf>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "config".into());
    let bak = path.with_file_name(format!("{}.bak-{}", name, stamp()));
    fs::copy(path, &bak).map_err(|e| format!("Không tạo được backup {}: {}", bak.display(), e))?;
    Ok(Some(bak))
}

fn is_connected(spec: IdeSpec, path: &Path) -> bool {
    if !path.exists() {
        return false;
    }
    if spec.format == "toml" {
        return fs::read_to_string(path)
            .map(|c| find_codex_block(&c).is_some() || c.contains("[mcp_servers.kakuin]"))
            .unwrap_or(false);
    }
    read_json(path)
        .and_then(|v| v.get(spec.json_root_key)?.get("kakuin").cloned())
        .is_some()
}

pub fn status_all(w: &Path) -> Value {
    let abs_w = clean_abs_path(w);
    let bin = resolve_binary();
    let mut connectors = Vec::with_capacity(ALL_IDES.len());
    let mut connected_count = 0usize;
    for id in ALL_IDES {
        let Some(spec) = spec_for(id) else { continue };
        let path = config_path_for(spec, &abs_w).ok();
        let connected = path
            .as_ref()
            .map(|p| is_connected(spec, p))
            .unwrap_or(false);
        if connected {
            connected_count += 1;
        }
        let exists = path.as_ref().map(|p| p.exists()).unwrap_or(false);
        connectors.push(json!({
            "id": spec.id,
            "label": spec.label,
            "scope": spec.scope,
            "format": spec.format,
            "config_path": path.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
            "connected": connected,
            "supports_hooks": spec.supports_hooks,
            "vsix_compatible": spec.vsix_compatible,
            "status": if connected {
                "connected"
            } else if exists {
                "disconnected"
            } else {
                "unconfigured"
            },
        }));
    }
    json!({
        "ok": true,
        "workdir": abs_w.to_string_lossy(),
        "binary": bin,
        "summary": {
            "connected": connected_count,
            "total": connectors.len(),
        },
        "connectors": connectors,
    })
}

pub fn connect_one(
    ide: &str,
    w: &Path,
    disconnect: bool,
    dry_run: bool,
) -> Result<Value, (u16, String)> {
    let spec = spec_for(ide).ok_or_else(|| {
        (
            400,
            format!(
                "IDE không hợp lệ '{}'. Hỗ trợ: {}",
                ide,
                ALL_IDES.join(", ")
            ),
        )
    })?;
    let abs_w = clean_abs_path(w);
    let abs_w_str = abs_w.to_string_lossy().into_owned();
    let bin = resolve_binary();
    let path = config_path_for(spec, &abs_w)?;
    let path_str = path.to_string_lossy().into_owned();

    if spec.format == "toml" {
        let existing = if path.exists() {
            fs::read_to_string(&path)
                .map_err(|e| (500, format!("Không đọc được {}: {}", path_str, e)))?
        } else {
            String::new()
        };
        let next = if disconnect {
            if let Some((start, end)) = find_codex_block(&existing) {
                let mut out = format!("{}{}", &existing[..start], &existing[end..]);
                while out.ends_with("\n\n\n") {
                    out.pop();
                }
                out
            } else {
                existing.clone()
            }
        } else {
            let block = codex_block(&bin, &abs_w_str);
            if let Some((start, end)) = find_codex_block(&existing) {
                format!("{}{}{}", &existing[..start], block, &existing[end..])
            } else if existing.is_empty() {
                block
            } else {
                let sep = if existing.ends_with("\n\n") {
                    ""
                } else if existing.ends_with('\n') {
                    "\n"
                } else {
                    "\n\n"
                };
                format!("{}{}{}", existing, sep, block)
            }
        };

        let changed = next != existing;
        let action = if !changed {
            "unchanged"
        } else if disconnect {
            "disconnected"
        } else if existing.is_empty() {
            "created"
        } else {
            "updated"
        };
        let mut backup = None;
        if changed && !dry_run {
            backup = backup_file(&path)
                .map_err(|e| (500, e))?
                .map(|p| p.to_string_lossy().into_owned());
            write(&path, &next)
                .map_err(|e| (500, format!("Không ghi được {}: {}", path_str, e)))?;
        }
        return Ok(json!({
            "ok": true,
            "ide": spec.id,
            "label": spec.label,
            "scope": spec.scope,
            "format": spec.format,
            "config_path": path_str,
            "action": action,
            "connected": !disconnect,
            "dry_run": dry_run,
            "backup": backup,
        }));
    }

    // JSON config (vscode / cursor / claude / antigravity / windsurf)
    let mut root: Value = if path.exists() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| (500, format!("Không đọc được {}: {}", path_str, e)))?;
        if raw.trim().is_empty() {
            json!({})
        } else {
            let parsed: Value = serde_json::from_str(&raw).map_err(|e| {
                (
                    500,
                    format!(
                        "File cấu hình {} không phải JSON hợp lệ (từ chối ghi đè): {}",
                        path_str, e
                    ),
                )
            })?;
            if !parsed.is_object() {
                return Err((
                    500,
                    format!("File cấu hình {} phải là JSON object.", path_str),
                ));
            }
            parsed
        }
    } else {
        json!({})
    };

    let existed = path.exists();
    let root_obj = root.as_object_mut().expect("checked object");
    let root_key = spec.json_root_key;
    let mut changed = false;

    if disconnect {
        if let Some(servers) = root_obj.get_mut(root_key).and_then(Value::as_object_mut) {
            if servers.remove("kakuin").is_some() {
                changed = true;
            }
        }
    } else {
        let entry = mcp_entry_json(spec, &bin, &abs_w_str);
        if !root_obj.get(root_key).is_some_and(Value::is_object) {
            root_obj.insert(root_key.into(), Value::Object(Map::new()));
            changed = true;
        }
        let servers = root_obj
            .get_mut(root_key)
            .and_then(Value::as_object_mut)
            .expect("inserted object");
        if servers.get("kakuin") != Some(&entry) {
            servers.insert("kakuin".into(), entry);
            changed = true;
        }
    }

    let action = if !changed {
        "unchanged"
    } else if disconnect {
        "disconnected"
    } else if !existed {
        "created"
    } else {
        "updated"
    };
    let mut backup = None;
    if changed && !dry_run {
        backup = backup_file(&path)
            .map_err(|e| (500, e))?
            .map(|p| p.to_string_lossy().into_owned());
        write(&path, &pretty(&root))
            .map_err(|e| (500, format!("Không ghi được {}: {}", path_str, e)))?;
    }

    Ok(json!({
        "ok": true,
        "ide": spec.id,
        "label": spec.label,
        "scope": spec.scope,
        "format": spec.format,
        "config_path": path_str,
        "action": action,
        "connected": !disconnect,
        "dry_run": dry_run,
        "backup": backup,
    }))
}

pub fn cmd_connect(w: &Path, target: &str, disconnect: bool, dry_run: bool, as_json: bool) -> i32 {
    if target.is_empty() || target == "status" {
        let st = status_all(w);
        if as_json {
            println!("{}", pretty(&st));
        } else {
            println!(
                "Kakuin IDE MCP Connectors ({})",
                st["workdir"].as_str().unwrap_or("")
            );
            if let Some(arr) = st["connectors"].as_array() {
                for c in arr {
                    let mark = if c["connected"].as_bool() == Some(true) {
                        "ON "
                    } else {
                        "off"
                    };
                    println!(
                        "  [{}] {:<12} {:<10} {}",
                        mark,
                        c["id"].as_str().unwrap_or(""),
                        c["scope"].as_str().unwrap_or(""),
                        c["config_path"].as_str().unwrap_or("")
                    );
                }
            }
        }
        return 0;
    }

    let targets: Vec<&str> = if target == "all" {
        ALL_IDES.to_vec()
    } else {
        target
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect()
    };

    let mut results = Vec::new();
    let mut had_err = false;
    for ide in targets {
        match connect_one(ide, w, disconnect, dry_run) {
            Ok(val) => results.push(val),
            Err((_, msg)) => {
                had_err = true;
                results.push(json!({"ok": false, "ide": ide, "error": msg}));
            }
        }
    }

    if as_json {
        println!(
            "{}",
            pretty(&json!({
                "ok": !had_err,
                "dry_run": dry_run,
                "disconnect": disconnect,
                "results": results,
            }))
        );
    } else {
        for r in &results {
            if r["ok"].as_bool() == Some(true) {
                let dry = if dry_run { " (dry-run)" } else { "" };
                println!(
                    "  [{}] {:<12} -> {}{}",
                    r["action"].as_str().unwrap_or(""),
                    r["ide"].as_str().unwrap_or(""),
                    r["config_path"].as_str().unwrap_or(""),
                    dry
                );
            } else {
                eprintln!(
                    "  [error] {}: {}",
                    r["ide"].as_str().unwrap_or(""),
                    r["error"].as_str().unwrap_or("")
                );
            }
        }
    }
    if had_err {
        2
    } else {
        0
    }
}

#[cfg(test)]
#[path = "../../tests/unit/connect.rs"]
mod tests;
