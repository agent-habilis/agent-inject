---
title: Getting started
description: Install agent-inject, add its MCP server to your agent, and send the first photo from your phone.
---

# Getting started

From nothing to a photo that your agent can read.

## Send a first photo

<!-- steps -->

### Install the binary

Cargo builds it from the source and puts it in `~/.cargo/bin`.

```sh
cargo install --git https://github.com/agent-habilis/agent-inject agent-inject
```

### Add the MCP server

This is the command for Claude Code. [Agent apps](/docs/agent-apps) has the setup
of the other clients.

```sh
claude mcp add --scope user agent-inject -- ~/.cargo/bin/agent-inject mcp
```

Then start a new session of the agent.

### Ask your agent

Tell the agent that you want to send it something from your phone. It opens a
session, and shows a link and a QR code.

```text
I want to send you a photo from my phone.
```

### Scan the code

Scan the QR code with the phone. The page opens in the browser and connects to
your computer.

### Add photos and files

**Add files** picks photos or any other file. **Open camera** takes many photos in
a row. Each one uploads as soon as you add it or take it.

### Press Done

Press **Done** when everything is sent. The session ends, and the agent gets the
path of each file.

<!-- /steps -->

> [!WARNING]
> Anyone who has the link can send files into the session until it ends. Keep
> the link and the QR code to yourself.

## Without an agent

Run the command with the directory for the files. It prints a link and a QR
code.

```sh
agent-inject ~/inbox
```

Each saved file prints as one absolute path. Press **Done** on the phone to end
the session, or ctrl-c on the computer. With no directory, each session saves into a
fresh folder: see [Where the files are kept](/docs/how-it-works#where-the-files-are-kept).
