//! The binary's output contract: stdout carries the URL, one line per saved
//! file, then a done line when the sender finishes; the process then exits 0
//! on its own, and stderr stays empty unless something fails.

#![cfg(unix)]

use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};

use agent_inject::test_support::{finish, loopback_sender, upload};
use agent_inject_proto::{InjectTicket, RequestHeader, Status, UPLOAD_ALPN};

/// The next line that is not part of the QR code.
fn line(reader: &mut impl BufRead) -> String {
    loop {
        let mut text = String::new();
        let read = reader.read_line(&mut text).expect("read stdout");
        assert_ne!(read, 0, "stdout ended");
        let text = text.trim();
        if text.is_ascii() && !text.is_empty() {
            return text.to_owned();
        }
    }
}

/// The value of the status line that starts with `verb`.
fn status(reader: &mut impl BufRead, verb: &str) -> String {
    let text = line(reader);
    text.strip_prefix(verb)
        .unwrap_or_else(|| panic!("expected {verb}: {text:?}"))
        .trim()
        .to_owned()
}

#[tokio::test]
async fn stdout_is_the_url_one_path_per_file_then_done() {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-inject"))
        .args(["--loopback"])
        .arg(dir.path().join("inbox"))
        .env("AGENT_INJECT_WEB_ORIGIN", "https://example.test/")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn agent-inject");
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    let url = status(&mut stdout, "Open");
    assert!(status(&mut stdout, "Saving").ends_with("/inbox"));
    status(&mut stdout, "Waiting");
    let ticket = url
        .strip_prefix("https://example.test/app/inject/")
        .unwrap_or_else(|| panic!("unexpected url {url}"));
    let ticket = InjectTicket::decode(ticket).unwrap();

    let endpoint = loopback_sender().await.unwrap();
    let conn = endpoint
        .connect(ticket.addr.clone(), UPLOAD_ALPN)
        .await
        .unwrap();
    for (index, name) in ["one.txt", "two.txt"].into_iter().enumerate() {
        let header = RequestHeader {
            secret: ticket.secret,
            upload_id: [u8::try_from(index).unwrap(); 16],
            name: name.to_owned(),
            size: 3,
        };
        let response = upload(&conn, &header, b"abc").await.unwrap();
        assert_eq!(response.status, Status::Ok);
        let path = line(&mut stdout);
        assert!(path.ends_with(&format!("inbox/{name}")), "{path}");
        assert!(std::path::Path::new(&path).is_absolute());
    }

    // The sender's done signal, not ctrl-c, ends the process. Wait for the
    // exit first, so a binary that ignores the signal fails here instead of
    // hanging on a stdout line that never comes.
    assert_eq!(
        finish(&conn, &ticket.secret).await.unwrap().status,
        Status::Ok
    );
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    let exit = loop {
        if let Some(exit) = child.try_wait().unwrap() {
            break exit;
        }
        if std::time::Instant::now() > deadline {
            let _ = child.kill();
            let mut rest = String::new();
            let _ = stdout.read_to_string(&mut rest);
            panic!("agent-inject did not exit after the done signal; stdout after it: {rest:?}");
        }
        // Async, so this test's own endpoint keeps running and can
        // acknowledge the answer to the done signal.
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    };
    assert!(exit.success(), "{exit:?}");

    assert!(status(&mut stdout, "Done").starts_with("2 files in "));

    let mut rest = String::new();
    stdout.read_to_string(&mut rest).unwrap();
    assert!(rest.is_empty(), "unexpected stdout: {rest:?}");
    let mut stderr = String::new();
    child
        .stderr
        .take()
        .unwrap()
        .read_to_string(&mut stderr)
        .unwrap();
    assert!(stderr.is_empty(), "stderr is for errors only: {stderr:?}");
}

#[tokio::test]
async fn with_no_dir_a_session_saves_into_a_fresh_folder_under_agent_inject_dir() {
    let base = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-inject"))
        .args(["--loopback"])
        .env("AGENT_INJECT_DIR", base.path())
        .env("AGENT_INJECT_WEB_ORIGIN", "https://example.test")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn agent-inject");
    let mut stdout = BufReader::new(child.stdout.take().unwrap());
    let url = status(&mut stdout, "Open");
    status(&mut stdout, "Saving");
    status(&mut stdout, "Waiting");
    let ticket = InjectTicket::decode(url.rsplit('/').next().unwrap()).unwrap();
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
    assert_eq!(
        upload(&conn, &header, b"abc").await.unwrap().status,
        Status::Ok
    );
    let saved = line(&mut stdout);
    child.kill().unwrap();
    child.wait().unwrap();
    let saved = std::path::Path::new(&saved);
    assert_eq!(saved.file_name().unwrap(), "a.jpg");
    let base = base.path().canonicalize().unwrap();
    assert_eq!(saved.parent().unwrap().parent(), Some(base.as_path()));
}

/// A transport switched off on the CLI goes into the link, so the page
/// switches it off too.
#[test]
fn transport_flag_goes_into_the_link() {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-inject"))
        .args(["--loopback", "--transport", "relay"])
        .arg(dir.path().join("inbox"))
        .env("AGENT_INJECT_WEB_ORIGIN", "https://example.test/")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn agent-inject");
    let mut stdout = BufReader::new(child.stdout.take().unwrap());
    let url = status(&mut stdout, "Open");
    child.kill().unwrap();
    let _ = child.wait();
    assert!(url.ends_with("?transport=relay"), "{url}");
}
