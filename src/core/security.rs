//! Pure cryptographic token generation, constant-time comparison, and identifier validators.
//! L0 core: zero dependencies on domain, infra, app, or adapters.
use std::{
    collections::hash_map::RandomState,
    hash::{BuildHasher, Hasher},
    path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

/// Sinh token phiên 128-bit (32 ký tự hex) từ `/dev/urandom` trên Unix hoặc OS-seeded RandomState + pid + nanos.
pub fn generate_token() -> String {
    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            let mut bytes = [0u8; 16];
            if f.read_exact(&mut bytes).is_ok() {
                let mut out = String::with_capacity(32);
                for b in bytes {
                    out.push_str(&format!("{:02x}", b));
                }
                return out;
            }
        }
    }
    let mut hi = 0u64;
    let mut lo = 0u64;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u64;
    for i in 0..4u64 {
        let mut h = RandomState::new().build_hasher();
        h.write_u64(pid.wrapping_add(i.wrapping_mul(0x9e37_79b9_7f4a_7c15)));
        h.write_u128(nanos.wrapping_add(i as u128));
        let v = h.finish();
        if i % 2 == 0 {
            hi ^= v.rotate_left((i as u32) * 13);
        } else {
            lo ^= v.rotate_left((i as u32) * 17);
        }
    }
    format!("{:016x}{:016x}", hi, lo)
}

/// So sánh hằng thời gian để tránh rò rỉ token qua timing side-channel.
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff = a.len() ^ b.len();
    let max_len = a.len().max(b.len());
    for i in 0..max_len {
        let xa = if i < a.len() { a[i] } else { 0 };
        let xb = if i < b.len() { b[i] } else { 0 };
        diff |= (xa ^ xb) as usize;
    }
    diff == 0
}

pub fn safe_ident(s: &str, max_len: usize, fallback: &str) -> String {
    let t = s.trim();
    if t.is_empty()
        || t.len() > max_len
        || !t
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        fallback.to_string()
    } else {
        t.to_string()
    }
}

pub fn safe_run_id(r: &str) -> bool {
    !r.is_empty() && !r.contains("..") && !r.contains('/') && !r.contains('\\')
}

/// Kiểm tra và ghép đường dẫn tương đối an toàn nằm gọn trong `root` (chặn `..`, absolute path, prefix, null byte).
pub fn safe_rel_path(root: &Path, rel: &str) -> Option<PathBuf> {
    if rel.is_empty() || rel.contains('\0') || rel.trim() != rel {
        return None;
    }
    // Chặn đường dẫn tuyệt đối kiểu Windows/POSIX trên mọi OS
    if rel.starts_with('/') || rel.starts_with('\\') {
        return None;
    }
    if rel.len() >= 2 && rel.as_bytes()[0].is_ascii_alphabetic() && rel.as_bytes()[1] == b':' {
        return None;
    }
    let mut out = root.to_path_buf();
    let mut has_component = false;
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(seg) => {
                out.push(seg);
                has_component = true;
            }
            Component::CurDir => {}
            Component::Prefix(_) | Component::RootDir | Component::ParentDir => return None,
        }
    }
    has_component.then_some(out)
}

#[cfg(test)]
#[path = "../../tests/unit/security.rs"]
mod tests;
