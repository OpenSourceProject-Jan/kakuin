//! Tiện ích dùng chung: dữ liệu nhúng, JSON, log sự kiện (.team/events.ndjson), thời gian.
use serde_json::{json, Map, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

include!(concat!(env!("OUT_DIR"), "/embedded.rs"));

pub fn data(name: &str) -> Option<&'static [u8]> {
    DATA.iter().find(|(n, _)| *n == name).map(|(_, b)| *b)
}
pub fn data_str(name: &str) -> String {
    data(name)
        .map(|b| String::from_utf8_lossy(b).into_owned())
        .unwrap_or_default()
}
pub fn now() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}
/// UTC "YYYYMMDD-HHMMSS" (thuật toán civil-from-days, không cần thư viện).
pub fn stamp() -> String {
    let s = now() as i64;
    let (d, t) = (s.div_euclid(86400), s.rem_euclid(86400));
    let z = d + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let dd = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}",
        y,
        m,
        dd,
        t / 3600,
        (t % 3600) / 60,
        t % 60
    )
}
pub fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(p).ok()?).ok()
}
pub fn write(p: &Path, s: &str) -> std::io::Result<()> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d)?;
    }
    fs::write(p, s)
}
pub fn pretty(v: &Value) -> String {
    serde_json::to_string_pretty(v).unwrap() + "\n"
}
pub fn team(w: &Path) -> PathBuf {
    w.join(".team")
}
/// Cấu hình: ưu tiên bản người dùng chỉnh trong .team/, nếu không dùng bản nhúng.
pub fn cfg(w: &Path, name: &str) -> Value {
    read_json(&team(w).join(name))
        .or_else(|| serde_json::from_str(&data_str(name)).ok())
        .unwrap_or(Value::Null)
}

pub fn emit(w: &Path, ty: &str, fields: Value) {
    let mut m = match fields {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    m.insert("ts".into(), json!((now() * 1000.0).round() / 1000.0));
    m.insert("type".into(), json!(ty));
    let _ = fs::create_dir_all(team(w));
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(team(w).join("events.ndjson"))
    {
        let _ = writeln!(f, "{}", Value::Object(m));
    }
}
/// Đọc các dòng hoàn chỉnh từ byte offset `since`; trả (sự kiện, offset kế tiếp).
pub fn events_read(w: &Path, since: u64) -> (Vec<Value>, u64) {
    let b = fs::read(team(w).join("events.ndjson")).unwrap_or_default();
    let s = (since as usize).min(b.len());
    let tail = &b[s..];
    let end = tail
        .iter()
        .rposition(|c| *c == b'\n')
        .map(|i| i + 1)
        .unwrap_or(0);
    let ev = tail[..end]
        .split(|c| *c == b'\n')
        .filter_map(|l| serde_json::from_slice(l).ok())
        .collect();
    (ev, (s + end) as u64)
}
/// Các mã AC-n xuất hiện trong spec, theo thứ tự số.
pub fn spec_acs(t: &str) -> Vec<String> {
    let b = t.as_bytes();
    let (mut v, mut i): (Vec<u32>, usize) = (vec![], 0);
    while i + 3 < b.len() {
        if &b[i..i + 3] == b"AC-" {
            let mut j = i + 3;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            if j > i + 3 {
                if let Ok(n) = t[i + 3..j].parse::<u32>() {
                    if !v.contains(&n) {
                        v.push(n);
                    }
                }
            }
            i = j.max(i + 1);
        } else {
            i += 1;
        }
    }
    v.sort();
    v.into_iter().map(|n| format!("AC-{}", n)).collect()
}

#[cfg(test)]
#[path = "../../tests/unit/util.rs"]
mod tests;
