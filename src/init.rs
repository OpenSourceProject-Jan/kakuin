//! `init` và `doctor`: sinh skill/sub-agent riêng cho từng công cụ từ MỘT nguồn (data/ nhúng sẵn trong binary).
use crate::util::*;
use serde_json::{json, Value};
use std::{fs, path::Path};

const SKILLS: &[&str] = &[
    "team-dev",
    "team-spec",
    "team-plan",
    "team-verify",
    "team-review",
];
const MD_B: &str = "<!-- kakuin:begin -->";
const MD_E: &str = "<!-- kakuin:end -->";
const TM_B: &str = "# kakuin:begin";
const TM_E: &str = "# kakuin:end";
const RUNTIME: &[&str] = &["config/", "roles/", "templates/", "schemas/"];

fn desc(role: &str) -> &'static str {
    match role {
        "requirements" => "Viết SPEC.md rõ ràng với Acceptance Criteria có ID từ requirement đã được làm rõ.",
        "architect" => "Viết Design Doc và hợp đồng API (goals/non-goals, alternatives, cross-cutting) trước khi code.",
        "implementer" => "Hiện thực thiết kế bằng các thay đổi nhỏ, mỗi thay đổi một mục đích, có mô tả what/why.",
        "test-engineer" => "Viết test từ SPEC và hợp đồng API, độc lập với người viết code; ưu tiên test nhỏ, ổn định.",
        "verifier" => "Kiểm chứng độc lập: chạy lại trên bản sạch, bắt flaky, lập ma trận AC -> bằng chứng.",
        "reviewer" => "Review code độc lập từ diff + SPEC theo 8 mục; có quyền veto khi có blocker.",
        "security" => "Threat model (STRIDE) ở pha thiết kế và kiểm chứng biện pháp trên code thật; có quyền veto.",
        "sre-release" => "Rà soát vận hành sớm, lập PRR, runbook và kế hoạch rollout/rollback; có quyền veto.",
        _ => "",
    }
}

#[derive(Clone, PartialEq)]
pub enum K {
    File,
    Block,
    Once,
}
pub struct Item {
    pub kind: K,
    pub rel: String,
    pub content: String,
}
fn it(kind: K, rel: &str, content: String) -> Item {
    Item {
        kind,
        rel: rel.into(),
        content,
    }
}

fn render_skill(name: &str, claude: bool) -> String {
    let mut t = data_str(&format!("skills/{}/SKILL.md", name))
        .replace("\r\n", "\n")
        .replace("{{CLI}}", "kakuin");
    if claude {
        if let Some(i) = t.find("\n---\n") {
            t.insert_str(i, "\nuser-invocable: true");
        }
    }
    t
}
fn role_prompt(prompt: &str) -> String {
    format!(
        "{}\n\n---\n{}",
        data_str(prompt).trim_end(),
        data_str("roles/_common.md")
    )
}
fn toml_string(t: &str) -> String {
    if !t.contains("'''") {
        format!("'''\n{}\n'''", t)
    } else {
        format!(
            "\"\"\"\n{}\n\"\"\"",
            t.replace('\\', "\\\\").replace("\"\"\"", "\\\"\\\"\\\"")
        )
    }
}
fn js(s: &str) -> String {
    serde_json::to_string(s).unwrap()
}

fn agents_block() -> String {
    format!("{}\n## Kakuin (đội AI agent theo role)\nDự án dùng Kakuin. Lệnh: `/team-dev` (Codex: `$team-dev`), `/team-spec`, `/team-plan`, `/team-verify`, `/team-review`.\n- Runtime ở `.team/`. Lệnh xác định: `kakuin <jev|plan|gate|trace|new-run|event|doctor>`.\n- Lệnh kiểm tra (build/lint/test/...) cấu hình ở `.team/project.json`; chưa cấu hình nghĩa là chưa kiểm chứng.\n- Không báo \"xong\" khi chưa có bằng chứng mới; người làm khác người kiểm.\n{}\n", MD_B, MD_E)
}

fn detect_commands(root: &Path) -> Value {
    let mut c = serde_json::Map::new();
    if let Some(p) = read_json(&root.join("package.json")) {
        for n in ["build", "lint", "test"] {
            if p["scripts"][n].is_string() {
                c.insert(
                    n.into(),
                    json!(if n == "test" {
                        "npm test".to_string()
                    } else {
                        format!("npm run {}", n)
                    }),
                );
            }
        }
    }
    let py: String = ["pyproject.toml", "requirements.txt", "requirements-dev.txt"]
        .iter()
        .filter_map(|f| fs::read_to_string(root.join(f)).ok())
        .collect();
    if py.contains("pytest") {
        c.entry("test").or_insert(json!("python -m pytest -q"));
    }
    if root.join("go.mod").exists() {
        c.entry("build").or_insert(json!("go build ./..."));
        c.entry("test").or_insert(json!("go test ./..."));
    }
    if root.join("Cargo.toml").exists() {
        c.entry("build").or_insert(json!("cargo build"));
        c.entry("test").or_insert(json!("cargo test"));
        c.entry("lint")
            .or_insert(json!("cargo clippy -- -D warnings"));
    }
    Value::Object(c)
}

