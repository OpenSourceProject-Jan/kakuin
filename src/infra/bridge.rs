//! Cầu nối IDE & hàng đợi Inbox 2 chiều (chỉ dùng std, MSRV 1.75).
//! L2 infra: phụ thuộc core & infra::db (một chiều: db không bao giờ import ngược lại).
use crate::{
    core::{security, util::*},
    infra::db,
};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
};

const IDE_TTL_SECS: f64 = 90.0;
const MAX_INBOX_ITEMS: usize = 200;

static INBOX_LOCK: Mutex<()> = Mutex::new(());
static MSG_SEQ: AtomicU64 = AtomicU64::new(1);
static SESSION_SEQ: AtomicU64 = AtomicU64::new(1);

/// Ghi `.team/.bridge_token` (0600 trên Unix) và `.team/.bridge.json` để extension tự dò.
pub fn write_discovery(w: &Path, host: &str, port: u16, token: &str) -> std::io::Result<()> {
    let t = team(w);
    fs::create_dir_all(&t)?;
    let token_path = t.join(".bridge_token");
    fs::write(&token_path, token)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&token_path, fs::Permissions::from_mode(0o600));
    }
    let meta = json!({
        "version": 1,
        "protocol": "kakuin-bridge/1",
        "pid": std::process::id(),
        "host": host,
        "port": port,
        "url": format!("http://{}:{}", host, port),
        "token_file": ".team/.bridge_token",
        "started_at": stamp(),
    });
    fs::write(t.join(".bridge.json"), pretty(&meta))
}

#[derive(Clone)]
struct IdeSession {
    id: String,
    client: String,
    name: String,
    version: String,
    workspace: String,
    capabilities: Vec<String>,
    active_file: Option<String>,
    diagnostics: Value,
    connected_at: f64,
    last_seen: f64,
}

impl IdeSession {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "client": self.client,
            "name": self.name,
            "version": self.version,
            "workspace": self.workspace,
            "capabilities": self.capabilities,
            "active_file": self.active_file,
            "diagnostics": self.diagnostics,
            "connected_at": (self.connected_at * 1000.0).round() / 1000.0,
            "last_seen": (self.last_seen * 1000.0).round() / 1000.0,
        })
    }
}

pub struct IdeRegistry {
    sessions: Mutex<Vec<IdeSession>>,
}

impl IdeRegistry {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(Vec::new()),
        }
    }

    fn prune_locked(list: &mut Vec<IdeSession>, ts: f64) {
        list.retain(|s| (ts - s.last_seen) <= IDE_TTL_SECS);
    }

    pub fn register(
        &self,
        client: &str,
        name: &str,
        version: &str,
        workspace: &str,
        capabilities: Vec<String>,
    ) -> Value {
        let mut list = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let ts = now();
        Self::prune_locked(&mut list, ts);
        let client_id = security::safe_ident(client, 32, "ide");
        let name_s: String = name.trim().chars().take(64).collect();
        let version_s: String = version.trim().chars().take(32).collect();
        let ws_s: String = workspace.trim().chars().take(240).collect();

        if let Some(existing) = list
            .iter_mut()
            .find(|s| s.client == client_id && s.workspace == ws_s)
        {
            if !name_s.is_empty() {
                existing.name = name_s;
            }
            if !version_s.is_empty() {
                existing.version = version_s;
            }
            existing.capabilities = capabilities;
            existing.last_seen = ts;
            return existing.to_json();
        }

        let seq = SESSION_SEQ.fetch_add(1, Ordering::Relaxed);
        let sess = IdeSession {
            id: format!("ide-{}-{}", stamp(), seq),
            client: client_id.clone(),
            name: if name_s.is_empty() { client_id } else { name_s },
            version: version_s,
            workspace: ws_s,
            capabilities,
            active_file: None,
            diagnostics: json!({"errors": 0, "warnings": 0}),
            connected_at: ts,
            last_seen: ts,
        };
        let out = sess.to_json();
        list.push(sess);
        out
    }

    pub fn heartbeat(
        &self,
        session_id: &str,
        active_file: Option<String>,
        diagnostics: Option<Value>,
    ) -> bool {
        let mut list = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let ts = now();
        Self::prune_locked(&mut list, ts);
        if let Some(s) = list.iter_mut().find(|s| s.id == session_id) {
            s.last_seen = ts;
            if let Some(af) = active_file {
                s.active_file = if af.trim().is_empty() {
                    None
                } else {
                    Some(af.chars().take(200).collect())
                };
            }
            if let Some(diag) = diagnostics {
                if diag.is_object() {
                    s.diagnostics = diag;
                }
            }
            true
        } else {
            false
        }
    }

    pub fn list(&self) -> Vec<Value> {
        let mut list = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        Self::prune_locked(&mut list, now());
        list.iter().map(IdeSession::to_json).collect()
    }
}

pub struct BridgeState {
    pub token: String,
    pub ide: IdeRegistry,
    pub gate_busy: Arc<AtomicBool>,
}

impl BridgeState {
    pub fn new() -> Self {
        Self {
            token: security::generate_token(),
            ide: IdeRegistry::new(),
            gate_busy: Arc::new(AtomicBool::new(false)),
        }
    }
}

fn queue_path(w: &Path) -> std::path::PathBuf {
    team(w).join(".inbox_queue.json")
}

