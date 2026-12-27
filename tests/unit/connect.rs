use super::*;
use std::{
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

static HOME_LOCK: Mutex<()> = Mutex::new(());

fn tmp_dir(tag: &str) -> PathBuf {
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let p = std::env::temp_dir().join(format!(
        "kakuin-connect-{}-{}-{}",
        tag,
        std::process::id(),
        n
    ));
    fs::create_dir_all(&p).unwrap();
    p
}

#[test]
fn connect_all_six_ides_idempotent_preserve_and_disconnect() {
    let _guard = HOME_LOCK.lock().unwrap();
    let ws = tmp_dir("ws");
    let home = tmp_dir("home");
    std::env::set_var("KAKUIN_HOME_OVERRIDE", &home);

    // Pre-populate existing MCP servers to verify merge preserves them
    write(
        &ws.join(".vscode/mcp.json"),
        &pretty(&json!({"servers": {"other": {"type": "stdio", "command": "npx"}}})),
    )
    .unwrap();
    write(
        &ws.join(".cursor/mcp.json"),
        &pretty(&json!({"mcpServers": {"keep-me": {"command": "node"}}})),
    )
    .unwrap();
    write(
        &ws.join(".codex/config.toml"),
        "model = \"o3\"\n\n[mcp_servers.other]\ncommand = \"echo\"\n",
    )
    .unwrap();

    // Dry-run must not write new files
    let dry = connect_one("claude", &ws, false, true).unwrap();
    assert_eq!(dry["action"], "created");
    assert!(!ws.join(".mcp.json").exists());

    // Connect all 6 IDEs
    for ide in ALL_IDES {
        let res = connect_one(ide, &ws, false, false).unwrap();
        assert_eq!(res["ok"], true, "{}", ide);
        assert_eq!(res["connected"], true, "{}", ide);
        assert!(
            res["action"] == "created" || res["action"] == "updated",
            "{}",
            res
        );

        // Second connect is idempotent ("unchanged")
        let again = connect_one(ide, &ws, false, false).unwrap();
        assert_eq!(
            again["action"], "unchanged",
            "idempotency failed for {}",
            ide
        );
    }

    // Verify exact schemas + preserved entries
    let vsc = read_json(&ws.join(".vscode/mcp.json")).unwrap();
    assert_eq!(vsc["servers"]["kakuin"]["type"], "stdio");
    assert_eq!(vsc["servers"]["other"]["command"], "npx");

    let cur = read_json(&ws.join(".cursor/mcp.json")).unwrap();
    assert_eq!(cur["mcpServers"]["keep-me"]["command"], "node");
    assert!(cur["mcpServers"]["kakuin"]["args"].is_array());

    let claude = read_json(&ws.join(".mcp.json")).unwrap();
    assert!(claude["mcpServers"]["kakuin"]["command"].is_string());

    let agy = read_json(&home.join(".gemini/config/mcp_config.json")).unwrap();
    assert!(agy["mcpServers"]["kakuin"]["command"].is_string());

    let ws_surf = read_json(&home.join(".codeium/windsurf/mcp_config.json")).unwrap();
    assert!(ws_surf["mcpServers"]["kakuin"]["command"].is_string());

    let codex_toml = fs::read_to_string(ws.join(".codex/config.toml")).unwrap();
    assert!(codex_toml.contains("model = \"o3\""));
    assert!(codex_toml.contains("[mcp_servers.other]"));
    assert!(codex_toml.contains(CODEX_BEGIN));
    assert!(codex_toml.contains("[mcp_servers.kakuin]"));
    assert!(codex_toml.contains(CODEX_END));

    // status_all reports 6/6 connected
    let st = status_all(&ws);
    assert_eq!(st["summary"]["connected"], 6);
    assert_eq!(st["summary"]["total"], 6);

    // Disconnect all 6 IDEs while preserving other entries
    for ide in ALL_IDES {
        let res = connect_one(ide, &ws, true, false).unwrap();
        assert_eq!(res["action"], "disconnected", "{}", ide);
        let again = connect_one(ide, &ws, true, false).unwrap();
        assert_eq!(again["action"], "unchanged", "{}", ide);
    }

    assert_eq!(
        read_json(&ws.join(".vscode/mcp.json")).unwrap()["servers"]["other"]["command"],
        "npx"
    );
    assert!(read_json(&ws.join(".vscode/mcp.json")).unwrap()["servers"]
        .get("kakuin")
        .is_none());
    let codex_after = fs::read_to_string(ws.join(".codex/config.toml")).unwrap();
    assert!(codex_after.contains("[mcp_servers.other]"));
    assert!(!codex_after.contains("[mcp_servers.kakuin]"));

    let st_after = status_all(&ws);
    assert_eq!(st_after["summary"]["connected"], 0);

    std::env::remove_var("KAKUIN_HOME_OVERRIDE");
    let _ = fs::remove_dir_all(&ws);
    let _ = fs::remove_dir_all(&home);
}

#[test]
fn invalid_ide_returns_400_and_corrupt_json_is_not_clobbered() {
    let ws = tmp_dir("bad");
    let err = connect_one("notepad", &ws, false, false).unwrap_err();
    assert_eq!(err.0, 400);

    write(&ws.join(".cursor/mcp.json"), "{invalid json").unwrap();
    let err2 = connect_one("cursor", &ws, false, false).unwrap_err();
    assert_eq!(err2.0, 500);
    assert_eq!(
        fs::read_to_string(ws.join(".cursor/mcp.json")).unwrap(),
        "{invalid json"
    );

    let _ = fs::remove_dir_all(&ws);
}
