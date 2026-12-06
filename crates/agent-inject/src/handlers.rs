//! The session's two protocols, as `ProtocolHandler`s on one Router.
//!
//! The Router owns the accept loop: iroh allows exactly one per endpoint, and
//! `Router::spawn` overrides any ALPNs set when the endpoint was built.

use std::path::PathBuf;
use std::sync::Arc;

use agent_inject_proto::{CLOSE_TRANSPORT_OFF, CLOSE_UNAUTHORIZED, Paths, Status};
use habilis_network::iroh::EndpointId;
use habilis_network::iroh::endpoint::Connection;
use habilis_network::iroh::protocol::{AcceptError, ProtocolHandler};
use habilis_network_iroh_webrtc_transport::{IceConfig, WebRtcHandle};
use tokio::sync::Notify;
use tokio::sync::mpsc::UnboundedSender;

use crate::receive::{Outcome, ReceiveCtx, receive_core};

/// How long the done answer may take to reach the sender.
const DONE_ACK_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// Serves `UPLOAD_ALPN`: one connection per browser tab, one request per
/// bi-stream. Each saved path goes to `saved`, in the order the files finish;
/// the sender's done signal wakes `done`.
#[derive(Debug, Clone)]
pub(crate) struct UploadHandler {
    ctx: Arc<ReceiveCtx>,
    saved: UnboundedSender<PathBuf>,
    done: Arc<Notify>,
    /// Which paths may carry upload bytes.
    paths: Paths,
}

impl UploadHandler {
    pub(crate) fn new(
        ctx: Arc<ReceiveCtx>,
        saved: UnboundedSender<PathBuf>,
        done: Arc<Notify>,
        paths: Paths,
    ) -> Self {
        Self {
            ctx,
            saved,
            done,
            paths,
        }
    }
}

/// Whether every open path of `conn` goes through a relay. A WebRTC
/// connection always has its data-channel path, so it never is.
fn relay_only(conn: &Connection) -> bool {
    let paths = conn.paths();
    !paths.is_empty() && (&paths).into_iter().all(|path| path.is_relay())
}

impl ProtocolHandler for UploadHandler {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        if !self.paths.relay() && relay_only(&conn) {
            tracing::debug!("upload over the relay refused: --transport has no relay");
            conn.close(CLOSE_TRANSPORT_OFF.into(), b"relay transport is off");
            return Ok(());
        }
        // Ends when the connection does: the tab closed, or a wrong secret
        // closed it from inside a stream task.
        while let Ok((mut send, mut recv)) = conn.accept_bi().await {
            let ctx = Arc::clone(&self.ctx);
            let saved = self.saved.clone();
            let done = Arc::clone(&self.done);
            let conn = conn.clone();
            tokio::spawn(async move {
                // One failed upload must never end the connection or the
                // session, so every error stops here.
                match receive_core(&ctx, &mut recv, &mut send).await {
                    Ok(Outcome::Saved(path)) => {
                        let _ = saved.send(path);
                    }
                    Ok(Outcome::AlreadySaved(_)) => {}
                    Ok(Outcome::Done) => {
                        // Let the sender read the answer before the session
                        // closes the connection under it, but never wait on a
                        // phone that vanished right after pressing Done.
                        let _ = tokio::time::timeout(DONE_ACK_WAIT, send.stopped()).await;
                        done.notify_one();
                    }
                    Ok(Outcome::Refused(Status::Unauthorized)) => {
                        let _ = send.stopped().await;
                        conn.close(CLOSE_UNAUTHORIZED.into(), b"unauthorized");
                    }
                    Ok(Outcome::Refused(status)) => {
                        // Tell the sender to stop writing a body we will not
                        // read; it then reads the response for the reason.
                        let _ = recv.stop(0u32.into());
                        tracing::debug!(status = status.label(), "upload refused");
                    }
                    Err(error) => tracing::debug!(%error, "upload stream ended"),
                }
            });
        }
        Ok(())
    }
}

/// Serves `WEBRTC_SIGNAL_ALPN`: one JSEP exchange, then done.
#[derive(Debug, Clone)]
pub(crate) struct SignalHandler {
    local: EndpointId,
    webrtc: WebRtcHandle,
    ice: IceConfig,
}

impl SignalHandler {
    pub(crate) fn new(local: EndpointId, webrtc: WebRtcHandle, ice: IceConfig) -> Self {
        Self { local, webrtc, ice }
    }
}

impl ProtocolHandler for SignalHandler {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        if let Err(error) =
            crate::webrtc::serve_signal(&conn, self.local, &self.webrtc, &self.ice).await
        {
            tracing::debug!(%error, "webrtc signalling ended");
        }
        Ok(())
    }
}
