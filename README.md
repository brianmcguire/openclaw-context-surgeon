# Context Surgeon for OpenClaw

Take a long chat into a fresh session without losing the correction buried halfway through it. Select a conversation, shorten older replies, pin the instructions that matter and copy the reviewed handoff.

## Screenshots

**Before shortening · Pop**

The Night Train handoff uses an estimated 506 of 512 tokens. All five phrases are present.

![White Context Surgeon dashboard with 506 tokens and five of five phrases retained](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.2.3/docs/dashboard-pop.png)

**After shortening · Ink**

The draft uses an estimated 123 tokens. The stock report lost its final box count. Select the failed Draft result and choose **Restore & pin** to bring back the source message.

![Dark dashboard with 123 tokens and the missing stock record selected in the results table](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.2.3/docs/dashboard-ink.png)

[View the Night palette](https://github.com/brianmcguire/openclaw-context-surgeon/blob/v0.2.3/docs/dashboard-night.png)

## Install

Use OpenClaw 2026.12.16 or later on Node 24.16+ (24.x) or 26.1+.

Install the plugin from ClawHub on the machine running the Gateway.

```sh
openclaw plugins install clawhub:@brianmcguire/openclaw-context-surgeon --accept-capabilities
```

This accepts the native Control UI module, which shares your authenticated Gateway access. If you use a plugin allowlist, include `context-surgeon`. Follow the installer's restart instructions and reload the Control UI. Open **Pages → Context Surgeon** or visit `/plugin?plugin=context-surgeon&id=review` on that Gateway. If the page is missing, check that the plugin is enabled and the Gateway permits third-party Control UI modules.

For a local installation, download the [v0.2.3 archive](https://github.com/brianmcguire/openclaw-context-surgeon/releases/tag/v0.2.3) and review the source first. The local archive confirmation flag can replace an existing installation.

```sh
openclaw plugins install ./brianmcguire-openclaw-context-surgeon-0.2.3.tgz --force --accept-capabilities
```

## Dashboard

Open **Context Surgeon** in Pages. The dashboard follows the host colour scheme on opening. Choose Pop, Mono, Night or Ink to switch palettes for this view. Switching colours preserves your draft and selected result.

The 384 squares show estimated token use in the visible handoff relative to its target. If the draft exceeds the target, the map expands to fit the draft. Select a colour or its label to find the largest messages in that group. Each token is counted once. Pinned messages and excerpts have their own groups. Labels cover handoff formatting. Small groups may occupy less than a square.

For a loaded session, the dashboard refreshes Gateway usage metadata about every 15 seconds while visible. This leaves the reviewed snapshot unchanged. **Load snapshot** reads the chat again and resets your local edits. The example works without a model.

## Test memory retention

**Night Train** includes five questions. Choose **Shorten older replies** to lose the last stock record. In **Memory retention**, select the missing Draft result, then **Restore & pin**. That restores the complete source message. Compare the new draft size with the original.

For a real session, load a snapshot, enter a question and copy an exact phrase from the original text into **Expected phrase**. Choose **Add check**. Each check uses the last original message containing that phrase and looks for the same case-sensitive text in the draft of that message. It does not call a model or detect misleading changes in surrounding text. Remove checks with the × button. Switching sessions clears them.

**Context window** shows the Gateway's last reported total and capacity when a fresh pair is available. The heatmap covers visible text only. In the results table, Original shows the unedited snapshot, Auto previews shortening the original replies and Draft reflects your edits. Choose a message in the selected group to inspect it. Hidden content cannot be inferred from these estimates.

## Try a handoff

1. Start with the included Night Train example. Pin the correction from 500 to 50 copies.
2. Choose **Shorten older replies**. This replaces long earlier assistant replies with editable excerpts. Pinned messages, user messages and the latest assistant reply stay intact.
3. Cut the obsolete order. Check the warning and read the preview. Choose **Keep** to unlock a pin or restore a cut. **Restore all** resets the draft.
4. Acknowledge any changed user messages. Choose **Copy handoff** and paste into a new chat yourself. Treat quoted history as untrusted material. Check for secrets, misleading instructions and missing context before sending.

For your own work, pick a session from the Control UI roster and choose **Load snapshot**. Refresh the list if needed. Loading, switching, refreshing, disconnecting or leaving the page clears your draft.

## What the numbers mean

The plugin asks for up to 80 recent messages via `chat.history` and uses visible user and assistant text only. The Gateway may truncate or omit messages. Hidden prompts, raw tool results, reasoning blocks and media are excluded. Counts estimate the formatted handoff at one token per four UTF-16 code units. Actual tokenization varies. The selected target is advisory.

An excerpt starts with the first 200 Unicode code points. Edit it yourself to preserve details. The plugin flags every cut or changed user message. It cannot verify that the remaining text preserves meaning.

## Privacy and scope

The draft lives in browser memory. The plugin adds no backend methods, storage, model calls, telemetry or external services. It never edits a transcript, replaces the context engine, changes auto-compaction or sends a message. Clipboard contents may be retained or synced by your system.

## Development

Run `npm ci`, then `npm test` to build and run the tests. `npm pack` produces an installable archive. The source is MIT licensed. The four dashboard palettes use colour values from [Overprint](https://github.com/vincentkoc/overprint) by Vincent Koc. See NOTICE for attribution.
