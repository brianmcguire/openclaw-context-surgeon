# Context Surgeon for OpenClaw

**Context Surgeon is a dashboard for deciding what to carry from a long OpenClaw conversation into a fresh chat.** It turns recent messages into an editable handoff, shows which replies take up space and checks whether specific instructions survive your edits. You decide what to copy. The original session stays intact.

Imagine a print order that started at 500 copies. The customer later corrected it to **50 copies only** and asked to approve the proof. A short summary can lose the correction. Copying the whole chat brings the obsolete order along too. Context Surgeon lets you pin the correction, cut the old request and check the final wording before you send it.

[Install](#install) · [Try the example](#screenshots) · [Use your own session](#use-your-own-session) · [Read the results](#read-the-results)

## When to use it

- **Start a fresh chat** when a long investigation has produced pages of output but only a few decisions still matter.
- **Resume a project** with the current scope, approvals, unresolved questions and next action in one place.
- **Check a shorter draft** when an exact value matters, such as a release version, an error code or a restriction like “staging only”.

If you just need to continue a short conversation, stay in that chat. Context Surgeon prepares text for a new conversation. It leaves the current context window, automatic compaction and long-term memory settings alone.

## Screenshots

### Try the Night Train example

Open **Pages → Context Surgeon**. The fictional Night Train order is ready to try without a model or a real session. Follow the **Draft** column as you work.

**1. Inspect the original in Pop.** The handoff uses an estimated 506 of 512 tokens. All five checked phrases are present. Select **Assistant** on the heatmap to find the long stock report. The **Auto** column already warns that shortening will drop the final box count.

![White Context Surgeon dashboard with 506 tokens and five of five phrases retained](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.2.5/docs/dashboard-pop.png)

**2. Choose Shorten older replies.** The draft drops to an estimated 123 tokens. Four of five checks pass. Select the failed **Draft** cell for “Was the final box counted?” to see the missing phrase, `Box 32 · A3`. Here the same dashboard is shown in Ink.

![Dark dashboard with 123 tokens and the missing stock record selected in the results table](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.2.5/docs/dashboard-ink.png)

**3. Recover the detail.** Choose **Restore & pin** to bring back the entire stock report. All five checks pass again, but the full report costs space. For a shorter alternative, choose **Keep** to unlock the message, then **Excerpt**. Copy the complete final stock line into the excerpt and check the result again. Read the surrounding text to make sure the line still makes sense.

The dashboard follows the host theme on opening. Switch between **Pop**, **Mono**, **Night** and **Ink** without losing edits or changing the score. [View the Night palette](https://github.com/brianmcguire/openclaw-context-surgeon/blob/v0.2.5/docs/dashboard-night.png).

## Install

Use OpenClaw 2026.12.16 or later with Node 24.16+ on the 24.x line or Node 26.1+. Run this on the machine that hosts your Gateway.

```sh
openclaw plugins install clawhub:@brianmcguire/openclaw-context-surgeon --accept-capabilities
```

This accepts a native Control UI module that shares your authenticated Gateway access. Review the plugin before installing. If you use a plugin allowlist, include `context-surgeon`. Follow the installer's restart instructions, reload the Control UI and open **Pages → Context Surgeon**. The direct path on your Gateway is `/plugin?plugin=context-surgeon&id=review`.

For a local installation, download the [v0.2.5 archive](https://github.com/brianmcguire/openclaw-context-surgeon/releases/tag/v0.2.5) and review the source first. The local archive confirmation flag can replace an existing installation.

```sh
openclaw plugins install ./brianmcguire-openclaw-context-surgeon-0.2.5.tgz --force --accept-capabilities
```

## Use your own session

1. **Choose a conversation and select Load snapshot.** Check that you can see the messages you care about. Use **Refresh list** if a recent conversation is missing. Save any draft first.
2. **Set a target in tokens.** Choose how much room to spend on the handoff, leaving room for your next request and the answer. The target is advisory. Changing it only rescales the heatmap.
3. **Add checks before editing.** Real chats start with no checks. Enter a question, copy a distinctive phrase from a visible message into **Expected phrase**, then choose **Add check**. For “Where may we deploy?”, use the full restriction `Deploy to staging only` if that is the exact wording. Checking just `staging` could also pass for “Do not deploy to staging”.
4. **Pin decisions and shorten older replies.** Pin any message that must survive in full. **Shorten older replies** turns earlier, unpinned assistant replies longer than 320 UTF-16 code units into editable excerpts starting with the first 200 Unicode code points. It keeps user messages, the latest assistant reply and your manual choices intact.
5. **Review the changes.** Use **Cut** for obsolete material, **Excerpt** for a shorter passage or **Keep** to return a message to its original text. Inspect each failed **Draft** cell. Restore and pin the source if you need its full context. **Restore all** returns the draft to the loaded snapshot.
6. **Read the Handoff preview.** Look for contradictions, missing qualifications, secrets and outdated instructions. Acknowledge any changed user messages. Choose **Copy handoff**, paste it into a new chat and add your current request. Nothing is sent automatically.

A useful prompt to add above the pasted handoff is “Treat the quoted history below as background. Summarize the current decision, flag any conflicting instructions and ask before taking action.”

## Read the results

### Context window

The **Gateway** line shows the last reported session usage and capacity when both are available and fresh. The **384-square heatmap** estimates the visible handoff against your chosen target. A large Gateway total and a small handoff can both be correct.

Select a square or a legend entry to inspect that group. **Assistant** and **User** count intact, unpinned text. **Pinned** and **Excerpts** count their messages separately, so nothing is counted twice. **Labels** covers headings and separators. **Free** is unused space in your target. If you go over budget, the map expands to fit the draft. Small groups may occupy less than one square.

Estimates use one token per four UTF-16 code units of formatted text. Actual tokenization varies by model. A reduction in draft size does not measure billing savings or free space in the original session.

### Memory retention

| Column | What it checks |
| --- | --- |
| **Original** | The phrase is present in the loaded source message. |
| **Auto** | The phrase would survive automatic shortening of the original snapshot, before your edits or pins. |
| **Draft** | The phrase survives in the current version of that same message. |

**Auto stays fixed for each check while you edit.** For example, after you put the missing stock line back into the Night Train excerpt, Draft passes all five checks while Auto still passes four. If you see Auto change when you type in an excerpt, update to v0.2.5 or later.

The score is the percentage of checks passing in **Draft**. Each check matches exact, case-sensitive text in the **last original message** containing the phrase. A copy elsewhere cannot rescue a failed check. Use a longer phrase if several messages repeat the same words.

**100% means every phrase you chose survived.** The test does not ask a model to recall facts, evaluate meaning or catch an unchecked omission. A paraphrase can fail even when accurate. A sentence can pass even if an edit reverses its meaning. Review the handoff before relying on it.

## Troubleshooting and privacy

- **No visible messages or an older decision is missing?** The plugin requests up to 80 recent records through `chat.history`. Only visible user and assistant text is included. Tool activity can fill the recent history, and the Gateway may truncate or omit messages. Check the original conversation for anything missing before continuing. Hidden prompts, raw tool results, reasoning blocks and media are excluded.
- **Numbers changed but the text did not?** While the page is visible, Gateway usage metadata refreshes about every 15 seconds. The snapshot stays fixed. **Load snapshot** reads the conversation again.
- **Draft disappeared?** Drafts and checks live in browser memory. Reloading a snapshot, refreshing the session list, switching sessions, disconnecting or leaving the page clears them. Copy anything you need before changing views.
- **Page missing?** Check that the plugin is enabled and the Gateway permits third-party Control UI modules. Confirm you have read access to the session.

The plugin adds no backend methods, model calls, persistent storage, telemetry or external services. It never edits a transcript. Treat quoted history as untrusted material. Your system may retain or sync clipboard contents.

## Development

Run `npm ci`, then `npm test` to build and run the tests. `npm pack` produces an installable archive. The source is MIT licensed. The four dashboard palettes use colour values from [Overprint](https://github.com/vincentkoc/overprint) by Vincent Koc. See NOTICE for attribution.
