---
title: What is agent-inject
description: Send photos and files from a phone to an AI agent, peer to peer. What it does, for whom, and what it needs.
---

# What is agent-inject

agent-inject sends photos and files from a phone to a directory on your
computer. The agent on the computer reads the files from that directory.

The phone needs no app. It opens a web page. The files go peer to peer, over a
WebRTC data channel, directly to the computer. There is no account to create.

## For whom

agent-inject is for work with an agent when the thing it must see is on your
phone, or in front of it: a photo, a screenshot, a scan, a PDF, a whiteboard,
a piece of hardware.

The agent uses it through an MCP server. It opens a session, shows you a QR
code, and gets the path of each file when you press **Done**. You can also run
the command yourself, with no agent.

## What it needs

- **On the computer:** the `agent-inject` binary. To build it, you need Rust.
- **For an agent:** an app that takes MCP servers on stdio, such as Claude Code,
  Claude Desktop, Cursor or Codex.
- **On the phone:** a browser. The live camera needs your permission.
- **On both:** an internet connection. The two ends find each other through a
  relay.

> [!NOTE]
> A session receives only. The phone sends files to the computer, and it cannot
> read a file there.

## Where to go next

[Getting started](/docs/getting-started) goes from the install to the first
photo. [Agent apps](/docs/agent-apps) has the setup of each client and the
tools. [How it works](/docs/how-it-works) follows a file on its way, and lists
the options of the command.