pub fn detect_targets(root: &Path) -> Vec<String> {
    let mut t = vec![];
    if root.join(".claude").exists() || root.join("CLAUDE.md").exists() {
        t.push("claude".to_string());
    }
    if root.join(".codex").exists() {
        t.push("codex".into());
    }
    if root.join(".gemini").exists() || root.join("GEMINI.md").exists() {
        t.push("antigravity".into());
    }
    if t.is_empty() {
        t = vec!["claude".into(), "codex".into(), "antigravity".into()];
    }
    t
}

pub fn build_plan(root: &Path, targets: &[String]) -> Vec<Item> {
    let mut items = vec![];
    for (name, bytes) in DATA.iter() {
        if RUNTIME.iter().any(|p| name.starts_with(p)) && !name.starts_with("roles/experimental/_")
        {
            items.push(it(
                K::File,
                &format!(".team/{}", name),
                String::from_utf8_lossy(bytes).into_owned(),
            ));
        }
    }
    items.push(it(
        K::File,
        ".team/main_agent.md",
        data_str("main_agent.md"),
    ));
    items.push(it(
        K::File,
        ".team/.gitignore",
        "runs/\nevents.ndjson\n.hook_state.json\n.gate-*.log\n".into(),
    ));
    let det = detect_commands(root);
    let names: Vec<&String> = det.as_object().unwrap().keys().collect();
    items.push(it(K::Once, ".team/project.json", pretty(&json!({"_note": "Mỗi check là MỘT lệnh shell chạy ở gốc dự án; exit code 0 là pass. Đặt ngưỡng (coverage...) trong chính lệnh. Check thiếu = chưa kiểm chứng. Các lệnh dưới đây chỉ là gợi ý tự động, hãy kiểm tra và bổ sung (coverage, sast, sca).", "_detected": names, "commands": det}))));
    items.push(it(K::Block, "AGENTS.md", agents_block()));
    let roles = cfg(root, "config/roles.json");
    let roles = roles["roles"].as_object().cloned().unwrap_or_default();
    if targets.iter().any(|t| t == "claude") {
        for s in SKILLS {
            items.push(it(
                K::File,
                &format!(".claude/skills/{}/SKILL.md", s),
                render_skill(s, true),
            ));
        }
        for (r, d) in &roles {
            let tools = if r == "reviewer" {
                "tools: Read, Grep, Glob, Bash\n"
            } else {
                ""
            };
            let description = js(&format!(
                "Dùng khi Main Agent của team-dev giao task role {}. {}",
                r,
                desc(r)
            ));
            items.push(it(
                K::File,
                &format!(".claude/agents/team-{}.md", r),
                format!(
                    "---\nname: team-{}\ndescription: {}\n{}---\n\n{}",
                    r,
                    description,
                    tools,
                    role_prompt(d["prompt"].as_str().unwrap_or(""))
                ),
            ));
        }
        items.push(it(
            K::Block,
            "CLAUDE.md",
            format!("{}\n@AGENTS.md\n{}\n", MD_B, MD_E),
        ));
    }
    if targets
        .iter()
        .any(|t| ["codex", "antigravity", "generic"].contains(&t.as_str()))
    {
        for s in SKILLS {
            items.push(it(
                K::File,
                &format!(".agents/skills/{}/SKILL.md", s),
                render_skill(s, false),
            ));
        }
    }
    if targets.iter().any(|t| t == "codex") {
        for (r, d) in &roles {
            let sandbox = if r == "reviewer" {
                "read-only"
            } else {
                "workspace-write"
            };
            let description = format!(
                "Dùng khi Main Agent của team-dev giao task role {}. {}",
                r,
                desc(r)
            );
            items.push(it(
                K::File,
                &format!(".codex/agents/team_{}.toml", r.replace('-', "_")),
                format!(
                    "name = {}\ndescription = {}\nsandbox_mode = {}\ndeveloper_instructions = {}\n",
                    js(&format!("team_{}", r.replace('-', "_"))),
                    js(&description),
                    js(sandbox),
                    toml_string(&role_prompt(d["prompt"].as_str().unwrap_or("")))
                ),
            ));
        }
        items.push(it(
            K::Block,
            ".codex/config.toml",
            format!(
                "{}\n[agents]\nmax_threads = 6\nmax_depth = 1\n{}\n",
                TM_B, TM_E
            ),
        ));
    }
    items
}

