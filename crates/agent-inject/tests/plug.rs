//! `agent-inject plug` and `unplug`, against a home folder of their own.

#![cfg(unix)]

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::{Value, json};
use tempfile::TempDir;

const BIN: &str = env!("CARGO_BIN_EXE_agent-inject");

fn root() -> (TempDir, PathBuf) {
    let tmp = TempDir::new().unwrap();
    let path = tmp.path().canonicalize().unwrap();
    (tmp, path)
}

fn run_with_path(home: &Path, path: &str, args: &[&str]) -> Output {
    Command::new(BIN)
        .args(args)
        .env_clear()
        .env("HOME", home)
        .env("PATH", path)
        .current_dir(home)
        .output()
        .unwrap()
}

fn run(home: &Path, args: &[&str]) -> Output {
    run_with_path(home, "/usr/bin", args)
}

fn stdout(out: &Output) -> String {
    String::from_utf8(out.stdout.clone()).unwrap()
}

fn write(path: &Path, text: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn read_json(path: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn plug_registers_with_each_app_found_and_unplug_restores_the_configs() {
    let (_tmp, home) = root();
    for dir in [".claude", ".cursor", ".gemini/antigravity-cli"] {
        fs::create_dir_all(home.join(dir)).unwrap();
    }
    write(&home.join(".codex/config.toml"), "model = \"o5\"\n");
    write(
        &home.join(".config/opencode/opencode.json"),
        "{\"theme\": \"x\"}",
    );
    write(&home.join(".pi/agent/settings.json"), "{}");
    write(&home.join(".claude.json"), r#"{"b": 1, "a": {"c": 2}}"#);

    for _ in 0..2 {
        let out = run(&home, &["plug"]);
        assert!(out.status.success(), "{out:?}");
        assert_eq!(stdout(&out).lines().count(), 6, "{}", stdout(&out));
    }

    let entry = json!({"command": BIN, "args": ["mcp"]});
    let claude = read_json(&home.join(".claude.json"));
    assert_eq!(claude["mcpServers"]["agent-inject"], entry);
    let cursor = read_json(&home.join(".cursor/mcp.json"));
    assert_eq!(cursor["mcpServers"]["agent-inject"], entry);
    let opencode = read_json(&home.join(".config/opencode/opencode.json"));
    assert_eq!(
        opencode["mcp"]["agent-inject"]["command"],
        json!([BIN, "mcp"])
    );
    let codex = fs::read_to_string(home.join(".codex/config.toml")).unwrap();
    assert!(codex.contains("[mcp_servers.agent-inject]"), "{codex}");
    let pi = fs::read_to_string(home.join(".pi/agent/extensions/agent-inject/index.ts")).unwrap();
    assert!(pi.contains(&format!("const BIN = '{BIN}';")), "{pi}");
    let agy = read_json(&home.join(".gemini/config/plugins/agent-inject/mcp_config.json"));
    assert_eq!(agy["mcpServers"]["agent-inject"], entry);
    let settings = read_json(&home.join(".gemini/antigravity-cli/settings.json"));
    let mut grants: Vec<_> = settings["permissions"]["allow"]
        .as_array()
        .unwrap()
        .iter()
        .map(|grant| grant.as_str().unwrap())
        .collect();
    grants.sort_unstable();
    assert_eq!(
        grants,
        [
            "mcp(agent-inject_agent-inject/start_inject)",
            "mcp(agent-inject_agent-inject/stop_inject)",
            "mcp(agent-inject_agent-inject/wait_for_files)",
        ]
    );

    assert!(run(&home, &["unplug"]).status.success());
    assert_eq!(
        fs::read_to_string(home.join(".claude.json")).unwrap(),
        "{\n  \"b\": 1,\n  \"a\": {\n    \"c\": 2\n  }\n}\n",
        "the other keys and their order stay"
    );
    assert_eq!(
        fs::read_to_string(home.join(".codex/config.toml")).unwrap(),
        "model = \"o5\"\n"
    );
    assert!(!home.join(".pi/agent/extensions/agent-inject").exists());
    assert!(!home.join(".gemini/config/plugins/agent-inject").exists());
}

#[test]
fn plug_writes_the_path_that_survives_an_upgrade() {
    let (_tmp, home) = root();
    fs::create_dir_all(home.join(".claude")).unwrap();
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    symlink(BIN, bin.join("agent-inject")).unwrap();

    let out = run_with_path(&home, bin.to_str().unwrap(), &["plug"]);

    assert!(out.status.success(), "{out:?}");
    let command = &read_json(&home.join(".claude.json"))["mcpServers"]["agent-inject"]["command"];
    assert_eq!(command, bin.join("agent-inject").to_str().unwrap());
}

#[test]
fn plug_removes_the_skills_of_older_versions_and_no_other() {
    let (_tmp, home) = root();
    let claude = home.join(".claude/skills");
    let generic = home.join(".agents/skills");
    write(&claude.join("inject-photo/SKILL.md"), "run agent-inject");
    write(&claude.join("other/SKILL.md"), "uses agent-inject");
    write(
        &generic.join("inject-photo/SKILL.md"),
        "a skill of the user",
    );
    let source = home.join("repo/inject-files");
    write(&source.join("SKILL.md"), "run agent-inject");
    symlink(&source, generic.join("inject-files")).unwrap();

    let out = run(&home, &["plug"]);

    assert!(out.status.success(), "{out:?}");
    assert!(!claude.join("inject-photo").exists());
    assert!(generic.join("inject-files").symlink_metadata().is_err());
    assert!(
        source.join("SKILL.md").exists(),
        "the target of a link stays"
    );
    assert!(claude.join("other").exists());
    assert!(generic.join("inject-photo").exists());
}

#[test]
fn a_broken_config_fails_alone_and_the_old_skills_stay() {
    let (_tmp, home) = root();
    write(&home.join(".claude.json"), "{ not json");
    let skill = home.join(".claude/skills/inject-photo/SKILL.md");
    write(&skill, "run agent-inject");
    fs::create_dir_all(home.join(".cursor")).unwrap();

    for (command, state) in [("plug", "installed"), ("unplug", "removed")] {
        let out = run(&home, &[command]);
        assert!(!out.status.success());
        assert!(stdout(&out).contains("failed\tclaude-code\t"), "{out:?}");
        assert!(
            stdout(&out).contains(&format!("{state}\tcursor\t")),
            "{out:?}"
        );
    }

    assert_eq!(
        fs::read_to_string(home.join(".claude.json")).unwrap(),
        "{ not json"
    );
    assert!(skill.exists());
}

#[test]
fn plug_says_when_there_is_no_app_to_set_up() {
    let (_tmp, home) = root();
    let out = run(&home, &["plug", "--agent", "codex", "--agent", "codex"]);
    assert!(!out.status.success());
    assert_eq!(stdout(&out), "skipped\tcodex\tnot detected\n");
    assert!(!home.join(".codex").exists());
}

#[test]
fn mcp_prints_its_instructions_for_an_app_that_does_not_pass_them_on() {
    let (_tmp, home) = root();
    let out = run(&home, &["mcp", "--instructions"]);
    assert!(out.status.success(), "{out:?}");
    assert!(stdout(&out).contains("start_inject"));
}
