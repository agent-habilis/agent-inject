//! The arguments of `start_inject`.

use rmcp::schemars;
use serde::Deserialize;

/// What `start_inject` takes: the code of a session the user started in the
/// browser, if they gave one.
#[derive(Debug, Default, Deserialize, schemars::JsonSchema)]
pub(crate) struct StartArgs {
    /// The code from the user's prompt, when they started on the web page.
    /// Leave it out to open a new session with a link and a QR code.
    #[serde(default)]
    pub(crate) code: Option<String>,
}
