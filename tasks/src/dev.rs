//! The whole workflow from this checkout, as agent-tunnel's `cargo task dev`:
//! the web app and an `agent-inject` built here, its link on that web app.
//! With `--tailnet`, the web app is on this machine's tailnet name too, for a
//! phone of the tailnet. The run lives in `scripts/dev.ts`; this builds first.
//! The web server builds the wasm itself, at start.

use xshell::{Shell, cmd};

use crate::TaskOutcome;
use crate::util::{output, repo_root};

pub(crate) fn run(sh: &Shell, tailnet: bool, port: u16, args: &[String]) -> TaskOutcome {
    let _guard = sh.push_dir(repo_root());
    output::status("Building", "agent-inject");
    cmd!(sh, "cargo build -p agent-inject").quiet().run()?;
    let port = port.to_string();
    let tailnet: &[&str] = if tailnet { &["--tailnet"] } else { &[] };
    let rest: Vec<&str> = if args.is_empty() {
        vec![]
    } else {
        std::iter::once("--")
            .chain(args.iter().map(String::as_str))
            .collect()
    };
    cmd!(
        sh,
        "bun scripts/dev.ts {tailnet...} --port {port} {rest...}"
    )
    .run()?;
    Ok(())
}
