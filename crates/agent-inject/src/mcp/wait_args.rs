//! The arguments of `wait_for_files`.

use rmcp::schemars;
use serde::Deserialize;

/// What `wait_for_files` takes: how long to wait for Done.
#[derive(Debug, Default, Deserialize, schemars::JsonSchema)]
pub(crate) struct WaitArgs {
    /// The most seconds to wait for Done, 0 to 300. 0 answers at once.
    /// Default: 50, under the time limit most apps give a tool.
    #[serde(default)]
    pub(crate) timeout_seconds: Option<u64>,
}
