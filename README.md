# agent-inject

Send photos and files from a phone to a directory on your computer, peer to
peer. The agent on the computer reads the files from that directory.

The phone needs no app. It opens a web page. The bytes go over a WebRTC data
channel directly to the computer. The relay only helps the two ends find each
other. It never carries file data.

## Usage

```sh
agent-inject [dir]
```

With no `dir`, each session saves into a fresh folder,
`/tmp/agent-inject/<session-id>/`. The session id is the UTC start time and
4 random hex digits, for example `2026-10-02T23-21-26-51d3`.
`AGENT_INJECT_DIR` replaces `/tmp/agent-inject` as the base.

1. Run the command. It prints a link and a QR code.
2. Scan the QR code with the phone.
3. On the page, use one of the two buttons:
   - **Add files** — pick photos or any other file.
   - **Open camera** — take many photos in a row. Each photo uploads as soon as
     you take it.
4. Each saved file prints as one absolute path on stdout.
5. When the phone has sent everything, press **Done** on the page. The
   command prints a last line and stops. Press ctrl-c to stop from the
   computer instead.

If a file with the same name exists, the new file gets a suffix (`a-2.jpg`).
agent-inject never overwrites a file.

### Output

stdout carries the link, the QR code, and one line per saved file. stderr
carries errors only.

For a script or an agent, use `--output json`. Then stdout has one JSON object
per line: `{"url": …, "qr": …, "dir": …}` first, then `{"path": …}` for each
file. `dir` is the folder that the session saves into.
`qr` is the QR code as text, for an agent that runs the command in the
background and shows the code itself. `--no-qr` removes it. When the phone
presses Done, the last line is `{"done": {"dir": …, "files": [ … ]}}`, with
every file of the session, and the command exits 0. After ctrl-c there is no
`done` line, so a caller can tell a finished session from a stopped one.

Done is available only when no file is still uploading. A file that failed
stays out of the result.

| Flag | Effect |
|---|---|
| `--output human\|json` | Output format. Default: `human`. |
| `--no-qr` | Do not print the QR code. |

The link opens `https://inject.agent-habilis.com`. `AGENT_INJECT_WEB_ORIGIN`
sets another origin, for a dev server or a tunnel.

## Agent apps

`agent-inject mcp` is an MCP server on stdio. It is how an agent uses
agent-inject. Add it to an app with the path of the binary
(`which agent-inject`):

```sh
claude mcp add --scope user agent-inject -- ~/.cargo/bin/agent-inject mcp
```

Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`,
then restart it), Cursor (`~/.cursor/mcp.json`) and most other apps:

```json
{
  "mcpServers": {
    "agent-inject": { "command": "/Users/you/.cargo/bin/agent-inject", "args": ["mcp"] }
  }
}
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.agent-inject]
command = "/Users/you/.cargo/bin/agent-inject"
args = ["mcp"]
```

Then tell the agent that you want to send it something from your phone. Its
tools:

- `start_inject` opens a session and gives the link and the QR code.
- `wait_for_files` waits for **Done** and gives the path of each file.
- `stop_inject` ends the session early.

A session can start in the browser too. Open `https://inject.agent-habilis.com/app/inject`,
copy the prompt that it shows, and paste it into the agent. The prompt has a
code, and the agent passes it to `start_inject`. The page connects when the
agent does, then sends what you added. The code is as private as the files:
anyone who has it can receive them.

There is one session at a time. It stops with the app that runs the server.

To try it against a local page, run `cargo task dev --tailnet`, and set
`AGENT_INJECT_WEB_ORIGIN` to the web app address that it prints, in the
environment of the server.

## Development

