//! Kakuin (角印): đội AI engineering theo role, chỉ ký duyệt khi có bằng chứng. Một binary, phụ thuộc tối thiểu.
//! Kiến trúc 5 tầng một chiều (Ports & Adapters): core -> domain -> infra -> app -> adapters.
mod adapters;
mod app;
mod core;
mod domain;
mod infra;

use adapters::{http, mcp};
use core::util;
use domain::{connect, engine, hooks, init};
use std::path::PathBuf;

const HELP: &str = "kakuin: đội AI engineering chỉ ký duyệt khi có bằng chứng

Dùng: kakuin <lệnh> [tuỳ chọn]
  init [path] [--ai claude,codex,antigravity,generic|auto|all] [--user ID] [--force] [--dry-run] [-v]
  doctor [path]
  jev --task \"...\"                    câu hỏi có kiểu (JSON; 'handoff' là phần agent tự quyết)
  plan --tier low|standard|high [--json]
  gate --tier T [--allow-unverified] [--json]     exit 0 đạt, 1 hỏng/chưa kiểm chứng
  trace --spec SPEC.md --verdicts DIR [--json]    exit 0, 1 thiếu bằng chứng, 2 còn veto
  new-run | event --type T [--task --role --status --summary --run]
  hooks install|uninstall|status [--ai claude,antigravity|all] [--shared] [--dry-run]
  hook <claude|antigravity>             (do hook gọi; luôn exit 0)
  worktree list|create|gate|merge|remove <id>  quản lý Git worktree cô lập cho agent song song
  connect <ide|status|all> [--disconnect] [--dry-run] [--json]  cấu hình MCP 1-click cho 6 IDE
  mcp [--workdir DIR]                   MCP server stdio (JSON-RPC 2.0) cho IDE/AI agent
  ui [--host 127.0.0.1] [--port 8765] [--no-open]   giao diện web & workbench (Next.js, nhúng sẵn)
  version
Chung: --workdir DIR (mặc định thư mục hiện tại). Chưa chuyển sang Rust: `run` (headless) - dùng legacy/python.";

fn opt(a: &[String], k: &str) -> Option<String> {
    a.iter()
        .position(|x| x == k)
        .and_then(|i| a.get(i + 1).cloned())
}
fn has(a: &[String], k: &str) -> bool {
    a.iter().any(|x| x == k)
}
fn pos(a: &[String]) -> Option<String> {
    a.first().filter(|s| !s.starts_with('-')).cloned()
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first().cloned() else {
        println!("{}", HELP);
        std::process::exit(0)
    };
    let a = &args[1..];
    let w = PathBuf::from(
        opt(a, "--workdir")
            .or_else(|| {
                if matches!(cmd.as_str(), "init" | "doctor") {
                    pos(a)
                } else {
                    None
                }
            })
            .unwrap_or_else(|| ".".into()),
    );
    let need = |k: &str| {
        opt(a, k).unwrap_or_else(|| {
            eprintln!("Thiếu {}", k);
            std::process::exit(2)
        })
    };
    let code = match cmd.as_str() {
        "init" => init::cmd_init_for_user(
            &w,
            &opt(a, "--ai").unwrap_or("auto".into()),
            has(a, "--force"),
            has(a, "--dry-run"),
            has(a, "-v") || has(a, "--verbose"),
            opt(a, "--user").as_deref(),
        ),
        "doctor" => init::cmd_doctor(&w),
        "jev" => engine::cmd_jev(&w, &need("--task")),
        "plan" => engine::cmd_plan(&w, &need("--tier"), has(a, "--json")),
        "gate" => engine::cmd_gate(
            &w,
            &need("--tier"),
            has(a, "--allow-unverified"),
            has(a, "--json"),
        ),
        "trace" => engine::cmd_trace(&w, &need("--spec"), &need("--verdicts"), has(a, "--json")),
        "new-run" => {
            let s = util::stamp();
            let d = util::team(&w).join("runs").join(&s).join("verdicts");
            let _ = std::fs::create_dir_all(d.as_path());
            util::emit(&w, "run_start", serde_json::json!({"run": s}));
            println!(".team/runs/{}", s);
            0
        }
        "event" => {
            let mut f = serde_json::Map::new();
            for k in ["run", "task", "role", "status", "summary"] {
                if let Some(v) = opt(a, &format!("--{}", k)) {
                    f.insert(k.into(), v.into());
                }
            }
            util::emit(&w, &need("--type"), serde_json::Value::Object(f));
            0
        }
        "hooks" => {
            let action = a.first().cloned().unwrap_or_default();
            let ai = opt(a, "--ai").unwrap_or("all".into());
            let list: Vec<String> = if ai == "all" {
                vec!["claude".into(), "antigravity".into()]
            } else {
                ai.split(',').map(String::from).collect()
            };
            let w = w.canonicalize().unwrap_or(w);
            for t in &list {
                if !["claude", "antigravity"].contains(&t.as_str()) {
                    eprintln!("Hook chỉ hỗ trợ: claude, antigravity (Codex chưa xác nhận định dạng hook).");
                    std::process::exit(2)
                }
                let (sh, dry) = (has(a, "--shared"), has(a, "--dry-run"));
                println!(
                    "{}",
                    match action.as_str() {
                        "install" => hooks::install(t, &w, sh, dry),
                        "uninstall" => hooks::uninstall(t, &w, sh, dry),
                        "status" => hooks::status(t, &w, sh),
                        _ => {
                            eprintln!("hooks install|uninstall|status");
                            std::process::exit(2)
                        }
                    }
                );
            }
            0
        }
        "hook" => app::workflow::cmd_hook(a.first().map(String::as_str).unwrap_or("")),
        "worktree" => app::workflow::cmd_worktree(&w, a),
        "connect" => connect::cmd_connect(
            &w,
            a.first()
                .filter(|s| !s.starts_with('-'))
                .map(String::as_str)
                .unwrap_or("status"),
            has(a, "--disconnect"),
            has(a, "--dry-run"),
            has(a, "--json"),
        ),
        "mcp" => mcp::serve(&w),
        "ui" => http::serve(
            &w,
            &opt(a, "--host").unwrap_or_else(|| "127.0.0.1".into()),
            opt(a, "--port")
                .and_then(|p| p.parse().ok())
                .unwrap_or(8765),
            !has(a, "--no-open"),
        ),
        "version" | "--version" | "-V" => {
            println!("kakuin {}", env!("CARGO_PKG_VERSION"));
            0
        }
        "help" | "--help" | "-h" => {
            println!("{}", HELP);
            0
        }
        other => {
            eprintln!("Lệnh không hợp lệ: {}\n\n{}", other, HELP);
            2
        }
    };
    std::process::exit(code);
}
