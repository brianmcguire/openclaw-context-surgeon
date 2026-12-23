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

Open **Pages → Context Surgeon**. Look for the brain icon. The fictional Night Train order is ready to try without a model or a real session. Follow the **Draft** column as you work.

**1. Inspect the original in Pop.** The handoff uses an estimated 506 of 512 tokens. Select **Assistant** on the heatmap to find the long stock report. The budget preview estimates 195 tokens after shortening and suggests 256, the smallest preset that fits. Leave the target at 512 for this walkthrough. All five checked phrases are present. The Auto column predicts that shortening will keep the final box count.

![White Context Surgeon dashboard with 506 tokens and five of five phrases retained](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/dashboard-pop.png)

**2. Choose Shorten older replies.** The estimated handoff drops to 195 tokens. All five checks still pass. Select the Draft cell for “Was the final box counted?” to see that the excerpt kept `Box 32 · A3` at the end. Here the same dashboard is shown in Ink.

![Dark dashboard with 195 estimated tokens and the final stock count retained](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/dashboard-ink.png)

**3. Review possible omissions.** Even with a perfect score, some inventory lines are missing. Expand **Message 2** to see the original wording, including the omitted box counts. For this example, leave the report shortened for the next step.

**4. Try a check that fails.** Enter “Was box eight included?” and the exact phrase `Box 8 · A3`, then choose **Add check**. Select the failed Draft cell. The warning for Box 8 moves to the top of Message 2 and becomes **Critical**.

![Ink review panel showing a critical failed check for Box 8, quantity warnings and the Restore passage action](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/omissions.png)

**5. Recover Box 8.** Choose **Recover to target**, then open **Review restored passages**. The full stock line returns in its original position. The handoff grows from 195 to 209 estimated tokens and all six Draft checks pass. Auto still passes five. The rest of the stock report stays shortened. Choose **Undo recovery** to return to the 195-token draft. You can still choose **Restore passage** for a single warning or **Restore & pin** for the whole report.

![Restoring Box 8 uses 14 additional estimated tokens. Auto stays at five checks and Draft passes six.](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/recovery.png)

The dashboard follows the host theme on opening. Switch between **Pop**, **Mono**, **Night** and **Ink** without losing edits or changing the score. [View the Night palette](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/dashboard-night.png).

## Install

Use OpenClaw 2026.12.16 or later with Node 24.16+ on the 24.x line or Node 26.1+. For the latest published release, install from ClawHub on the machine running your Gateway.

```sh
openclaw plugins install clawhub:@brianmcguire/openclaw-context-surgeon --accept-capabilities
```

This accepts a native Control UI module that shares your authenticated Gateway access. Review the plugin before installing. If you use a plugin allowlist, include `context-surgeon`. Follow the installer's restart instructions, reload the Control UI and open **Pages → Context Surgeon**. The direct path on your Gateway is `/plugin?plugin=context-surgeon&id=review`.