Prerequisites: Rust (the toolchain in `rust-toolchain.toml`), the
`wasm32-unknown-unknown` target, the `wasm-bindgen` CLI, Bun 1.5 (the version
in `package.json`), SSH access to the private `agent-habilis/visage` repo (the
web app's view library, which `bun install` fetches), and on macOS
`brew install llvm` (Apple clang cannot build `ring` for wasm).

```sh
cargo task ci         # the full gate: names, fmt, clippy, tests, web, wasm
cargo task web-wasm   # build the browser client into packages/agent-inject-wasm
cargo task publish-web-image   # build the web app image (linux/arm64) and push it to the Gitea registry
cargo task dev        # the web app on :3000 and agent-inject with its link there (see below)
bun run dev           # the web app alone: landing page on :3000/, phone page on :3000/app, rebuilt on a change (next free port up to :3009)
bun run build         # production bundle into dist/
bun run start         # serve dist/
```

To try the whole path on one machine:

```sh
bun run build && PORT=3417 bun run start
AGENT_INJECT_WEB_ORIGIN=http://localhost:3417 cargo run -- /tmp/inbox
```

The camera needs a secure context. `localhost` is one. A phone needs HTTPS.

### Deploy the web app

`cargo task publish-web-image` builds the web app as a container image and
pushes it to a container registry, tagged with the short commit sha (`-dirty`
when the image inputs have uncommitted changes) and `latest`. The build is
hermetic: the `Dockerfile` rebuilds the wasm from source. It needs a running
Docker daemon, a `docker login` to the registry, and an SSH agent with a key
that can read `agent-habilis/visage`: the build passes `--ssh default`, and
the image keeps no key. CI reads visage with the `VISAGE_DEPLOY_KEY` secret, a
read-only deploy key, as agent-tunnel does.

```sh
export AGENT_INJECT_REGISTRY=registry.example.com        # or pass --registry
export AGENT_INJECT_REGISTRY_OWNER=my-org                # or pass --owner
cargo task publish-web-image                             # --no-push builds only
```

`--platform` picks `linux/arm64` (the default) or `linux/amd64`. On the host,
copy `deploy/compose.example.yaml`, set the image to the one you pushed, and run
`docker compose up -d`. The file explains the loopback port and the TLS step.

### The whole workflow

`cargo task dev` builds `agent-inject`, serves the web app, and runs
`agent-inject` with its link on that web app, as agent-tunnel's `cargo task
dev`. Ctrl-C stops all of it, and so does Done on the phone.

```sh
cargo task dev                          # http://localhost:3000
cargo task dev --tailnet                # https://<this machine>.<tailnet>.ts.net:3000
cargo task dev --tailnet ~/inbox --transport relay   # args after the options go to agent-inject
```

With no dir, `agent-inject` saves into `/tmp/agent-inject/<session-id>/`.

`--tailnet` puts the web app on this machine's tailnet name with
`tailscale serve`, over HTTPS and for the tailnet only, so a phone of the
tailnet opens the printed link or scans the QR code. HTTPS, because the phone
gives the live camera to a secure context only. Tailscale must run on this
machine and on the phone, and the tailnet needs HTTPS certificates on (the DNS
page of the Tailscale admin console). `--port` picks another port, local and
on the tailnet.

A change of the web app rebuilds it; reload the page on the phone to see it.
Only the page goes through `tailscale serve`. The files go over WebRTC.

### Transports and lookups

The files go over a WebRTC data channel. If WebRTC cannot connect, they go
over the relay. The page shows which one it uses: `connected (webrtc)` or
`connected (relay)`. The page finds the receiver through the relay that the
link names.

To test one path, use the flag on the computer or the query on the phone.
They take the same values. Each one is a list of what is on, and the default
turns everything on.

| Flag | Query | Effect |
|---|---|---|
| `--transport webrtc,relay` | `?transport=webrtc,relay` | The paths that can carry files. Default: both, WebRTC first. `udp` is not valid, because a browser has no UDP. |
| `--lookup relay` | `?lookup=relay` | How the page finds the receiver. `relay` is the only valid value, because a browser has no mDNS and no DHT. |
| `--relay <url>[,<url>]` | `?relay=<url>[,<url>]` | The relays to use, instead of the default list. Each URL must use `https`. |

The flag switches the path off on both sides. `agent-inject` refuses it, and
puts the query in the link, so the page does not try it. With
`--transport relay`, the computer does not answer the WebRTC setup. With
`--transport webrtc`, the computer closes an upload connection that comes over
the relay. The relay still helps the two ends find each other. `--relay` puts
the relays in the link, so the page uses them too.

The query switches the path off on the phone only. It is for testing one side
by itself.

An option that is not valid stops the command or the page with the reason.

### Layout

| Path | What it is |
|---|---|
| `crates/agent-inject` | The CLI receiver. |
| `crates/agent-inject-proto` | The wire format: ticket and upload framing. Builds for wasm32. |
| `crates/agent-inject-wasm-client` | The browser client. A separate workspace, wasm32 only. |
| `packages/agent-inject-web` | The web app: the landing page at `/` and the phone page under `/app`. `src/client` holds the pages and components, `src/server` renders them at build time, `src/static` holds the HTML, CSS and icons. |
| `packages/agent-inject-web/vendor/visage` | The visage design system, `system.css`. The view library itself is the `visage` git dependency. |
| `packages/agent-inject-wasm` | Loads the wasm client. |
| `tasks/` | `cargo task`. |

The transport is iroh QUIC over a WebRTC data channel, through
[habilis-network](https://github.com/agent-habilis/habilis-network).

## Relay identity

agent-inject tells our relays which app connects. The program and the page both
send `agent-inject/<version> habilis-network/<version>` as the auth token of the
connection to a relay under `agent-habilis.com`, so that the operator can count
clients by app and version. The token is not a secret and gives no access. No
other relay gets it, so a relay of your own (`--relay`) gets none.

To send nothing, set `DO_NOT_TRACK=1`, and turn on the "Do Not Track" setting of
the browser for the page.

## License

MIT
