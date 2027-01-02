---
title: How it works
description: The path of a file from the phone to the computer, WebRTC and the relay, encryption, who can send, and the options.
---

# How it works

## The path of a file

<!-- steps -->

### The computer opens a session

`agent-inject` makes a new key and a new secret, and connects to a relay. The link
and the QR code carry the secret and the way to reach the computer.

### The phone finds the computer

The page reads the link and reaches the computer through the relay that the link
names. The two ends use it to set up WebRTC.

### The file goes over WebRTC

The page opens a new connection on the WebRTC data channel. The files go over it,
from the phone to the computer.

### The computer saves it

The bytes go to a hidden `.part` file in the target directory. The file gets its
name when all of it is there. An upload that stops halfway leaves nothing.

<!-- /steps -->

## WebRTC and the relay

WebRTC is the first choice. If it cannot connect, the files go over the relay. In
both cases no server keeps a copy.

The computer asks a public STUN server for its address, as WebRTC needs it to
connect across networks.

## Encryption

Every connection is QUIC with TLS 1.3, between the phone and the computer. This is
true over the relay too: it passes on encrypted bytes, and it has no key to read
them.

## Who can send

The link is the permission. It carries a random secret, and the computer checks it
for each file. A wrong secret is refused.

The secret is after the `#` of the link. A browser never sends that part to a web
server, so the server that gives out the page does not see it.

Anyone who has the link can send files into the session, and can end it with
**Done**. The link stops working when the session ends.

> [!WARNING]
> The code of a session that starts on the web page can do more. Anyone who has it
> can also receive the files.

## Where the files are kept

With no directory, each session saves into a fresh folder,
`/tmp/agent-inject/<session-id>/`. The session id is the start time in UTC and 4
random hex digits, for example `2026-10-02T23-21-26-51d3`. The MCP server always
does this. The files stay there after the session, so copy the ones that you want
to keep.

agent-inject never overwrites a file. If the name exists, the new file gets a
suffix: `a-2.jpg`. A name from the phone cannot leave the directory.

## The command

```sh
agent-inject [OPTIONS] [DIR]
```

`DIR` is the directory for the files. It is created if it is missing.

| Option | Effect |
|---|---|
| `--output human` | Text for a person. This is the default. |
| `--output json` | One JSON object per line, for a script or an agent. |
| `--no-qr` | Do not print the QR code. |
| `--transport webrtc,relay` | The paths that can carry the files. Name one to switch the other off. |
| `--lookup relay` | How the phone finds the session. `relay` is the only value. |
| `--relay <url>[,<url>]` | The relays to use, in order, instead of the default list. Each URL must use `https`. |

`--transport`, `--lookup` and `--relay` are for debugging.

### JSON output

The first line has the link, the QR code and the directory. Each saved file is one
line. After **Done**, the last line has every file, and the command exits with 0.
After ctrl-c there is no `done` line.

```json
{"url": "…", "qr": "…", "dir": "…"}
{"path": "…"}
{"done": {"dir": "…", "files": ["…"]}}
```

### Environment

| Variable | Effect |
|---|---|
| `AGENT_INJECT_DIR` | The folder for the session folders, instead of `/tmp/agent-inject`. |
| `AGENT_INJECT_WEB_ORIGIN` | The origin of the web page in the link, instead of `https://agent-inject.com`. |

They work for the MCP server too.
