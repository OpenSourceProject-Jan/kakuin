// Nhúng data/ (vai trò, skill, cấu hình) và site/out (giao diện Next.js đã build) vào binary.
use std::{
    env, fs,
    path::{Path, PathBuf},
};

fn walk(dir: &Path, base: &Path, out: &mut Vec<(String, PathBuf)>) {
    if let Ok(rd) = fs::read_dir(dir) {
        let mut v: Vec<_> = rd.flatten().collect();
        v.sort_by_key(|e| e.path());
        for e in v {
            let p = e.path();
            if p.is_dir() {
                walk(&p, base, out);
            } else {
                out.push((
                    p.strip_prefix(base)
                        .unwrap()
                        .to_string_lossy()
                        .replace('\\', "/"),
                    p,
                ));
            }
        }
    }
}

fn main() {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let mut s = String::new();
    for (name, dir) in [("DATA", "data"), ("WEB", "site/out")] {
        let base = root.join(dir);
        println!("cargo:rerun-if-changed={}", base.display());
        let mut files = vec![];
        walk(&base, &base, &mut files);
        s.push_str(&format!("pub static {}: &[(&str, &[u8])] = &[\n", name));
        for (rel, p) in files {
            s.push_str(&format!(
                "({:?}, include_bytes!({:?})),\n",
                rel,
                p.to_string_lossy()
            ));
        }
        s.push_str("];\n");
    }
    fs::write(
        PathBuf::from(env::var("OUT_DIR").unwrap()).join("embedded.rs"),
        s,
    )
    .unwrap();
}
