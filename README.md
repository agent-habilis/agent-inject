# agent-inject

Send photos and files from a phone to your agent, peer to peer. The agent
gets the path of every file, in a directory on your computer.

The phone needs no app. It opens a web page. The bytes go over a WebRTC data
channel directly to the computer. The relay helps the two ends find each
other, and carries the files only when WebRTC cannot connect.

## Install

```sh
cargo install --git https://github.com/agent-habilis/agent-inject agent-inject && agent-inject plug
```

`plug` registers the MCP server with Claude Code, Codex, agy, Claude Desktop,
pi, Cursor and opencode, and skips an app that is not on the machine. Start a
new session of the app after it. It writes only the `agent-inject` entry of
each config, and it is safe to run again. It also removes the `inject-photo`
and `inject-files` skills of older versions. An upgrade does not need it.

`--agent claude-code` picks one app. `agent-inject unplug` takes the server out
again. In any other MCP client, add the stdio server `agent-inject mcp`.

## Usage

Tell the agent that you want to send it something from your phone.

1. The agent shows a link and a QR code. Scan it with the phone.
2. On the page, use one of the two buttons:
   - **Add files** — pick photos or any other file.
   - **Open camera** — take many photos in a row. Each photo uploads as soon as
     you take it.
3. Press **Done**. The agent gets the path of every file. Done is available
   only when no file is still uploading. A file that failed stays out.

A session can start in the browser too. Open `https://inject.agent-habilis.com/app/inject`,
copy the prompt that it shows, and paste it into the agent. The prompt has a
code, and the agent passes it to `start_inject`. The page connects when the
agent does, then sends what you added. The code is as private as the files:
anyone who has it can receive them.

### MCP server

`agent-inject mcp` is the interface for agents.

| Tool | What it does |
|---|---|
| `start_inject` | Opens a session and gives the link and the QR code. With a `code` from the page, joins its session. |
| `wait_for_files` | Waits for **Done** and gives the path of each file. |
| `stop_inject` | Ends the session early. |

There is one session at a time. It stops with the app that runs the server.
Each session saves into a fresh folder, `/tmp/agent-inject/<session-id>/`. The
session id is the UTC start time and 4 random hex digits, for example
`2026-10-02T23-21-26-51d3`. `AGENT_INJECT_DIR` replaces `/tmp/agent-inject` as
the base. If a file with the same name exists, the new file gets a suffix
(`a-2.jpg`). agent-inject never overwrites a file.

The link opens `https://inject.agent-habilis.com`. `AGENT_INJECT_WEB_ORIGIN`
sets another origin, for a dev server or a tunnel. To try the server against a
local page, run `cargo task dev --tailnet`, and set `AGENT_INJECT_WEB_ORIGIN`
to the web app address that it prints, in the environment of the server.

### In a terminal

```sh
agent-inject [dir]
```

The same session without an agent. It prints the QR code and the link, then
one absolute path per saved file. It stops when the phone presses Done, or on
ctrl-c. With no `dir`, it saves into a fresh folder, as the MCP server does.
stderr carries errors only.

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

## License

MIT
