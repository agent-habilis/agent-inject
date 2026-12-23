//! The MCP tools of `agent-inject mcp`: start a session, wait for its files,
//! stop it.

use std::sync::Arc;
use std::time::Duration;

use agent_inject_proto::InjectInvite;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::{ErrorData, ServerHandler, tool, tool_handler, tool_router};
use serde::Serialize;

use super::inbox::Inbox;
use super::instructions::INSTRUCTIONS;
use super::start_args::StartArgs;
use super::wait_args::WaitArgs;

/// Under the 60 s that several apps give a tool call.
const DEFAULT_WAIT_SECONDS: u64 = 50;
const MAX_WAIT_SECONDS: u64 = 300;

/// The server: the one session its tools share.
#[derive(Debug, Clone)]
pub(crate) struct InjectServer {
    inbox: Arc<Inbox>,
    tool_router: ToolRouter<Self>,
}

/// A tool's answer as JSON text, which every client shows.
fn json(value: &impl Serialize) -> Result<CallToolResult, ErrorData> {
    let text = serde_json::to_string_pretty(value)
        .map_err(|error| ErrorData::internal_error(error.to_string(), None))?;
    Ok(CallToolResult::success(vec![ContentBlock::text(text)]))
}

/// A tool call that could not be done: the model reads why, and can fix it.
fn refused(reason: String) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(reason)])
}

/// What a session received, or the refusal when there is none.
fn received(value: Option<impl Serialize>) -> Result<CallToolResult, ErrorData> {
    match value {
        Some(value) => json(&value),
        None => Ok(refused("no session: call start_inject first".to_owned())),
    }
}

#[tool_router]
impl InjectServer {
    pub(crate) fn new(inbox: Arc<Inbox>) -> Self {
        Self {
            inbox,
            tool_router: Self::tool_router(),
        }
    }

    /// The name of each tool.
    pub(crate) fn tool_names() -> Vec<String> {
        Self::tool_router()
            .list_all()
            .into_iter()
            .map(|tool| tool.name.into_owned())
            .collect()
    }

    #[tool(
        description = "Open a session that receives photos and files from the user's phone. Returns {link, qr, dir}: show the user the link, and the qr in a code block exactly as it is, to scan with the phone; they add files or take photos on the page, then press Done. Then call wait_for_files. When the user gives a code from the agent-inject page, pass it as code: they have the page open, so there is no link to show, only dir. An open session is returned again, not replaced.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = true
        )
    )]
    async fn start_inject(
        &self,
        Parameters(args): Parameters<StartArgs>,
    ) -> Result<CallToolResult, ErrorData> {
        let invite = match args.code.as_deref().map(InjectInvite::decode).transpose() {
            Ok(invite) => invite,
            Err(error) => return Ok(refused(format!("bad code: {error:#}"))),
        };
        match self.inbox.start(invite).await {
            Ok(started) => json(&started),
            Err(error) => Ok(refused(format!("{error:#}"))),
        }
    }

    #[tool(
        description = "Wait for the user to press Done on the phone. Returns {status, dir, files}, files being the absolute path of every file saved so far. status open: not done yet, call it again. done: that is every file, read them. stopped: the session ended early.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn wait_for_files(
        &self,
        Parameters(args): Parameters<WaitArgs>,
    ) -> Result<CallToolResult, ErrorData> {
        let seconds = args
            .timeout_seconds
            .unwrap_or(DEFAULT_WAIT_SECONDS)
            .min(MAX_WAIT_SECONDS);
        received(self.inbox.wait(Duration::from_secs(seconds)).await)
    }

    #[tool(
        description = "End the session before Done: its link stops working. The files that came stay in dir. Not needed after Done.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn stop_inject(&self) -> Result<CallToolResult, ErrorData> {
        received(self.inbox.stop().await)
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for InjectServer {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder().enable_tools().build();
        ServerConfig::new(capabilities)
            .with_server_info(Implementation::new(
                "agent-inject",
                env!("CARGO_PKG_VERSION"),
            ))
            .with_instructions(INSTRUCTIONS)
    }
}
