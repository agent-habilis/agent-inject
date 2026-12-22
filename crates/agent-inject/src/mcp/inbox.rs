//! The one session this server holds: its link, and the files that came.
//!
//! A task of its own receives, so files are saved while no tool runs. A wait
//! takes a copy of the session's state channel and drops the lock, so it
//! never holds up a stop.

use std::path::PathBuf;
use std::time::Duration;

use agent_inject_proto::lookup::{LookupOpts, RelayChoice};
use agent_inject_proto::{InjectInvite, Paths};
use anyhow::{Context as _, Result, bail};
use habilis_network_iroh_webrtc_transport::IceConfig;
use serde::Serialize;
use tokio::sync::{Mutex, oneshot, watch};
use tokio::task::JoinHandle;

use crate::serve::{ServeOpts, Session, serve_with};

/// Where a session is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Status {
    /// The phone can send.
    Open,
    /// The user pressed Done: every file is in.
    Done,
    /// Stopped before Done.
    Stopped,
}

/// What came so far.
#[derive(Debug, Clone)]
struct Progress {
    status: Status,
    files: Vec<PathBuf>,
}

/// What `start_inject` answers. A session that started in the browser has no
/// link and no QR code: the user has its page open.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct Started {
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<String>,
    dir: PathBuf,
    #[serde(skip_serializing_if = "Option::is_none")]
    qr: Option<String>,
}

/// What `wait_for_files` and `stop_inject` answer.
#[derive(Debug, Serialize)]
pub(crate) struct Received {
    status: Status,
    dir: PathBuf,
    files: Vec<PathBuf>,
}

/// The session, open or over, until the next one replaces it.
#[derive(Debug)]
struct Current {
    invite: Option<InjectInvite>,
    started: Started,
    progress: watch::Receiver<Progress>,
    stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

impl Current {
    fn is_open(&self) -> bool {
        self.progress.borrow().status == Status::Open
    }
}

/// Holds one session at a time.
#[derive(Debug)]
pub(crate) struct Inbox {
    loopback: bool,
    current: Mutex<Option<Current>>,
}

impl Inbox {
    /// No session yet. `loopback` serves on 127.0.0.1 only, for tests.
    pub(crate) fn new(loopback: bool) -> Self {
        Self {
            loopback,
            current: Mutex::new(None),
        }
    }

    /// The open session, or a new one in a folder of its own: the one
    /// `invite` names, or one with a link. The lock is held through the
    /// start, so two calls at once get the same session.
    ///
    /// # Errors
    /// Another session is open, or this one cannot start.
    pub(crate) async fn start(&self, invite: Option<InjectInvite>) -> Result<Started> {
        let mut current = self.current.lock().await;
        if let Some(open) = current.as_ref().filter(|session| session.is_open()) {
            if open.invite != invite {
                bail!("another session is open: call stop_inject to end it, then try again");
            }
            return Ok(open.started.clone());
        }
        let opened = open(self.loopback, invite).await?;
        let started = opened.started.clone();
        *current = Some(opened);
        Ok(started)
    }

    /// Wait up to `timeout` for the session to end, then say what came. None
    /// when there was never a session.
    pub(crate) async fn wait(&self, timeout: Duration) -> Option<Received> {
        let (dir, mut progress) = {
            let current = self.current.lock().await;
            let session = current.as_ref()?;
            (session.started.dir.clone(), session.progress.clone())
        };
        // Either way out, the last state is the answer: a timeout is not an
        // error, and a closed channel means the task ended.
        let _ = tokio::time::timeout(timeout, progress.wait_for(|now| now.status != Status::Open))
            .await;
        let now = progress.borrow().clone();
        Some(received(dir, now))
    }

    /// End the session and say what came. None when there was never one.
    pub(crate) async fn stop(&self) -> Option<Received> {
        let session = self.current.lock().await.take()?;
        // The task may be over already: then there is nobody to tell.
        let _ = session.stop.send(());
        let _ = session.task.await;
        let now = session.progress.borrow().clone();
        Some(received(session.started.dir, now))
    }
}

fn received(dir: PathBuf, progress: Progress) -> Received {
    Received {
        status: progress.status,
        dir,
        files: progress.files,
    }
}

async fn open(loopback: bool, invite: Option<InjectInvite>) -> Result<Current> {
    let dir = crate::session_dir::resolve(None);
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    let session = serve_with(ServeOpts {
        dir,
        lookups: if loopback {
            LookupOpts::loopback()
        } else {
            LookupOpts {
                mdns: false,
                dht: false,
                relay: RelayChoice::Pinned,
            }
        },
        ice: IceConfig::default(),
        paths: Paths::Both,
        invite: invite.clone(),
    })
    .await?;
    let link = invite
        .is_none()
        .then(|| crate::web::web_url(&session.ticket.encode(), Paths::Both));
    let started = Started {
        qr: link.as_deref().and_then(crate::qr::render),
        dir: session.dir.clone(),
        link,
    };
    let (report, progress) = watch::channel(Progress {
        status: Status::Open,
        files: Vec::new(),
    });
    let (stop, stopped) = oneshot::channel();
    let task = tokio::spawn(receive(session, report, stopped));
    Ok(Current {
        invite,
        started,
        progress,
        stop,
        task,
    })
}

/// Take files until Done or a stop, then close the session.
async fn receive(
    mut session: Session,
    report: watch::Sender<Progress>,
    mut stopped: oneshot::Receiver<()>,
) {
    let finished = session.finished();
    tokio::pin!(finished);
    let status = loop {
        tokio::select! {
            saved = session.saved.recv() => match saved {
                Some(path) => report.send_modify(|now| now.files.push(path)),
                None => break Status::Stopped,
            },
            () = &mut finished => break Status::Done,
            _ = &mut stopped => break Status::Stopped,
        }
    };
    // Every file the phone sent before Done is already queued. In one change
    // with the status, so a wait never sees Done without its last files.
    report.send_modify(|now| {
        while let Ok(path) = session.saved.try_recv() {
            now.files.push(path);
        }
        now.status = status;
    });
    session.shutdown().await;
}
