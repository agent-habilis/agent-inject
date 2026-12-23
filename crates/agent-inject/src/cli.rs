//! `agent-inject [dir]`: run one session until Done or ctrl-c. With no `dir`,
//! the session saves into a fresh folder (see [`crate::session_dir`]).
//! `agent-inject mcp`: serve the same to agent apps (see [`crate::mcp`]);
//! `plug` and `unplug` set it up in them (see [`crate::plug`]).
//!
//! stdout carries everything a person reads: the QR code, the link, and one
//! absolute path per saved file. stderr carries errors only.

use std::io::Write as _;
use std::path::{Path, PathBuf};

use agent_inject_proto::lookup::{LookupOpts, MAX_RELAY_LADDER, MAX_RELAY_URL_BYTES, RelayChoice};
use agent_inject_proto::{Paths, Transport};
use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use habilis_network::iroh::RelayUrl;
use habilis_network::protocol::Lookup;
use habilis_network_iroh_webrtc_transport::IceConfig;

use crate::plug::{self, Agent};
use crate::serve::{ServeOpts, serve_with};
use crate::util::output::{home_path, status_out};
use crate::web::web_url;

/// One `--transport` entry, in habilis-network's names. Only the paths
/// [`agent_inject_proto::transport`] has are valid.
fn parse_transport(name: &str) -> Result<Transport, String> {
    let transport: Transport = name.parse().map_err(|error| format!("{error}"))?;
    if transport == Transport::Udp {
        return Err("the phone is a browser, which has no UDP".to_owned());
    }
    if !agent_inject_proto::transport().allows(transport) {
        return Err(format!("{name}: expected webrtc or relay"));
    }
    Ok(transport)
}

/// `--lookup`, in habilis-network's names. The phone is a browser, so the
/// relay is the only lookup it has.
fn parse_lookup(name: &str) -> Result<Lookup, String> {
    match name.parse().map_err(|error| format!("{error}"))? {
        Lookup::Relay => Ok(Lookup::Relay),
        Lookup::Mdns => Err("the phone is a browser, which has no mDNS; use relay".to_owned()),
        Lookup::Dht => Err("the phone is a browser, which has no DHT; use relay".to_owned()),
        _ => Err(format!("{name}: expected relay")),
    }
}

/// A relay URL for `--relay`. HTTPS only: the page that dials it is on HTTPS
/// and cannot open a plain-HTTP socket.
fn parse_relay(raw: &str) -> Result<RelayUrl, String> {
    if raw.len() > MAX_RELAY_URL_BYTES {
        return Err(format!("longer than {MAX_RELAY_URL_BYTES} bytes"));
    }
    let url: RelayUrl = raw.parse().map_err(|error| format!("{raw}: {error}"))?;
    if url.scheme() != "https" {
        return Err(format!("{raw}: must be https"));
    }
    Ok(url)
}

/// Receive photos and files from a phone into a directory.
#[derive(Debug, Parser)]
#[command(
    name = "agent-inject",
    version,
    args_conflicts_with_subcommands = true,
    subcommand_negates_reqs = true
)]
pub(crate) struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
    /// Directory the files are written into. Created if missing. Default: a
    /// fresh `<session-id>` folder under `$AGENT_INJECT_DIR`, or under
    /// `/tmp/agent-inject`. A directory named like a subcommand needs a path
    /// prefix, for example `./mcp`.
    dir: Option<PathBuf>,
    /// Serve on 127.0.0.1 only, with no relay. For tests.
    #[arg(long, hide = true, conflicts_with = "relay")]
    loopback: bool,
    /// Which paths may carry the files: `webrtc`, `relay`, or both, WebRTC
    /// first. Leaving one out switches it off here and on the page, through
    /// `?transport=` in the link.
    #[arg(
        long,
        value_parser = parse_transport,
        value_delimiter = ',',
        default_value = "webrtc,relay",
        help_heading = "Debugging"
    )]
    transport: Vec<Transport>,
    /// How the phone finds this session. `relay` is the only lookup a browser
    /// has, so it is the only value.
    #[arg(long, value_parser = parse_lookup, default_value = "relay", help_heading = "Debugging")]
    lookup: Lookup,
    /// The relays to use, in order, instead of the default list. The ticket
    /// carries them, so the page uses the same ones.
    #[arg(long, value_parser = parse_relay, value_delimiter = ',', help_heading = "Debugging")]
    relay: Vec<RelayUrl>,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Serve MCP on stdio, for an agent app to receive files from a phone.
    Mcp {
        /// Print the server instructions and exit.
        #[arg(long)]
        instructions: bool,
        /// Serve on 127.0.0.1 only, with no relay. For tests.
        #[arg(long, hide = true)]
        loopback: bool,
    },
    /// Register the MCP server with each agent app on this machine, and remove
    /// the skills of older versions. Safe to run again. Prints one line per
    /// app: state, app, path (tab-separated).
    Plug {
        /// The app to register with (repeatable). The default is each app
        /// found.
        #[arg(long = "agent", value_enum)]
        agents: Vec<Agent>,
    },
    /// Take the MCP server out of each agent app.
    Unplug {
        /// The app to take it out of (repeatable). The default is each app.
        #[arg(long = "agent", value_enum)]
        agents: Vec<Agent>,
    },
}

