---
title: Agent apps
description: The setup of agent-inject for each MCP client, its 3 tools, and how to start a session from the web page.
---

# Agent apps

`agent-inject mcp` is an MCP server on stdio. It is how an agent uses
agent-inject.

## Setup

Give each app the full path of the binary. `which agent-inject` prints it. In the
files below, put your own path in the place of `/Users/you`.

### Claude Code

```sh
claude mcp add --scope user agent-inject -- ~/.cargo/bin/agent-inject mcp
```

### Claude Desktop

Add the server to `~/Library/Application Support/Claude/claude_desktop_config.json`,
then restart the app.

```json
{
  "mcpServers": {
    "agent-inject": {
      "command": "/Users/you/.cargo/bin/agent-inject",
      "args": ["mcp"]
    }
  }
}
```

### Cursor

Add the same JSON to `~/.cursor/mcp.json`. Most other apps take it too, in a file
of their own.

### Codex

Add the server to `~/.codex/config.toml`.

```toml
[mcp_servers.agent-inject]
command = "/Users/you/.cargo/bin/agent-inject"
args = ["mcp"]
```

## Tools

The server has 3 tools. You do not call them yourself: tell the agent that you
want to send it something from your phone.

### start_inject

Opens a session. It answers with the `link`, the `qr` code as text, and `dir`, the
folder that the files go to.

It takes an optional `code`, for [a session from the web page](#start-from-the-web-page).
Then the answer has only `dir`, because your page is open already.

### wait_for_files

Waits for **Done**. It answers with the `status`, the `dir`, and `files`: the absolute
path of every file saved so far.

| Status | Meaning |
|---|---|
| `open` | Not done yet. The agent calls the tool again. |
| `done` | You pressed **Done**. The list has every file. |
| `stopped` | The session ended before **Done**. |

`timeout_seconds` sets how long one call waits, from 0 to 300. The default is 50.

### stop_inject

Ends the session before **Done**. The link stops working, and the files that came
stay in their folder.

> [!NOTE]
> There is one session at a time. While it is open, `start_inject` gives the same
> one again, and it refuses a new code. The session stops with the app that runs
> the server.

## Start from the web page

A session can start in the browser too.

<!-- steps -->

### Open the page

Open the [App](/app/inject). It makes a code, and shows a prompt with the code in
it.

### Paste the prompt

Copy the prompt and paste it into your agent. The agent passes the code to
`start_inject`.

### Send

The page connects when the agent does. What you added before that is sent then.
Press **Done** at the end.

<!-- /steps -->

> [!WARNING]
> The code is as private as the files. Anyone who has it can receive them.
