//! Lõi xác định: kế hoạch theo tier, gate (exit code), truy vết AC -> bằng chứng, JEV (heuristic).
use crate::core::{security, util::*};
use serde_json::{json, Value};
use std::{
    fs,
    path::Path,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

pub fn default_plan(w: &Path, tier: &str) -> Value {
    cfg(w, "config/tiers.json")["tiers"][tier].clone()
}

pub fn waves(plan: &Value) -> Vec<Vec<String>> {
    let s = |v: &Value| v.as_str().unwrap_or("").to_string();
    let mut rem: Vec<&Value> = plan
        .as_array()
        .map(|a| a.iter().collect())
        .unwrap_or_default();
    let (mut done, mut out): (Vec<String>, Vec<Vec<String>>) = (vec![], vec![]);
    while !rem.is_empty() {
        let ids: Vec<String> = rem
            .iter()
            .filter(|t| {
                t["depends_on"]
                    .as_array()
                    .map(|d| d.iter().all(|x| done.contains(&s(x))))
                    .unwrap_or(true)
            })
            .map(|t| s(&t["id"]))
            .collect();
        if ids.is_empty() {
            break;
        }
        done.extend(ids.clone());
        rem.retain(|t| !ids.contains(&s(&t["id"])));
        out.push(ids);
    }
    out
}

pub fn cmd_plan(w: &Path, tier: &str, as_json: bool) -> i32 {
    let plan = default_plan(w, tier);
    if plan.is_null() {
        eprintln!("Tier không hợp lệ: {} (low|standard|high)", tier);
        return 2;
    }
    let roles = cfg(w, "config/roles.json");
    let gates = cfg(w, "config/gates.json");
    let cmds = read_json(&team(w).join("project.json")).unwrap_or(json!({}));
    let checks: Vec<String> = gates["tiers"][tier]["checks"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|c| c.as_str().unwrap_or("").to_string())
        .collect();
    let unconf: Vec<&String> = checks
        .iter()
        .filter(|c| cmds["commands"][c.as_str()].is_null())
        .collect();
    let mut veto: Vec<String> = plan
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["role"].as_str().unwrap_or("").to_string())
        .filter(|r| {
            roles["roles"][r.as_str()]["veto"]
                .as_bool()
                .unwrap_or(false)
        })
        .collect();
    veto.sort();
    veto.dedup();
    let wv = waves(&plan);
    if as_json {
        println!(
            "{}",
            pretty(
                &json!({"tier": tier, "plan": plan, "waves": wv, "veto_roles": veto, "checks": checks, "checks_unconfigured": unconf})
            )
        );
        return 0;
    }
    println!("Tier: {}", tier);
    for (i, w_) in wv.iter().enumerate() {
        let items: Vec<String> = w_
            .iter()
            .map(|id| {
                let t = plan
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|t| t["id"] == *id)
                    .unwrap();
                let deps: Vec<&str> = t["depends_on"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(|d| d.as_str())
                    .collect();
                format!(
                    "{} {} ({}) <- {}",
                    id,
                    t["role"].as_str().unwrap_or(""),
                    t["mode"].as_str().unwrap_or(""),
                    if deps.is_empty() {
                        "-".into()
                    } else {
                        deps.join(",")
                    }
                )
            })
            .collect();
        println!(
            "Đợt {}{}: {}",
            i + 1,
            if items.len() > 1 { " (song song)" } else { "" },
            items.join("  ||  ")
        );
    }
    println!(
        "Role có quyền veto: {}",
        if veto.is_empty() {
            "(không)".into()
        } else {
            veto.join(", ")
        }
    );
    println!("Gate xác định: {}", checks.join(", "));
    if !unconf.is_empty() {
        println!(
            "CHƯA cấu hình trong .team/project.json: {}",
            unconf
                .iter()
                .map(|s| s.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        );
    }
    0
}

fn exec(w: &Path, name: &str, cmd: &str) -> Value {
    let log_name = security::safe_ident(name, 32, "check");
    let log = team(w).join(format!(".gate-{}.log", log_name));
    let _ = fs::create_dir_all(team(w));
    let f = match fs::File::create(&log) {
        Ok(f) => f,
        Err(e) => return json!({"status": "fail", "detail": e.to_string()}),
    };
    let f2 = f.try_clone().unwrap();
    let (sh, arg) = if cfg!(windows) {
        ("cmd", "/C")
    } else {
        ("sh", "-c")
    };
    let mut c = match Command::new(sh)
        .arg(arg)
        .arg(cmd)
        .current_dir(w)
        .stdout(Stdio::from(f))
        .stderr(Stdio::from(f2))
        .spawn()
    {
        Ok(c) => c,
        Err(e) => return json!({"status": "fail", "detail": e.to_string()}),
    };
    let start = Instant::now();
    loop {
        match c.try_wait() {
            Ok(Some(st)) => {
                let out = fs::read_to_string(&log).unwrap_or_default();
                let _ = fs::remove_file(&log);
                let tail: String = out
                    .chars()
                    .rev()
                    .take(400)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect();
                return json!({"status": if st.success() { "pass" } else { "fail" }, "rc": st.code(), "tail": tail});
            }
            Ok(None) => {
                if start.elapsed() > Duration::from_secs(900) {
                    let _ = c.kill();
                    return json!({"status": "fail", "detail": "timeout"});
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => return json!({"status": "fail", "detail": e.to_string()}),
        }
    }
}

pub fn run_checks(w: &Path, tier: &str) -> Vec<(String, Value)> {
    let gates = cfg(w, "config/gates.json");
    let proj = read_json(&team(w).join("project.json")).unwrap_or(json!({}));
    gates["tiers"][tier]["checks"].as_array().cloned().unwrap_or_default().iter().map(|n| {
        let n = n.as_str().unwrap_or("").to_string();
        let r = match proj["commands"][n.as_str()].as_str() {
            Some(cmd) => exec(w, &n, cmd),
            None => json!({"status": "unverified", "detail": "chưa cấu hình trong .team/project.json"}),
        };
        (n, r)
    }).collect()
}

pub fn eval_gate(w: &Path, tier: &str, allow_unverified: bool) -> Result<(i32, Value), String> {
    if cfg(w, "config/gates.json")["tiers"][tier].is_null() {
        return Err(format!("Tier không hợp lệ: {} (low|standard|high)", tier));
    }
    let mut res = run_checks(w, tier);
    let scope_rules = crate::domain::scope::workspace_scope_rules(w, None);
    if !scope_rules.allowed_paths.is_empty() || !scope_rules.forbidden_paths.is_empty() {
        let changed = crate::domain::scope::git_changed_files(w);
        let scope_eval = crate::domain::scope::evaluate_scope(
            &changed,
            &scope_rules.allowed_paths,
            &scope_rules.forbidden_paths,
        );
        let ok = scope_eval["ok"].as_bool() == Some(true);
        let vcount = scope_eval["violations"]
            .as_array()
            .map(|a| a.len())
            .unwrap_or(0);
        let detail = if ok {
            format!("{} file(s) within spec scope", changed.len())
        } else {
            format!("{} scope violation(s) detected", vcount)
        };
        res.push((
            "scope".into(),
            json!({
                "status": if ok { "pass" } else { "fail" },
                "detail": detail,
                "violations": scope_eval["violations"],
            }),
        ));
    }
    let obj: serde_json::Map<String, Value> = res.iter().cloned().collect();
    let now_s = stamp();
    let _ = write(
        &team(w).join("last-gate.json"),
        &pretty(&json!({"tier": tier, "time": now_s, "results": Value::Object(obj.clone())})),
    );
    emit(
        w,
        "gate",
        json!({"tier": tier, "results": Value::Object(res.iter().map(|(n, c)| (n.clone(), c["status"].clone())).collect())}),
    );
    let bad: Vec<String> = res
        .iter()
        .filter(|(_, c)| c["status"] == "fail")
        .map(|(n, _)| n.clone())
        .collect();
    let unv: Vec<String> = res
        .iter()
        .filter(|(_, c)| c["status"] == "unverified")
        .map(|(n, _)| n.clone())
        .collect();
    let code = if !bad.is_empty() || (!unv.is_empty() && !allow_unverified) {
        1
    } else {
        0
    };
    Ok((
        code,
        json!({
            "ok": code == 0,
            "code": code,
            "tier": tier,
            "time": now_s,
            "results": Value::Object(obj),
            "failed": bad,
            "unverified": unv,
        }),
    ))
}

pub fn cmd_gate(w: &Path, tier: &str, allow_unverified: bool, as_json: bool) -> i32 {
    let (code, val) = match eval_gate(w, tier, allow_unverified) {
        Ok(v) => v,
        Err(msg) => {
            eprintln!("{}", msg);
            return 2;
        }
    };
    let obj = val["results"].as_object().cloned().unwrap_or_default();
    if as_json {
        println!("{}", pretty(&Value::Object(obj)));
    } else {
        for (n, c) in &obj {
            let extra = c["detail"]
                .as_str()
                .map(String::from)
                .unwrap_or_else(|| format!("rc={}", c["rc"]));
            println!(
                "{:<9} {:<11} {}",
                n,
                c["status"].as_str().unwrap_or("").to_uppercase(),
                extra
            );
            if c["status"] == "fail" {
                if let Some(t) = c["tail"].as_str() {
                    println!("    ... {}", t.trim().replace('\n', "\n    "));
                }
            }
        }
    }
    let bad: Vec<&str> = val["failed"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
        .unwrap_or_default();
    let unv: Vec<&str> = val["unverified"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
        .unwrap_or_default();
    if !bad.is_empty() {
        println!("GATE: KHÔNG ĐẠT ({})", bad.join(", "));
        return code;
    }
    if !unv.is_empty() && !allow_unverified {
        println!(
            "GATE: CHƯA KIỂM CHỨNG (thiếu lệnh: {}). Cấu hình .team/project.json.",
            unv.join(", ")
        );
        return code;
    }
    println!("GATE: ĐẠT");
    code
}

fn validate_verdict(v: &Value) -> Vec<String> {
    let mut errs = vec![];
    if !v.is_object() {
        return vec!["verdict không phải object JSON".into()];
    }
    for k in ["role", "task_id", "status", "summary"] {
        if v.get(k).is_none() {
            errs.push(format!("thiếu trường {}", k));
        }
    }
    if !["pass", "fail", "veto", "needs_info"].contains(&v["status"].as_str().unwrap_or("")) {
        errs.push(format!("status không hợp lệ: {}", v["status"]));
    }
    for e in v["evidence"].as_array().cloned().unwrap_or_default() {
        let ac = e["ac"].as_str().unwrap_or("");
        let ok = ac.starts_with("AC-")
            && ac.len() > 3
            && ac[3..].bytes().all(|b| b.is_ascii_digit())
            && e["type"].is_string()
            && e["ref"].is_string();
        if !ok {
            errs.push(format!("evidence sai định dạng: {}", e));
        }
    }
    errs
}

pub fn eval_trace(w: &Path, spec: &Path, dir: &Path) -> (i32, Value) {
    let acs = spec_acs(&fs::read_to_string(spec).unwrap_or_default());
    if acs.is_empty() {
        return (
            1,
            json!({
                "ok": false,
                "code": 1,
                "acs": [],
                "covered": {},
                "missing": [],
                "invalid": [],
                "failing": [],
                "vetoed": [],
                "message": "SPEC không có AC nào (AC-n).",
            }),
        );
    }
    let gates = cfg(w, "config/gates.json");
    let ev_types: Vec<String> = gates["trace"]["evidence_types"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|x| x.as_str().map(String::from))
        .collect();
    let roles = cfg(w, "config/roles.json");
    let mut files: Vec<_> = fs::read_dir(dir)
        .map(|r| r.flatten().map(|e| e.path()).collect())
        .unwrap_or_default();
    files.sort();
    let mut covered: Vec<(String, String)> = vec![];
    let mut invalid: Vec<Value> = vec![];
    let (mut failing, mut vetoed): (Vec<String>, Vec<String>) = (vec![], vec![]);
    for f in files
        .iter()
        .filter(|p| p.extension().map(|e| e == "json").unwrap_or(false))
    {
        let id = f.file_stem().unwrap().to_string_lossy().to_string();
        let errs = match read_json(f) {
            Some(v) => {
                let e = validate_verdict(&v);
                if e.is_empty() {
                    None
                } else {
                    Some(e)
                }
            }
            None => Some(vec!["JSON hỏng".to_string()]),
        };
        if let Some(e) = errs {
            invalid.push(json!({"task": id, "errors": e}));
            continue;
        }
        let v = read_json(f).unwrap();
        match v["status"].as_str().unwrap() {
            "veto"
                if roles["roles"][v["role"].as_str().unwrap_or("")]["veto"]
                    .as_bool()
                    .unwrap_or(false) =>
            {
                vetoed.push(id)
            }
            "veto" | "fail" | "needs_info" => failing.push(id),
            _ => {
                for e in v["evidence"].as_array().cloned().unwrap_or_default() {
                    if ev_types
                        .iter()
                        .any(|t| Some(t.as_str()) == e["type"].as_str())
                    {
                        covered.push((
                            e["ac"].as_str().unwrap().to_string(),
                            format!(
                                "{}:{}",
                                v["role"].as_str().unwrap_or(""),
                                e["ref"].as_str().unwrap_or("")
                            ),
                        ));
                    }
                }
            }
        }
    }
    let missing: Vec<String> = acs
        .iter()
        .filter(|a| !covered.iter().any(|(c, _)| c == *a))
        .cloned()
        .collect();
    let mut cov_map = serde_json::Map::new();
    for a in &acs {
        let refs: Vec<Value> = covered
            .iter()
            .filter(|(c, _)| c == a)
            .map(|(_, r)| Value::from(r.as_str()))
            .collect();
        if !refs.is_empty() {
            cov_map.insert(a.clone(), Value::Array(refs));
        }
    }
    let code = if !vetoed.is_empty() {
        2
    } else if !missing.is_empty() || !invalid.is_empty() || !failing.is_empty() {
        1
    } else {
        0
    };
    (
        code,
        json!({
            "ok": code == 0,
            "code": code,
            "acs": acs,
            "covered": Value::Object(cov_map),
            "missing": missing,
            "invalid": invalid,
            "failing": failing,
            "vetoed": vetoed,
        }),
    )
}

pub fn cmd_trace(w: &Path, spec: &str, dir: &str, as_json: bool) -> i32 {
    let (code, val) = eval_trace(w, Path::new(spec), Path::new(dir));
    let acs: Vec<String> = val["acs"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    if acs.is_empty() {
        println!("SPEC không có AC nào (AC-n).");
        return 1;
    }
    if as_json {
        println!(
            "{}",
            pretty(&json!({
                "missing": val["missing"],
                "invalid": val["invalid"],
                "failing": val["failing"],
                "vetoed": val["vetoed"],
            }))
        );
    } else {
        for a in &acs {
            let refs: Vec<&str> = val["covered"][a.as_str()]
                .as_array()
                .map(|arr| arr.iter().filter_map(|x| x.as_str()).collect())
                .unwrap_or_default();
            println!(
                "{:<6} {}",
                a,
                if refs.is_empty() {
                    "CHƯA CÓ BẰNG CHỨNG".into()
                } else {
                    refs.join("; ")
                }
            );
        }
        for i in val["invalid"].as_array().cloned().unwrap_or_default() {
            println!("VERDICT HỎNG {}: {}", i["task"], i["errors"]);
        }
        let failing: Vec<&str> = val["failing"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|x| x.as_str()).collect())
            .unwrap_or_default();
        if !failing.is_empty() {
            println!("Task fail/needs_info: {}", failing.join(", "));
        }
        let vetoed: Vec<&str> = val["vetoed"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|x| x.as_str()).collect())
            .unwrap_or_default();
        if !vetoed.is_empty() {
            println!("Task bị VETO: {}", vetoed.join(", "));
        }
    }
    if code == 0 {
        println!("TRACE: ĐẠT ({}/{} AC có bằng chứng)", acs.len(), acs.len());
    }
    code
}

fn has(t: &str, words: &[&str]) -> bool {
    words.iter().any(|w| t.contains(w))
}

pub fn eval_jev(w: &Path, task: &str) -> Value {
    let t = task.to_lowercase();
    let qs = cfg(w, "config/jev_questions.json");
    let (mut dec, mut handoff, mut amb) = (serde_json::Map::new(), vec![], vec![]);
    for (group, prefix) in [("classify", ""), ("ambiguity", "ambiguity.")] {
        for q in qs[group].as_array().cloned().unwrap_or_default() {
            let id = q["id"].as_str().unwrap_or("");
            let ans: Option<&str> = match id {
                "task.type" => [
                    ("bugfix", &["bug", "lỗi", "fix"][..]),
                    ("refactor", &["refactor", "tái cấu trúc"]),
                    (
                        "infra",
                        &[
                            "terraform",
                            "k8s",
                            "kubernetes",
                            "hạ tầng",
                            "ci/cd",
                            "deploy",
                        ],
                    ),
                    (
                        "investigate",
                        &["điều tra", "tìm hiểu", "nghiên cứu", "investigate"],
                    ),
                    (
                        "feature",
                        &[
                            "thêm",
                            "xây dựng",
                            "tạo",
                            "implement",
                            "tính năng",
                            "feature",
                            "build",
                            "add",
                        ],
                    ),
                ]
                .iter()
                .find(|(_, ws)| has(&t, ws))
                .map(|(a, _)| *a),
                "risk.tier" => {
                    if has(
                        &t,
                        &[
                            "auth",
                            "password",
                            "mật khẩu",
                            "payment",
                            "thanh toán",
                            "pii",
                            "dữ liệu cá nhân",
                            "token",
                            "public api",
                            "production",
                            "hạ tầng",
                            "terraform",
                            "kubernetes",
                            "bảo mật",
                            "login",
                            "đăng nhập",
                            "secret",
                            "mã hóa",
                        ],
                    ) {
                        Some("high")
                    } else if has(
                        &t,
                        &[
                            "typo",
                            "readme",
                            "tài liệu",
                            "comment",
                            "đổi tên",
                            "chính tả",
                            "docs",
                        ],
                    ) {
                        Some("low")
                    } else {
                        None
                    }
                }
                "acceptance" => {
                    if has(&t, &["tiêu chí", "acceptance", "phải ", "must", "<=", ">="])
                        || (t.chars().any(|c| c.is_ascii_digit())
                            && has(&t, &["ms", "%", "rps", "giây"]))
                    {
                        Some("đủ")
                    } else {
                        None
                    }
                }
                _ => None,
            };
            let key = format!("{}{}", prefix, id);
            match ans {
                Some(a) => {
                    dec.insert(key, json!({"answer": a, "source": "heuristic"}));
                    if !prefix.is_empty() && a != "đủ" {
                        amb.push(json!({"dim": id}));
                    }
                }
                None => handoff
                    .push(json!({"id": key, "question": q["question"], "options": q["options"]})),
            }
        }
    }
    let tier = dec
        .get("risk.tier")
        .map(|d| d["answer"].clone())
        .unwrap_or(Value::Null);
    json!({
        "decisions": dec,
        "handoff": handoff,
        "ambiguous": amb,
        "tier": tier,
        "hướng_dẫn": "Với mỗi mục trong 'handoff', bạn chọn đúng một option. Nếu thiếu 'tier' thì tự quyết (nghi ngờ rủi ro thì chọn mức cao hơn)."
    })
}

pub fn cmd_jev(w: &Path, task: &str) -> i32 {
    println!("{}", pretty(&eval_jev(w, task)));
    0
}

pub fn eval_jev_with_answers(w: &Path, task: &str, answers: &Value) -> Value {
    let mut base = eval_jev(w, task);
    let mut dec = base["decisions"].as_object().cloned().unwrap_or_default();
    let mut amb = base["ambiguous"].as_array().cloned().unwrap_or_default();
    let mut remaining_handoff = Vec::new();

    if let Some(ho) = base["handoff"].as_array() {
        for q in ho {
            let id = q["id"].as_str().unwrap_or("");
            if let Some(ov) = answers.get(id).and_then(|v| v.as_str()) {
                let ov_t = ov.trim();
                if !ov_t.is_empty() {
                    dec.insert(id.to_string(), json!({"answer": ov_t, "source": "user"}));
                    if id.starts_with("ambiguity.") && ov_t != "đủ" {
                        amb.push(json!({"dim": id.trim_start_matches("ambiguity.")}));
                    }
                    continue;
                }
            }
            remaining_handoff.push(q.clone());
        }
    }

    // Cho phép override cả field đã phân loại heuristic
    if let Some(map) = answers.as_object() {
        for (k, v) in map {
            if let Some(s) = v.as_str().filter(|x| !x.trim().is_empty()) {
                dec.insert(k.clone(), json!({"answer": s.trim(), "source": "user"}));
            }
        }
    }

    let raw_tier: Option<String> = dec
        .get("risk.tier")
        .and_then(|d| d["answer"].as_str())
        .filter(|t| matches!(*t, "low" | "standard" | "high"))
        .map(String::from);
    let active_tier = raw_tier.as_deref().unwrap_or("standard").to_string();
    let plan = default_plan(w, &active_tier);
    let wv = waves(&plan);
    let gates = cfg(w, "config/gates.json");
    let checks: Vec<String> = gates["tiers"][active_tier.as_str()]["checks"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let roles_cfg = cfg(w, "config/roles.json");
    let mut veto_roles: Vec<String> = plan
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t["role"].as_str().map(String::from))
                .filter(|r| {
                    roles_cfg["roles"][r.as_str()]["veto"]
                        .as_bool()
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default();
    veto_roles.sort();
    veto_roles.dedup();

    base["decisions"] = Value::Object(dec);
    base["handoff"] = Value::Array(remaining_handoff);
    base["ambiguous"] = Value::Array(amb);
    base["tier"] = raw_tier.map(|t| json!(t)).unwrap_or(Value::Null);
    base["active_tier"] = json!(active_tier);
    base["plan"] = plan;
    base["waves"] = json!(wv);
    base["checks"] = json!(checks);
    base["veto_roles"] = json!(veto_roles);
    base
}

#[cfg(test)]
#[path = "../../tests/unit/engine.rs"]
mod tests;