fn load_queue_unlocked(w: &Path) -> Vec<Value> {
    read_json(&queue_path(w))
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn save_queue_unlocked(w: &Path, items: &[Value]) {
    let trimmed = if items.len() > MAX_INBOX_ITEMS {
        &items[items.len() - MAX_INBOX_ITEMS..]
    } else {
        items
    };
    let _ = write(&queue_path(w), &pretty(&Value::Array(trimmed.to_vec())));
}

/// Đẩy chỉ thị/ghi chú vào cả `INBOX.md` lẫn hàng đợi `.team/.inbox_queue.json`.
pub fn push_inbox(
    w: &Path,
    role: &str,
    kind: &str,
    text: &str,
    run_opt: Option<String>,
    source: &str,
) -> Value {
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let role_clean = security::safe_ident(role, 40, "main");
    let kind_clean = match kind {
        "reply" => "reply",
        "note" => "note",
        "workflow" => "workflow",
        _ => "directive",
    };
    let text_clean: String = text.trim().chars().take(1000).collect();
    let run_clean =
        run_opt.filter(|r| security::safe_run_id(r) && team(w).join("runs").join(r).is_dir());

    let (inbox_path, inbox_rel) = match &run_clean {
        Some(r) => (
            team(w).join("runs").join(r).join("INBOX.md"),
            format!(".team/runs/{}/INBOX.md", r),
        ),
        None => (team(w).join("INBOX.md"), ".team/INBOX.md".into()),
    };
    if let Some(parent) = inbox_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let ts_str = stamp();
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&inbox_path)
    {
        let _ = writeln!(
            f,
            "- [{}] ({} -> @{}) {}",
            ts_str, kind_clean, role_clean, text_clean
        );
    }

    let seq = MSG_SEQ.fetch_add(1, Ordering::Relaxed);
    let id = format!("msg-{}-{}", ts_str, seq);
    let item = json!({
        "id": id,
        "ts": (now() * 1000.0).round() / 1000.0,
        "created_at": ts_str,
        "role": role_clean,
        "kind": kind_clean,
        "text": text_clean,
        "run": run_clean,
        "inbox": inbox_rel,
        "source": source,
        "status": "pending",
        "acked_by": Value::Null,
        "acked_at": Value::Null,
        "reply": Value::Null,
    });

    let mut q = load_queue_unlocked(w);
    q.push(item.clone());
    save_queue_unlocked(w, &q);
    db::insert_inbox(w, &item);

    emit(
        w,
        "user_message",
        json!({
            "id": item["id"],
            "role": item["role"],
            "text": item["text"],
            "kind": item["kind"],
            "run": item["run"],
            "inbox": item["inbox"],
            "source": source,
        }),
    );
    item
}

pub fn read_inbox(w: &Path, status_filter: Option<&str>, role_filter: Option<&str>) -> Value {
    if let Some(v) = db::read_inbox(w, status_filter, role_filter) {
        if v["messages"]
            .as_array()
            .map(|a| !a.is_empty())
            .unwrap_or(false)
        {
            return v;
        }
    }
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let q = load_queue_unlocked(w);
    let pending_count = q
        .iter()
        .filter(|m| m["status"].as_str() == Some("pending"))
        .count();
    let messages: Vec<Value> = q
        .into_iter()
        .filter(|m| match status_filter {
            Some("all") | None => true,
            Some(st) => m["status"].as_str() == Some(st),
        })
        .filter(|m| match role_filter {
            Some(r) if !r.is_empty() && r != "all" => m["role"].as_str() == Some(r),
            _ => true,
        })
        .collect();
    json!({
        "messages": messages,
        "pending_count": pending_count,
    })
}

pub fn pending_inbox_count(w: &Path) -> usize {
    let from_db = db::pending_inbox_count(w);
    if from_db > 0 {
        return from_db;
    }
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load_queue_unlocked(w)
        .iter()
        .filter(|m| m["status"].as_str() == Some("pending"))
        .count()
}

/// Xác nhận đã nhận / phản hồi một message trong hàng đợi (idempotent).
pub fn ack_inbox(w: &Path, id: &str, client: &str, reply: Option<&str>) -> Result<Value, String> {
    let db_res = db::ack_inbox(w, id, client, reply);
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut q = load_queue_unlocked(w);
    let out = if let Some(item) = q.iter_mut().find(|m| m["id"].as_str() == Some(id)) {
        if item["status"].as_str() == Some("acked") {
            let mut copy = item.clone();
            if let Some(obj) = copy.as_object_mut() {
                obj.insert("already_acked".into(), json!(true));
            }
            return Ok(copy);
        }
        let acked_by = security::safe_ident(client, 40, "ide");
        let acked_at = stamp();
        let reply_clean = reply
            .map(|s| s.trim().chars().take(500).collect::<String>())
            .filter(|s| !s.is_empty());
        if let Some(obj) = item.as_object_mut() {
            obj.insert("status".into(), json!("acked"));
            obj.insert("acked_by".into(), json!(acked_by));
            obj.insert("acked_at".into(), json!(acked_at));
            if let Some(ref r) = reply_clean {
                obj.insert("reply".into(), json!(r));
            }
        }
        let copy = item.clone();
        save_queue_unlocked(w, &q);
        copy
    } else {
        let val = db_res?;
        if val["already_acked"].as_bool() == Some(true) {
            return Ok(val);
        }
        val
    };
    emit(
        w,
        "inbox_ack",
        json!({
            "id": out["id"],
            "role": out["role"],
            "acked_by": out["acked_by"],
            "reply": out["reply"],
        }),
    );
    Ok(out)
}

#[cfg(test)]
#[path = "../../tests/unit/bridge.rs"]
mod tests;
