//! `agent-inject mcp`: a Model Context Protocol server on stdio, for agent
//! apps (Claude Code, Claude Desktop, Codex, Cursor) to receive photos and
//! files from a phone.
//!
//! stdout is the MCP channel, so nothing here prints to it.

mod inbox;
mod inject_server;
mod instructions;
mod start_args;
mod wait_args;

use std::sync::Arc;

use anyhow::Result;
use rmcp::ServiceExt as _;

use self::inbox::Inbox;
use self::inject_server::InjectServer;
pub(crate) use self::instructions::INSTRUCTIONS;

/// Serve MCP on stdio until the client closes it, then stop the session.
pub(crate) async fn run(loopback: bool) -> Result<()> {
    let inbox = Arc::new(Inbox::new(loopback));
    let running = InjectServer::new(Arc::clone(&inbox))
        .serve(rmcp::transport::stdio())
        .await?;
    // Stop the session even when the service ended in an error.
    let ended = running.waiting().await;
    inbox.stop().await;
    ended?;
    Ok(())
}

/// The name of each tool, for the apps that grant tools one by one.
pub(crate) fn tool_names() -> Vec<String> {
    InjectServer::tool_names()
}