fn replace_block(cur: &str, block: &str, b: &str, e: &str) -> String {
    if let (Some(i), Some(j)) = (cur.find(b), cur.find(e)) {
        if j > i {
            let mut end = j + e.len();
            if cur[end..].starts_with('\n') {
                end += 1;
            }
            return format!("{}{}{}", &cur[..i], block, &cur[end..]);
        }
    }
    let sep = if cur.is_empty() || cur.ends_with("\n\n") {
        ""
    } else if cur.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    format!("{}{}{}", cur, sep, block)
}

pub fn apply(root: &Path, items: &[Item], force: bool, dry: bool) -> Vec<(String, String)> {
    let mut rep = vec![];
    for i in items {
        let p = root.join(&i.rel);
        let exists = p.exists();
        let status = match i.kind {
            K::Once => {
                if !exists && !dry {
                    let _ = write(&p, &i.content);
                }
                if exists {
                    "kept"
                } else {
                    "created"
                }
            }
            K::Block => {
                let cur = fs::read_to_string(&p).unwrap_or_default();
                let (b, e) = if i.rel.ends_with(".toml") {
                    (TM_B, TM_E)
                } else {
                    (MD_B, MD_E)
                };
                if i.rel.ends_with(".toml") {
                    let outside = replace_block(&cur, "", b, e);
                    if outside.lines().any(|l| l.starts_with("[agents]")) && !cur.contains(b) {
                        rep.push((
                            "manual".to_string(),
                            format!(
                                "{}  (đã có [agents]; hãy tự đặt max_threads / max_depth nếu cần)",
                                i.rel
                            ),
                        ));
                        continue;
                    }
                }
                let new = replace_block(&cur, &i.content, b, e);
                if new == cur {
                    "unchanged"
                } else {
                    if !dry {
                        let _ = write(&p, &new);
                    }
                    if exists {
                        "updated"
                    } else {
                        "created"
                    }
                }
            }
            K::File => {
                let st = if !exists {
                    "created"
                } else if fs::read_to_string(&p).ok().as_deref() == Some(i.content.as_str()) {
                    "unchanged"
                } else if force {
                    "updated"
                } else {
                    "conflict"
                };
                if !dry {
                    match st {
                        "created" | "updated" => {
                            let _ = write(&p, &i.content);
                        }
                        "conflict" => {
                            let _ = write(
                                &p.with_file_name(format!(
                                    "{}.proposed",
                                    p.file_name().unwrap().to_string_lossy()
                                )),
                                &i.content,
                            );
                        }
                        _ => {}
                    }
                }
                st
            }
        };
        rep.push((status.to_string(), i.rel.clone()));
    }
    rep
}

pub fn cmd_init(root: &Path, ai: &str, force: bool, dry: bool, verbose: bool) -> i32 {
    if !root.is_dir() {
        eprintln!("Không phải thư mục: {}", root.display());
        return 2;
    }
    let sel: Vec<String> = match ai {
        "auto" => detect_targets(root),
        "all" => vec!["claude".into(), "codex".into(), "antigravity".into()],
        s => s
            .split(',')
            .map(|x| x.trim().to_string())
            .filter(|x| !x.is_empty())
            .collect(),
    };
    if let Some(b) = sel
        .iter()
        .find(|t| !["claude", "codex", "antigravity", "generic"].contains(&t.as_str()))
    {
        eprintln!(
            "Target không hợp lệ: {} (hợp lệ: claude, codex, antigravity, generic, auto, all)",
            b
        );
        return 2;
    }
    let rep = apply(root, &build_plan(root, &sel), force, dry);
    let mut counts: Vec<(String, usize)> = vec![];
    for (st, rel) in &rep {
        match counts.iter_mut().find(|(s, _)| s == st) {
            Some(c) => c.1 += 1,
            None => counts.push((st.clone(), 1)),
        }
        if verbose || st == "conflict" || st == "manual" {
            println!("{:<10} {}", st, rel);
        }
    }
    counts.sort();
    println!(
        "{} targets: {} | {}",
        if dry { "[dry-run]" } else { "Đã cài" },
        sel.join(", "),
        counts
            .iter()
            .map(|(s, n)| format!("{}={}", s, n))
            .collect::<Vec<_>>()
            .join(", ")
    );
    if counts.iter().any(|(s, _)| s == "conflict") {
        println!("Có file đã bị bạn sửa: bản mới được ghi cạnh nhau với đuôi .proposed. Dùng --force để ghi đè.");
    }
    if sel.iter().any(|t| t == "codex") {
        println!(
            "Codex chỉ nạp .codex/ cho dự án đã được tin cậy (trust). Hãy xem lại rồi trust repo."
        );
    }
    println!(
        "Bước tiếp: sửa .team/project.json (lệnh build/test/lint...), rồi chạy `kakuin doctor`."
    );
    0
}

