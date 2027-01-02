//! `agent-inject mcp` as an agent app drives it: JSON-RPC on stdio, with a
//! sender that uploads as the phone does.

#![cfg(unix)]

use std::process::Stdio;
use std::time::Duration;

use agent_inject::test_support::{finish, loopback_sender, upload};
use agent_inject_proto::{InjectInvite, InjectTicket, RequestHeader, Status, UPLOAD_ALPN};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

struct Client {
    child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
    next: u64,
    _base: tempfile::TempDir,
}

impl Client {
    async fn start() -> Self {
        let base = tempfile::tempdir().unwrap();
        let mut child = Command::new(env!("CARGO_BIN_EXE_agent-inject"))
            .args(["mcp", "--loopback"])
            .env("AGENT_INJECT_DIR", base.path())
            .env("AGENT_INJECT_WEB_ORIGIN", "https://example.test")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut client = Self {
            stdin: child.stdin.take().unwrap(),
            stdout: BufReader::new(child.stdout.take().unwrap()).lines(),
            child,
            next: 1,
            _base: base,
        };
        let init = client
            .request(
                "initialize",
                json!({
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": { "name": "test", "version": "0" },
                }),
            )
            .await;
        assert_eq!(init["serverInfo"]["name"], "agent-inject");
        assert!(
            init["instructions"]
                .as_str()
                .unwrap()
                .contains("start_inject")
        );
        client
            .send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await;
        client
    }

    async fn send(&mut self, message: &Value) {
        let line = format!("{message}\n");
        self.stdin.write_all(line.as_bytes()).await.unwrap();
    }

    async fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next;
        self.next += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await;
        loop {
            let line = tokio::time::timeout(Duration::from_secs(20), self.stdout.next_line())
                .await
                .expect("an answer in time")
                .unwrap()
                .expect("the server is up");
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == id {
                return message["result"].clone();
            }
        }
    }

    /// Call a tool: whether it was refused, and its text.
    async fn call(&mut self, tool: &str, args: Value) -> (bool, String) {
        let result = self
            .request("tools/call", json!({ "name": tool, "arguments": args }))
            .await;
        let text = result["content"][0]["text"].as_str().unwrap().to_owned();
        (result["isError"] == true, text)
    }

    async fn ok(&mut self, tool: &str, args: Value) -> Value {
        let (refused, text) = self.call(tool, args).await;
        assert!(!refused, "{text}");
        serde_json::from_str(&text).unwrap()
    }
}

fn ticket(started: &Value) -> InjectTicket {
    let link = started["link"].as_str().unwrap();
    InjectTicket::decode(link.split_once("#ticket=").unwrap().1).unwrap()
}

#[tokio::test]
async fn a_session_goes_from_start_to_done() {
    let mut client = Client::start().await;
    let tools = client.request("tools/list", json!({})).await;
    let mut names: Vec<&str> = tools["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect();
    names.sort_unstable();
    assert_eq!(names, ["start_inject", "stop_inject", "wait_for_files"]);

    let (refused, _) = client.call("wait_for_files", json!({})).await;
    assert!(refused, "no session yet");

    let started = client.ok("start_inject", json!({})).await;
    assert!(!started["qr"].as_str().unwrap().is_empty());
    let again = client.ok("start_inject", json!({})).await;
    assert_eq!(again["link"], started["link"], "the open session, again");

    let ticket = ticket(&started);
    let endpoint = loopback_sender().await.unwrap();
    let conn = endpoint
        .connect(ticket.addr.clone(), UPLOAD_ALPN)
        .await
        .unwrap();
    let header = RequestHeader {
        secret: ticket.secret,
        upload_id: [1; 16],
        name: "a.jpg".to_owned(),
        size: 3,
    };
    let response = upload(&conn, &header, b"abc").await.unwrap();
    assert_eq!(response.status, Status::Ok);

    let open = client
        .ok("wait_for_files", json!({ "timeout_seconds": 1 }))
        .await;
    assert_eq!(open["status"], "open");
    assert_eq!(open["files"].as_array().unwrap().len(), 1);

    assert_eq!(
        finish(&conn, &ticket.secret).await.unwrap().status,
        Status::Ok
    );
    let done = client.ok("wait_for_files", json!({})).await;
    assert_eq!(done["status"], "done");
    let path = done["files"][0].as_str().unwrap();
    assert!(path.ends_with("/a.jpg"), "{path}");
    assert_eq!(std::fs::read(path).unwrap(), b"abc");

    let fresh = client.ok("start_inject", json!({})).await;
    assert_ne!(fresh["link"], started["link"], "a new session after Done");
    let stopped = client.ok("stop_inject", json!({})).await;
    assert_eq!(stopped["status"], "stopped");
}

#[tokio::test]
async fn a_code_from_the_page_opens_its_session() {
    let mut client = Client::start().await;
    let (refused, text) = client.call("start_inject", json!({ "code": "nope" })).await;
    assert!(refused && text.contains("bad code"), "{text}");

    let code = InjectInvite::from_seed([7; 32]).encode();
    let started = client.ok("start_inject", json!({ "code": code })).await;
    assert!(started["dir"].is_string());
    assert!(started["link"].is_null(), "the user has the page open");
    let again = client.ok("start_inject", json!({ "code": code })).await;
    assert_eq!(again["dir"], started["dir"], "the open session, again");

    let (busy, reason) = client.call("start_inject", json!({})).await;
    assert!(busy && reason.contains("stop_inject"), "{reason}");
    client.ok("stop_inject", json!({})).await;
    let fresh = client.ok("start_inject", json!({})).await;
    assert!(fresh["link"].is_string());
}

#[tokio::test]
async fn closing_stdin_ends_the_server() {
    let mut client = Client::start().await;
    client.ok("start_inject", json!({})).await;
    drop(client.stdin);
    let exit = tokio::time::timeout(Duration::from_secs(10), client.child.wait())
        .await
        .expect("the server exits with its client")
        .unwrap();
    assert!(exit.success(), "{exit:?}");
}