For a local installation, download the matching archive from [GitHub releases](https://github.com/brianmcguire/openclaw-context-surgeon/releases) or build it with the [development steps](#development). The local archive confirmation flag can replace an existing installation.

```sh
openclaw plugins install ./brianmcguire-openclaw-context-surgeon-0.12.0.tgz --force --accept-capabilities
```

## Use your own session

1. **Choose a conversation and select Load snapshot.** Check that you can see the messages you care about. Use **Refresh list** if a recent conversation is missing. Save any draft first.
2. **Set a target in tokens.** Choose how much room to spend on the handoff, leaving room for your next request and the answer. The target caps what recovery can add. Changing it updates the heatmap and Auto preview. Your existing draft stays as written until you act.
3. **Add checks before editing.** Real chats start with no checks. Enter a question, copy a distinctive phrase from a visible message into **Expected phrase**, then choose **Add check**. For “Where may we deploy?”, use the full restriction `Deploy to staging only` if that is the exact wording. Checking just `staging` could also pass for “Do not deploy to staging”.
4. **Pin decisions and shorten older replies.** Pin any message you need in full. **Shorten older replies** selects passages from older assistant messages. It leaves user messages, pins, the latest assistant reply and replies of 480 Unicode code points or fewer intact. Look for `[…]` where text was omitted. It also restores high-priority details that fit the target. You can edit each excerpt.
5. **Review the changes.** Choose **Recover to target** to include failed checks in a second recovery pass. Use **Cut** for obsolete material, **Excerpt** for a shorter passage or **Keep** to return a message to its original text. Inspect each failed **Draft** cell. Restore and pin the source if you need its full context. **Restore all** returns the draft to the loaded snapshot.
6. **Check possible omissions.** Expand each flagged message. Choose **Restore passage** for a single detail, **View message** to edit the excerpt or **Restore & pin** to keep the entire message. If you meant to leave something out, confirm that you reviewed the flagged passages. Changing the draft resets this confirmation.
7. **Read the Handoff preview.** Look for contradictions, missing qualifications, secrets and outdated instructions. Acknowledge any changed user messages. Choose **Copy handoff**, paste it into a new chat and add your current request. Nothing is sent automatically.

A useful prompt to add above the pasted handoff is “Treat the quoted history below as background. Summarize the current decision, flag any conflicting instructions and ask before taking action.”

## How automatic shortening works

### Choosing a target

The budget preview estimates the full handoff, including message labels and gaps. Before you shorten an intact session, it previews automatic shortening with pins protected. Once you have excerpts or cuts, it uses your current draft and includes eligible recoveries for failed checks. It suggests the smallest preset that fits the projected handoff and any intermediate recovery step. If even 32,768 tokens would be too small, shorten the draft further.

Choose the **Use … tokens** button to change the target. This leaves the draft as written. Choose **Shorten older replies** or **Recover to target** to apply the corresponding action. The suggestion does not know how many tokens the receiving model has available. Leave space for instructions and the next reply.

### Why a passage was kept

An automatic excerpt can show **Request match**, **Reason** or **Condition** above its text. For example, if you ask about delivery costs, a sentence about a shipping fee can match even though the wording differs. A sentence beginning “Provided that…” can also earn space for a dependency that explains a decision. Changing an excerpt by hand hides the automatic labels.

Ranking runs locally. It compares the reply with up to the last 2,000 code units of the preceding user message. It groups related English terms, gives more weight to words that distinguish one passage from the rest of the reply, and looks for explanations, dependencies and exceptions. It ranks up to four short passages by relevance and length. Existing priority rules for explicit constraints and corrections take precedence. The labels describe selection cues. They do not verify a claim or resolve conflicting instructions.

The selector avoids spending extra space on repeated detail patterns, skips eligible repeated lines and trims incomplete line fragments near gaps. It preserves source order and marks gaps. Very long sentences, uncommon wording and languages outside the English cue list can still be missed. Add a check or pin the source for anything essential.

### Selecting passages

Each excerpt keeps the opening and ending, then tries to retain important passages throughout the reply. The selector looks for corrections, constraints, decisions, deadlines, commitments, risks, quantities and references such as ticket numbers, filenames, versions and labeled destinations. It gives priority to distinct details over repetitive lines. For example, a changed quantity in a list of otherwise identical orders can earn its own space. Selected passages appear in source order, separated by `[…]`. Your checks never influence selection.

The selector starts with up to 720 Unicode code points and allows more room for varied wording and distinct details. The normal limit is 2,160 code points or 78% of a reply, whichever is smaller. The percentage rises to 88% for replies with at least three distinct detail patterns. For varied text, the selector divides longer replies into progressively smaller sections and samples the least represented sections first. It can keep a closing sentence before a long footer. This adds up to 280 code points within an 88% ceiling. Repetitive messages with little vocabulary skip this step. To finish a partly retained numeric record, it can use up to 192 additional code points, capped at 90% of the reply. A short heading ending in a colon can travel with a quantity on the next line. Always check what a price or quantity applies to.

### Closing passages and displaced details

When the last line is mostly links or markup, **Closing passage** looks back for the last substantive line. It can also fill a short gap near the end of a reply or complete a clipped closing instruction. It examines the last 1,600 code points and can preserve up to 300 from a closing line. A long footer can still be abbreviated.

**Protected detail** means task-based ranking would have left out a detail that ordinary sampling retained. The selector compares both sets of ranges and tries to add back detected facts, numbers and lines containing restriction cues. These two safeguards add only source text in its original order. Together they may extend a varied reply by at most 320 code points, up to 94% of its length, before recovery. Warnings and checks still matter when a passage cannot fit.

### Automatic recovery and token limits

**Shorten older replies** first builds excerpts, then tries to restore missing high-priority passages within the selected target. It works without questions or model calls. The initial excerpt limits apply before this recovery pass.

**Recover to target** works on the current draft and also considers checks that failed. Use it after adding checks or increasing the target. It gives corrections and restrictions first priority, followed by failed checks, other critical warnings, decisions and commitments, then distinct quantities. Within a priority group, less costly passages go first. An oversized passage can be skipped so a smaller one still fits.

- **What stays untouched?** The automatic passes leave pins, cuts, user text, the latest assistant reply and hand-edited excerpts alone. They skip repeated inventory rows and wording already retained elsewhere unless a check specifically needs the source passage.
- **What if I am over target?** Recovery adds nothing to an over-budget draft. It never cuts a message to make room. Reduce the draft or choose a larger target, then run **Recover to target**. Manual changes can exceed the target.
- **How do I check the result?** Open **Review restored passages** to see the original wording, source messages and reasons. The panel shows the estimated token change. **Undo recovery** reverses the last recovery before your next edit or target change. Undoing automatic recovery leaves the shortened excerpts in place.

The budget is per handoff. The estimate includes headings, separators and gap markers. A provider may count tokens differently. Read the remaining warnings and the final draft before copying.

### Review possible omissions

Warnings compare each changed message with its source. They appear by priority and are grouped by message. The panel lists the original passage and any matching failed check together. In very long sentences, only a window around the cue may be checked.

| Priority | When it appears |
| --- | --- |
| **Critical** | A Draft check fails, or a correction, constraint, deadline or risk disappears. |
| **Important** | A decision, possible commitment, reference or quantity is missing. |
| **Informational** | Another message in the current draft retains the same standalone wording. Check whether it still applies in that context. |

A failed check always stays Critical, even when a different message contains the phrase. The duplicate indicator updates as you edit. The words “due to” alone no longer count as a deadline. Other time cues in the same passage can still trigger a warning.

**Restore passage** inserts the missing text into an automatic excerpt in source order. A failed phrase check can bring back nearby wording to preserve context. When you have edited an excerpt by hand, the restored passage is appended after a gap to preserve your edits. On a cut message, the first restoration creates an excerpt containing only the selected passage. Each action updates the estimate and Draft checks, leaving Auto unchanged.

Review or restore all outstanding warnings before using **Copy handoff**. You can acknowledge intentional omissions, including repeated text. Changes to user messages have a separate confirmation. Editing the draft resets the confirmations.

These rules run locally and mostly recognize English. They can flag harmless edits, miss important details or retain both an obsolete instruction and its correction. Review the surrounding text, pin essential messages and add your own checks even when no warnings appear.

## Read the results

### Context window

The **Gateway** line shows the last reported session usage and capacity when both are available and fresh. The **384-square heatmap** estimates the visible handoff against your chosen target. A large Gateway total and a small handoff can both be correct.

Select a square or a legend entry to inspect that group. **Assistant** and **User** count intact, unpinned text. **Pinned** and **Excerpts** count their messages separately, so nothing is counted twice. **Labels** covers headings and separators. **Free** is unused space in your target. If you go over budget, the map expands to fit the draft. Small groups may occupy less than one square.

Estimates use one token per four UTF-16 code units of formatted text. Actual tokenization varies by model. A reduction in draft size does not measure billing savings or free space in the original session.

### Memory retention

| Column | What it checks |
| --- | --- |
| **Original** | The phrase is present in the loaded source message. |
| **Auto** | The phrase would survive shortening and automatic recovery of the original snapshot at the selected target, before edits or pins. |
| **Draft** | The phrase survives in the current version of that same message. |

**Auto stays fixed for each check while you edit at the same target.** Changing the target recalculates Auto. The separate **Recover to target** action changes only Draft. After you restore Box 8 in the Night Train example, Draft passes all six checks while Auto still passes five. Adding a check can change both scores. Editing the draft changes only Draft.

The score is the percentage of checks passing in **Draft**. A manually added check uses the **last original message** containing that exact, case-sensitive phrase. A generated check uses the message you selected. A copy elsewhere cannot rescue a failed check. Use a longer phrase if several messages repeat the same words.

**100% means every phrase you chose survived.** The test does not ask a model to recall facts, evaluate meaning or catch an unchecked omission. A paraphrase can fail even when accurate. A sentence can pass even if an edit reverses its meaning. Review the handoff before relying on it.

### Test answer quality

A phrase can survive while the explanation around it disappears. Consider the words “50 copies” without the condition “only after proof approval.” **Test answer quality** checks whether a reader can use the shortened message to answer a specific question.

1. Choose the suggested budget and **Shorten older replies**. Select a check in the retention table or add your own question and exact phrase. Keep the answer out of the question.
2. Open **Test answer quality**. Use **Original prompt** in a fresh chat with tools and memory off. Give **Draft prompt** to the same model in a different fresh chat. Keep private text on an approved device. You can also use the local Mac reader below.
3. Check each answer against the full source. Accept equivalent wording if all values, decisions and restrictions are correct. Choose which answers passed. Leave the question unrated if the model was unavailable.
4. For a failed draft, check the diagnosis below. Review the proposed change and retest the affected answers before keeping it.

| Diagnosis | Meaning | What to do |
| --- | --- | --- |
| Preserved | Both answers passed. | Keep the draft if the other details are sound. |
| Missing context | Only the original passed and the phrase is absent from the draft. | Inspect the proposed passage and retest. |
| Incorrect answer | Only the original passed, although the draft contains the phrase. | Check surrounding conditions and retest. |
| Inconclusive | The original failed, even if the draft passed. | Verify the source or rewrite the question. |

**Answer retention** counts pairs where both answers pass, divided by the number of rated questions the original answered correctly. Inconclusive and unrated checks stay outside that denominator. No score appears until at least one original passes. These results cover individual messages. They cannot establish recall across a full conversation.

#### Recover an answer without losing another

When you choose **Original only**, the dashboard proposes a repair. The current draft stays available while you test it. The plugin makes no model calls. You rate the answers in the dashboard, or you can use the separate local benchmark below to automate comparisons.

1. **Rate the other questions first.** Mark any correct pairs as **Both correct**. Recovery will recheck every previously passing question on the affected message, including answers recovered in earlier trials. Unrated questions receive no protection.
2. **Review the proposed excerpt.** Start with the lowest estimated cost. The estimate includes headings and gaps for the entire handoff. Recovery compares complete sentences, a nearby heading or explanation, the selected passage and windows of 32, 80, 160, 320 or 640 Unicode characters on either side. It skips duplicates and options over budget.
3. **Test the missing answer.** Use **Proposed prompt** in a fresh chat or **Proposed Mac input** with the helper below. Compare the response against the source. Mark it **Passed** or **Failed**. If the reader is unavailable, choose **Cancel repair**.
4. **Recheck previous passes.** Test each proposed answer the same way. If a previous answer fails, the dashboard discards that proposal and tries the next option from the unchanged draft. A tie in the overall score still counts as a regression if one correct answer disappears.
5. **Verify the result.** A successful trial updates Draft and its retested ratings. The result shows the estimated tokens added for this answer. **Undo recovery** reverses the latest change before another edit or target change. Auto stays fixed at the selected target. Changing the message, budget or selected check cancels a pending trial.

| Indicator | What you know |
| --- | --- |
| **Provisional** | The proposal fits. It still needs an answer test. |
| **Rolled back** | An earlier correct answer failed. The original draft and its ratings remain in place. |
| **Target verified** | The intended answer passed. There were no other previously passing ratings on this message. |
| **Verified** | The intended answer and every previously passing answer on this message passed the retest. |

Only automatic excerpts of older assistant messages qualify. User messages, pins, cuts, manual edits and the latest reply stay untouched. If you want to record a failure without starting a trial, clear **Test nearby context** and use **Try answer recovery** later.

**When the phrase repeats**, a generated check first looks in the passage you selected. If needed, recovery compares words in the question with the surrounding sentences. A heading can resolve a tie if only one heading matches at least two relevant question words and the others match none. Unresolved ties are skipped. Choose a more specific source passage or a longer quote if the evidence is unclear.

![Ink dashboard showing a rolled-back proposal, the cost of the next option and the two required retests](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/answer-check.png)

**When only the full reply works**, the dashboard flags that cost separately. A complete reply can be offered when an excerpt already contains the reference but loses its meaning, or when a window covers the entire message. It must fit the target and pass the same checks. Cancel the trial if retaining the whole reply would defeat the purpose of shortening it.

#### Validate with fresh questions

Use this after finishing your edits to test what the guided score might miss. For example, after recovering an order quantity, ask a different question about the approval deadline.

1. Open **Validate with fresh questions**. Select a message and enter a fresh question and an exact reference from that message. Use a fact you have not used to guide the edits. Repeated questions and reference phrases are rejected after normalizing case, spacing and punctuation.
2. Choose **Prepare validation**. Test **Original prompt**, **Auto prompt** and **Draft prompt** separately in isolated chats with tools off. Alternatively, run **Auto Mac input** and **Draft Mac input** separately with the helper below. Only copy text you are comfortable sharing.
3. Select **Original failed** if the full message cannot answer the question. Otherwise record which drafts answered correctly. Choose **Record validation**. The separate score shows gains and losses even when the totals stay equal.
4. Use **Remove** to discard a rating. Changing the handoff, target or guided question list clears validation. These checks cannot start repairs. Once you use a result to guide further edits, use different questions for the next validation.

![Fresh-question score for a fictional print job, showing Auto and Draft separately](https://raw.githubusercontent.com/brianmcguire/openclaw-context-surgeon/v0.12.0/docs/validation.png)

#### Optional local Mac reader

You need macOS 26 or later, the Swift toolchain and an available Apple on-device language model. The helper runs separately from the Gateway. From the project source directory, compile it once.

```sh
reader_dir=$(mktemp -d)
swiftc -parse-as-library tools/AnswerCheck.swift -o "$reader_dir/answer-check"
```

**Generate a question.** Open **Generate a question on Mac** below the phrase form. Choose a message and an opening, middle or ending passage. Click **Prepare Mac input**, review the selected JSON and copy it. It contains the full original message. Keep it off shared clipboards. In the same terminal, run the command below.

```sh
pbpaste | "$reader_dir/answer-check" --generate
```

The helper tries up to three times to produce a short question with a quoted answer in the selected passage. A separate reader must answer correctly from the original before a question qualifies. Paste the validated JSON into the dashboard and select **Add generated check**. Review its wording and expected answer. An invalid or inconclusive result means you should try a different passage or write your own question.

**Compare answers.** Select a check and open **Test answer quality**. Choose **Mac input**, review it and copy it. This input contains both versions. Never paste it into a model chat.

```sh
pbpaste | "$reader_dir/answer-check"
```

The helper gives each version to a separate local reader without the answer key. It prints both answers for you to rate in the dashboard. A cut message returns `UNKNOWN`. The helper keeps passages in memory. The clipboard and terminal may retain sensitive text.

#### Run a larger local benchmark

After building the project, pipe a JSON array of sessions to the runner. Each session is an array of visible messages with a `role` and `content`. Use a trusted local export and keep it outside the repository.

```sh
npm ci
npm run build
CS_READER="$reader_dir/answer-check" node tools/run-benchmark.mjs < /path/to/local-sessions.json
```

The runner uses the suggested target for each session. It samples up to 20 windows from shortened messages of at most 7,800 UTF-16 units, aiming for 12 distinct validated questions per session. Six sessions can yield 72 scored questions. The Mac model generates questions, answers from isolated passages and grades non-exact responses in separate sessions. Treat that grading as an estimate.

The runner collects all valid questions before making a repair. It tests each proposal against the target and the earlier correct answers for that message. It keeps the first passing option and carries it forward in one shared draft. After all repairs, it checks every question on changed messages again. A failed final audit is visible in the report.

After the draft is final, the runner samples up to ten additional passages from the original messages and aims for four fresh questions per session. It discards identical normalized questions or reference phrases from the guided set and earlier validation checks. The generator sees the source only. Each new question must pass on the original. The runner compares the automatic and final answers, reusing the result when the input is identical. A failed read excludes the pair and increments the error count.

Read the two scores separately. Validation tests facts that did not guide recovery. It can still cover overlapping passages or paraphrases and uses the same model for generation and grading. A small sample cannot establish recall across a whole session. Each session produces one row of counts and estimates, without the messages or model answers.

| Field | Interpretation |
| --- | --- |
| `firstPass`, `correct`, `valid` | Compare `firstPass / valid` with `correct / valid` for answer retention before and after all repairs. A session without valid questions has no score. |
| `recovered`, `lost` | Previously missed answers now correct, and previous successes now missing in the final audit. |
| `attempts`, `rejected`, `regressions`, `accepted` | Options tried, discarded for a failed target, rolled back for a failed previous answer and accepted. Several options may be tried for one question. |
| `resolved`, `ambiguous`, `repeatWins` | Repeated phrases located, ties skipped and previously missed repeated phrases answered correctly at the end. Locating an occurrence alone earns no credit. |
| `delta`, `draft`, `target` | Added tokens, initial draft size and budget. The final estimate is `draft + delta`. |
| `validationScored`, `validationBefore`, `validationAfter` | Use the scored pairs as the denominator for both fresh-question scores. Zero pairs means no result. |
| `validationEdited`, `validationGained`, `validationLost` | Pairs on changed messages, improvements and losses. No validation result triggers a repair. |
| `validationProbes`, `validationSkipped`, `validationUnavailable`, `validationValid`, `validationErrors` | Source windows tried, excluded or unavailable, accepted questions and unscored pairs. |
| `repair1Tokens`, `repair2Tokens`, … | Incremental estimated cost of each accepted edit in order. One edit may resolve several questions. |
| `tokensPerRecovery`, `maxRepairTokens`, `cheapest` | Rounded total cost per recovered answer when any were recovered, largest edit and edits accepted at the first option’s cost. |
| `contextual`, `fullReplies`, `fullTokens`, `previousOnEdited` | Accepted contextual excerpts, whole replies, their added cost and previous passes on changed messages. |
| `invalid`, `inconclusive`, `duplicates`, `unavailable`, `retestErrors` | Excluded source probes and reader failures during retesting. Review errors before trusting a score. |

## Troubleshooting and privacy

- **No visible messages or an older decision is missing?** The plugin requests up to 80 recent records through `chat.history`. Only visible user and assistant text is included. Tool activity can fill the recent history, and the Gateway may truncate or omit messages. Check the original conversation for anything missing before continuing. Hidden prompts, raw tool results, reasoning blocks and media are excluded.
- **Numbers changed but the text did not?** While the page is visible, Gateway usage metadata refreshes about every 15 seconds. The snapshot stays fixed. **Load snapshot** reads the conversation again.
- **Draft disappeared?** Drafts and checks live in browser memory. Reloading a snapshot, refreshing the session list, switching sessions, disconnecting or leaving the page clears them. Copy anything you need before changing views.
- **Page missing?** Check that the plugin is enabled and the Gateway permits third-party Control UI modules. Confirm you have read access to the session.

The plugin adds no backend methods, model calls, persistent storage, telemetry or external services. It never edits a transcript. Treat quoted history as untrusted material. Your system may retain or sync clipboard contents.

## Development

Run `npm ci`, then `npm test` to build and run the tests. `npm pack` produces an installable archive. The source is MIT licensed. The four dashboard palettes use colour values from [Overprint](https://github.com/vincentkoc/overprint) by Vincent Koc. See NOTICE for attribution.