fn frontmatter_ok(text: &str, name: &str) -> bool {
    let norm = text.replace("\r\n", "\n");
    norm.starts_with("---\n")
        && norm
            .find("\n---")
            .map(|e| {
                let fm = &norm[4..e];
                fm.lines().any(|l| l.trim() == format!("name: {}", name))
                    && fm
                        .lines()
                        .any(|l| l.starts_with("description:") && l.len() > 14)
            })
            .unwrap_or(false)
}

pub fn cmd_doctor(root: &Path) -> i32 {
    let mut res: Vec<(&str, String)> = vec![];
    let team = root.join(".team");
    if !team.is_dir() {
        res.push(("FAIL", "Chưa có .team/ (chạy `kakuin init`).".into()));
    } else {
        for d in ["config", "roles", "templates", "schemas"] {
            res.push((
                if team.join(d).is_dir() { "OK" } else { "FAIL" },
                format!(".team/{}", d),
            ));
        }
        if let Ok(rd) = fs::read_dir(team.join("config")) {
            for f in rd
                .flatten()
                .filter(|f| f.path().extension().map(|e| e == "json").unwrap_or(false))
            {
                if read_json(&f.path()).is_none() {
                    res.push((
                        "FAIL",
                        format!("JSON hỏng: {}", f.file_name().to_string_lossy()),
                    ));
                }
            }
        }
        match read_json(&team.join("project.json")) {
            Some(p) => {
                let gates = cfg(root, "config/gates.json");
                for tier in ["low", "standard", "high"] {
                    let miss: Vec<String> = gates["tiers"][tier]["checks"]
                        .as_array()
                        .cloned()
                        .unwrap_or_default()
                        .iter()
                        .filter_map(|c| c.as_str())
                        .filter(|c| p["commands"][c].is_null())
                        .map(String::from)
                        .collect();
                    res.push((
                        if miss.is_empty() { "OK" } else { "WARN" },
                        format!(
                            "tier {}: {}",
                            tier,
                            if miss.is_empty() {
                                "đủ lệnh kiểm tra".to_string()
                            } else {
                                format!("thiếu lệnh {}", miss.join(", "))
                            }
                        ),
                    ));
                }
            }
            None => res.push(("WARN", ".team/project.json chưa có hoặc hỏng".into())),
        }
    }
    let mut found = false;
    for (base, label) in [
        (".claude/skills", "claude"),
        (".agents/skills", "agents (Codex/Antigravity/generic)"),
    ] {
        if !root.join(base).is_dir() {
            continue;
        }
        found = true;
        for s in SKILLS {
            let ok = fs::read_to_string(root.join(base).join(s).join("SKILL.md"))
                .map(|t| frontmatter_ok(&t, s))
                .unwrap_or(false);
            res.push((
                if ok { "OK" } else { "FAIL" },
                format!("{}: skill {}", label, s),
            ));
        }
    }
    if root.join(".claude/skills").is_dir() {
        let roles = cfg(root, "config/roles.json");
        let miss: Vec<String> = roles["roles"]
            .as_object()
            .map(|o| {
                o.keys()
                    .filter(|r| !root.join(format!(".claude/agents/team-{}.md", r)).exists())
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        res.push((
            if miss.is_empty() { "OK" } else { "FAIL" },
            format!(
                "claude: subagents {}",
                if miss.is_empty() {
                    "đủ".to_string()
                } else {
                    format!("thiếu {}", miss.join(", "))
                }
            ),
        ));
    }
    if let Ok(rd) = fs::read_dir(root.join(".codex/agents")) {
        found = true;
        for f in rd
            .flatten()
            .filter(|f| f.file_name().to_string_lossy().starts_with("team_"))
        {
            let t = fs::read_to_string(f.path()).unwrap_or_default();
            let ok = ["name =", "description =", "developer_instructions ="]
                .iter()
                .all(|k| t.contains(k));
            res.push((
                if ok { "OK" } else { "FAIL" },
                format!("codex: {}", f.file_name().to_string_lossy()),
            ));
        }
    }
    if !found {
        res.push((
            "WARN",
            "Chưa thấy skill/agent của IDE nào (chạy `kakuin init --ai claude|codex|antigravity`)."
                .into(),
        ));
    }
    let ag = fs::read_to_string(root.join("AGENTS.md")).unwrap_or_default();
    res.push((
        if ag.contains(MD_B) { "OK" } else { "WARN" },
        "AGENTS.md có khối kakuin".into(),
    ));
    for (l, m) in &res {
        println!("{:<5} {}", l, m);
    }
    let (f, w) = (
        res.iter().filter(|(l, _)| *l == "FAIL").count(),
        res.iter().filter(|(l, _)| *l == "WARN").count(),
    );
    println!("Kết quả: {} lỗi, {} cảnh báo", f, w);
    if f > 0 {
        1
    } else {
        0
    }
}