/// Serve MCP, then exit now, not when the runtime's blocking pool is done: a
/// stdin read would hold it.
async fn serve_mcp(loopback: bool) -> ! {
    let code = match crate::mcp::run(loopback).await {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("Error: {error:#}");
            1
        }
    };
    std::process::exit(code)
}

pub(crate) async fn run(cli: Cli) -> Result<()> {
    match cli.command {
        Some(Command::Mcp {
            instructions: true, ..
        }) => {
            print!("{}", crate::mcp::INSTRUCTIONS);
            return Ok(());
        }
        Some(Command::Mcp { loopback, .. }) => serve_mcp(loopback).await,
        Some(Command::Plug { agents }) => return plug::plug(&agents, &mut std::io::stdout()),
        Some(Command::Unplug { agents }) => return plug::unplug(&agents, &mut std::io::stdout()),
        None => {}
    }
    let paths = Paths::narrow(
        cli.transport.contains(&Transport::WebRtc),
        cli.transport.contains(&Transport::Relay),
    )?;
    if cli.relay.len() > MAX_RELAY_LADDER {
        bail!("--relay takes at most {MAX_RELAY_LADDER} URLs");
    }
    let dir = crate::session_dir::resolve(cli.dir);
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    let lookups = if cli.loopback {
        LookupOpts::loopback()
    } else {
        LookupOpts {
            mdns: false,
            dht: false,
            relay: if cli.relay.is_empty() {
                RelayChoice::Pinned
            } else {
                RelayChoice::Custom(cli.relay)
            },
        }
    };
    let mut session = serve_with(ServeOpts {
        dir,
        lookups,
        ice: IceConfig::default(),
        paths,
        invite: None,
    })
    .await?;
    let url = web_url(&session.ticket.encode(), paths);
    announce(&session.dir, &url);

    let mut files = 0;
    let finished = session.finished();
    tokio::pin!(finished);
    loop {
        tokio::select! {
            saved = session.saved.recv() => {
                let Some(path) = saved else { break };
                print_saved(&path);
                files += 1;
            }
            () = &mut finished => {
                // Every file the sender sent before done is already queued.
                while let Ok(path) = session.saved.try_recv() {
                    print_saved(&path);
                    files += 1;
                }
                print_done(&session.dir, files);
                break;
            }
            // No done line: a caller can tell "finished" from "stopped".
            _ = tokio::signal::ctrl_c() => break,
        }
    }
    session.shutdown().await;
    Ok(())
}

fn announce(dir: &Path, url: &str) {
    if let Some(code) = crate::qr::render(url) {
        println!("{code}");
    }
    status_out("Open", url);
    status_out("Saving", &format!("to {}", home_path(dir)));
    status_out(
        "Waiting",
        "for files; press Done on the phone, or ctrl-c to stop",
    );
    let _ = std::io::stdout().flush();
}

fn print_saved(path: &Path) {
    println!("{}", path.display());
    let _ = std::io::stdout().flush();
}

fn print_done(dir: &Path, files: usize) {
    let count = match files {
        1 => "1 file".to_owned(),
        count => format!("{count} files"),
    };
    status_out("Done", &format!("{count} in {}", home_path(dir)));
    let _ = std::io::stdout().flush();
}
