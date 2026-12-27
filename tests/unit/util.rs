use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

static TMP_SEQ: AtomicUsize = AtomicUsize::new(0);

struct TempDir(PathBuf);
impl TempDir {
    fn new(label: &str) -> Self {
        let p = std::env::temp_dir().join(format!(
            "kakuin-unit-util-{}-{}-{}",
            label,
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::SeqCst)
        ));
        fs::create_dir_all(&p).unwrap();
        Self(p)
    }
}
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn spec_acs_extracts_sorts_and_deduplicates() {
    let md = "Intro AC-10 then AC-2, AC-1, duplicate AC-2, bad AC- and AC-abc.";
    assert_eq!(spec_acs(md), vec!["AC-1", "AC-2", "AC-10"]);
    assert!(spec_acs("").is_empty());
    assert!(spec_acs("no criteria AC- here AC-xyz").is_empty());
}

#[test]
fn stamp_matches_utc_format() {
    let s = stamp();
    assert_eq!(s.len(), 15, "{}", s);
    let b = s.as_bytes();
    assert_eq!(b[8], b'-');
    for (i, ch) in b.iter().enumerate() {
        if i != 8 {
            assert!(ch.is_ascii_digit(), "non-digit at {}: {}", i, s);
        }
    }
    let month: u32 = s[4..6].parse().unwrap();
    let day: u32 = s[6..8].parse().unwrap();
    let hour: u32 = s[9..11].parse().unwrap();
    let min: u32 = s[11..13].parse().unwrap();
    let sec: u32 = s[13..15].parse().unwrap();
    assert!((1..=12).contains(&month));
    assert!((1..=31).contains(&day));
    assert!(hour <= 23 && min <= 59 && sec <= 59);
}

#[test]
fn events_read_incremental_and_partial_lines() {
    let tmp = TempDir::new("events");
    let w = &tmp.0;
    let path = team(w).join("events.ndjson");
    fs::create_dir_all(path.parent().unwrap()).unwrap();

    let partial = r#"{"type":"partial""#;
    let initial = format!(
        "{}\n{}\n{}\n{}",
        r#"{"type":"run_start","seq":1}"#,
        "not valid json",
        r#"{"type":"task_end","seq":2}"#,
        partial
    );
    fs::write(&path, &initial).unwrap();

    let (ev1, next1) = events_read(w, 0);
    assert_eq!(ev1.len(), 2);
    assert_eq!(ev1[0]["type"], "run_start");
    assert_eq!(ev1[1]["type"], "task_end");
    assert_eq!(next1 as usize, initial.len() - partial.len());

    // Complete the trailing line and append one more event
    let mut f = fs::OpenOptions::new().append(true).open(&path).unwrap();
    writeln!(f, "}}").unwrap();
    writeln!(f, r#"{{"type":"gate","seq":3}}"#).unwrap();

    let (ev2, next2) = events_read(w, next1);
    assert_eq!(ev2.len(), 2);
    assert_eq!(ev2[0]["type"], "partial");
    assert_eq!(ev2[1]["type"], "gate");
    assert!(next2 > next1);

    // No new lines -> empty read without duplicating
    let (ev3, next3) = events_read(w, next2);
    assert!(ev3.is_empty());
    assert_eq!(next3, next2);
}
