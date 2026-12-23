import { recoverAnswer } from "./answer.js";
import { recover, suggestTarget, targets } from "./recovery.js";
import { defineControlUiPlugin } from "openclaw/plugin-sdk/control-ui";
import {
  estimate,
  readParts,
  review,
  trim,
  type Mode,
  type Part,
} from "./plan.js";
import {
  warningsFor,
  restorePassage,
  levels,
  type Warning,
} from "./passages.js";
import { inspection } from "./inspection.js";
import "./control-ui.css";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text: string, click: () => void) {
  const node = el("button", text);
  node.type = "button";
  node.onclick = click;
  return node;
}
const number = (n: number) => n.toLocaleString("en-US");
const sample = [
  {
    role: "user",
    content: "Prepare a print order for 500 copies of Night Train.",
  },
  {
    role: "assistant",
    content:
      "The paper supplier returned the following stock records.\n" +
      Array.from(
        { length: 32 },
        (_, i) =>
          "Box " + (i + 1) + " · A3 uncoated, 120 gsm · 250 sheets in stock.",
      ).join("\n"),
  },
  {
    role: "user",
    content:
      "Correction: 50 copies only. Do not print until I approve the proof.",
  },
  {
    role: "assistant",
    content: "I’ll prepare the revised proof and wait for approval.",
  },
];

export default defineControlUiPlugin({
  id: "context-surgeon",
  activate(host) {
    const page = host.ui.registerPage({
      id: "review",
      label: "Context Surgeon",
      mount(container, ctx) {
        let generation = 0;
        let parts: Part[] = [];
        let saved: Part[] = [];
        let connected = ctx.host.connection.connected;
        const root = el("section");
        root.className = "cs-review";
        const themes = el("div");
        themes.className = "cs-themes";
        themes.setAttribute("role", "group");
        themes.setAttribute("aria-label", "Colour mode");
        const mode = window.matchMedia("(prefers-color-scheme: dark)");
        let manual = false;
        function paint(name: string) {
          root.dataset.colour = name;
          for (const b of Array.from(themes.children))
            b.setAttribute("aria-pressed", String(b.textContent === name));
        }
        function follow() {
          if (manual) return;
          const theme = document.documentElement.dataset.theme;
          paint(
            theme === "dark" || (theme !== "light" && mode.matches)
              ? "Ink"
              : "Pop",
          );
        }
        for (const name of ["Pop", "Mono", "Night", "Ink"]) {
          const choice = button(name, () => {
            manual = true;
            paint(name);
          });
          choice.prepend(el("i"));
          themes.append(choice);
        }
        const titleRow = el("div");
        titleRow.className = "cs-title";
        titleRow.append(el("h1", "Context Surgeon"), themes);
        follow();
        mode.addEventListener("change", follow);
        const themeObserver = new MutationObserver(follow);
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-theme"],
        });
        const source = el("select");
        source.setAttribute("aria-label", "Source session");
        const status = el("p");
        status.setAttribute("role", "status");
        const header = el("header");
        const tools = el("div");
        const workspace = el("div");
        workspace.className = "cs-work";
        const list = el("div");
        const aside = el("aside");
        function go(i: number) {
          const row = list.children.item(i) as HTMLElement | null;
          row?.focus();
        }
        const lab = inspection(
          (i) => {
            parts[i].mode = "pin";
            render();
            go(i);
          },
          go,
          refreshReview,
          (check) => {
            const item = warningsFor(parts, review(parts).omissions, [
              check,
            ]).find((w) => w.kinds.includes("Failed check"));
            if (item) recoverItem(item);
          },
          (check) => {
            const result = recoverAnswer(
              parts,
              check,
              "Original only",
              Number(budget.value),
            );
            if (result.changed) {
              const snapshot = parts.map((p) => ({ ...p }));
              parts = result.parts;
              render();
              beforeRecovery = snapshot;
              recovery.hidden = undo.hidden = false;
              restoredList.hidden = true;
              summary.textContent =
                "Answer recovery · Message " +
                (check.index + 1) +
                " · " +
                number(result.before) +
                " → " +
                number(result.after) +
                " est. tokens";
              explanation.textContent = result.reason;
            }
            return result.reason;
          },
        );
        const total = el("strong");
        const meter = el("meter");
        meter.setAttribute("aria-label", "Estimated tokens against target");
        const budget = el("select");
        for (const n of targets) budget.add(new Option(number(n), String(n)));
        budget.value = "512";
        const target = el("label", "Target in tokens ");
        target.append(budget);
        const advice = el("section");
        advice.className = "cs-advice";
        advice.setAttribute("aria-label", "Budget recommendation");
        const projection = el("span");
        const applyTarget = button("", () => {
          budget.value = applyTarget.value;
          update();
          budget.focus();
        });
        advice.append(projection, applyTarget);
        function advise() {
          advice.hidden = !parts.length;
          if (!parts.length) return false;
          const plan = suggestTarget(parts, lab.missingChecks());
          const n = plan.suggested;
          const cost = plan.passages
            ? " including " +
              number(plan.passages) +
              (plan.passages === 1 ? " passage" : " passages") +
              " (" +
              (plan.added >= 0 ? "+" : "") +
              number(plan.added) +
              ")"
            : "";
          projection.textContent =
            (plan.shortening
              ? "After shortening"
              : plan.passages
                ? "After recovery"
                : "Current draft") +
            " · " +
            number(plan.estimate) +
            " est. tokens" +
            cost +
            ". " +
            (!n
              ? "Exceeds the largest target. Shorten the draft first."
              : n === Number(budget.value)
                ? "Suggested target selected."
                : "Suggested target · " + number(n) + ".");
          applyTarget.hidden = !n || n === Number(budget.value);
          applyTarget.value = n ? String(n) : "";
          applyTarget.textContent = n ? "Use " + number(n) + " tokens" : "";
          applyTarget.title =
            "Change the target only. Your draft stays unchanged.";
          return !plan.shortening && plan.passages > 0;
        }
        const risk = el("p");
        risk.setAttribute("role", "status");
        const preview = el("textarea");
        preview.readOnly = true;
        preview.setAttribute("aria-label", "Handoff preview");
        const feedback = el("p");
        feedback.setAttribute("role", "status");
        const warnings = el("section");
        warnings.className = "cs-omissions";
        warnings.setAttribute("aria-label", "Review possible omissions");
        const notice = el("strong");
        notice.setAttribute("role", "status");
        const details = el("div");
        const acknowledge = el("input");
        acknowledge.type = "checkbox";
        const consent = el("label", " I reviewed the flagged passages.");
        consent.prepend(acknowledge);
        const flag = button("", () => {
          warnings.scrollIntoView({ block: "center" });
          warnings.focus();
        });
        flag.className = "cs-jump";
        warnings.tabIndex = -1;
        warnings.append(
          notice,
          el(
            "small",
            "Restore a passage or pin the whole message. Review any remaining flags before copying.",
          ),
          details,
        );
        const breakdown = el("div");
        breakdown.className = "cs-tiers";
        warnings.insertBefore(breakdown, details);
        const restored = el("small");
        restored.setAttribute("role", "status");
        warnings.insertBefore(restored, details);
        function recoverItem(item: Warning) {
          const index = item.index;
          const before = estimate(preview.value);
          parts[index] = restorePassage(parts[index], item.passage);
          render();
          const delta = estimate(preview.value) - before;
          const note =
            "Restored passage in message " +
            (index + 1) +
            " · " +
            (delta > 0 ? "+" : "") +
            number(delta) +
            " est. tokens";
          if (warnings.hidden) {
            feedback.textContent = note;
            go(index);
          } else {
            restored.textContent = note;
            const next = details.querySelector<HTMLDetailsElement>(
              'details[data-message="' + (index + 1) + '"]',
            );
            if (next) {
              next.open = true;
              next.querySelector("summary")?.focus();
            } else warnings.focus();
          }
        }
        function showOmissions(items: Warning[]) {
          warnings.hidden = flag.hidden = consent.hidden = !items.length;
          acknowledge.checked = false;
          details.replaceChildren();
          breakdown.replaceChildren();
          restored.textContent = "";
          for (const level of levels) {
            const count = items.filter((i) => i.severity === level).length;
            if (!count) continue;
            const badge = el("span", level + " " + number(count));
            badge.dataset.severity = level;
            breakdown.append(badge);
          }
          if (!items.length) {
            notice.textContent = "";
            return;
          }
          const grouped = new Map<number, typeof items>();
          for (const item of items) {
            if (!grouped.has(item.index)) grouped.set(item.index, []);
            grouped.get(item.index)!.push(item);
          }
          const count =
            items.length === 1
              ? "1 possible omission"
              : number(items.length) + " possible omissions";
          notice.textContent =
            count +
            " in " +
            grouped.size +
            (grouped.size === 1 ? " message" : " messages");
          flag.textContent = "Review " + count;
          for (const [index, group] of grouped) {
            const fold = el("details");
            const categories = [
              ...new Set(group.flatMap((item) => item.kinds)),
            ];
            const summary = el(
              "summary",
              "Message " +
                (index + 1) +
                " · " +
                group[0].severity +
                " · " +
                categories.join(", ") +
                " (" +
                group.length +
                ")",
            );
            fold.dataset.message = String(index + 1);
            summary.dataset.severity = group[0].severity;
            const actions = el("div");
            const restore = button(
              "Restore & pin message " + (index + 1),
              () => {
                parts[index].mode = "pin";
                render();
                if (warnings.hidden) go(index);
                else warnings.focus();
              },
            );
            actions.append(
              button("View message " + (index + 1), () => go(index)),
              restore,
            );
            fold.append(summary, actions);
            const excerpts = el("ol");
            fold.append(excerpts);
            // Populate only expanded groups on large conversations.
            fold.ontoggle = () => {
              if (!fold.open || excerpts.childElementCount) return;
              for (const item of group) {
                const li = el("li");
                li.dataset.severity = item.severity;
                const badge = el("span", item.severity);
                badge.dataset.severity = item.severity;
                const part = parts[index];
                if (!part) continue;
                const passage = part.text.slice(
                  item.passage.start,
                  item.passage.end,
                );
                li.append(
                  badge,
                  el("b", item.kinds.join(" · ")),
                  el("p", item.quote),
                );
                if (item.duplicate !== undefined)
                  li.append(
                    el(
                      "small",
                      "Same wording retained in message " +
                        (item.duplicate + 1) +
                        ". Check that it still applies here.",
                    ),
                  );
                if (passage !== item.quote)
                  li.append(el("small", "Restore with context · " + passage));
                if (part.mode === "shorten" && !part.ranges)
                  li.append(
                    el("small", "Appends to the edited excerpt after a gap."),
                  );
                const recover = button("Restore passage", () =>
                  recoverItem(item),
                );
                recover.className = "cs-passage";
                recover.setAttribute(
                  "aria-label",
                  "Restore passage " +
                    (excerpts.childElementCount + 1) +
                    " from message " +
                    (index + 1),
                );
                li.append(recover);
                excerpts.append(li);
              }
            };
            details.append(fold);
          }
        }
        const copy = button("Copy handoff", async () => {
          const value = preview.value;
          const snapshot = generation;
          try {
            await navigator.clipboard.writeText(value);
            if (snapshot === generation && preview.value === value)
              feedback.textContent =
                "Copied. Review again before pasting into a new chat.";
          } catch {
            if (snapshot !== generation || preview.value !== value) return;
            preview.select();
            feedback.textContent =
              "Copy the selected handoff with Cmd+C or Ctrl+C.";
          }
        });
        const confirm = el("input");
        confirm.type = "checkbox";
        const check = el("label", " I reviewed the changed user messages.");
        check.prepend(confirm);
        const recovery = el("section");
        recovery.className = "cs-recovery";
        recovery.hidden = true;
        const summary = el("strong");
        summary.setAttribute("role", "status");
        const explanation = el("small");
        const restoredList = el("details");
        const undo = button("Undo recovery", () => {
          if (!beforeRecovery) return;
          parts = beforeRecovery;
          render();
          (recoverDraft.disabled ? reset : recoverDraft).focus();
        });
        let beforeRecovery: Part[] | undefined;
        recovery.append(summary, undo, explanation, restoredList);
        function dismissRecovery() {
          beforeRecovery = undefined;
          recovery.hidden = true;
          restoredList.replaceChildren();
          restoredList.open = false;
        }
        function runRecovery(useChecks: boolean) {
          const initial = useChecks ? parts : trim(parts);
          const result = recover(
            initial,
            Number(budget.value),
            useChecks ? lab.missingChecks() : [],
          );
          const { changes, before, after, target, tooLarge, skipped } = result;
          if (useChecks && !changes.length && beforeRecovery) {
            feedback.textContent =
              "No additional passage fits or qualifies. The previous recovery can still be undone.";
            return;
          }
          const snapshot = initial.map((p) => ({ ...p }));
          parts = result.parts;
          render();
          beforeRecovery = changes.length ? snapshot : undefined;
          recovery.hidden = false;
          undo.hidden = restoredList.hidden = !changes.length;
          const delta = after - before;
          summary.textContent =
            (useChecks ? "Draft recovery" : "Auto recovery") +
            " · " +
            (changes.length === 1
              ? "1 passage"
              : number(changes.length) + " passages") +
            " restored · " +
            (delta >= 0 ? "+" : "") +
            number(delta) +
            " est. tokens";
          const notes = [
            before > target
              ? "Already " +
                number(before - target) +
                " over target. Recovery added nothing. Raise the target or shorten the draft."
              : number(target - after) + " tokens left.",
          ];
          if (tooLarge && before <= target)
            notes.push(number(tooLarge) + " did not fit.");
          if (skipped) notes.push(number(skipped) + " left for manual review.");
          if (
            !useChecks &&
            !recoverDraft.disabled &&
            lab.missingChecks().length
          )
            notes.push("Use Recover to target to include failed checks.");
          explanation.textContent = notes.join(" ");
          if (changes.length) {
            restoredList.append(el("summary", "Review restored passages"));
            const items = el("ol");
            for (const w of changes) {
              const item = el("li");
              item.append(
                el(
                  "b",
                  "Message " + (w.index + 1) + " · " + w.kinds.join(" · "),
                ),
                el(
                  "p",
                  parts[w.index].text.slice(w.passage.start, w.passage.end),
                ),
              );
              items.append(item);
            }
            restoredList.append(items);
          }
        }
        const batch = button("Shorten older replies", () => runRecovery(false));
        const recoverDraft = button("Recover to target", () =>
          runRecovery(true),
        );
        recoverDraft.title =
          "Restore high-priority passages and failed checks that fit the current target.";
        const reset = button("Restore all", () => {
          parts = saved.map((p) => ({ ...p }));
          render();
        });
        function update() {
          dismissRecovery();
          const r = review(parts);
          const limit = Number(budget.value);
          total.textContent =
            number(r.before) + " → " + number(r.after) + " est. tokens";
          meter.max = Math.max(limit, r.after);
          meter.value = r.after;
          meter.high = limit;
          risk.textContent =
            (r.after > limit
              ? number(r.after - limit) + " over target. "
              : number(limit - r.after) + " left. ") +
            (r.affected.length
              ? "Check user messages " + r.affected.join(", ") + ". "
              : "All user text retained. ") +
            (r.blank ? "Fill empty excerpts or cut those messages." : "");
          check.hidden = !r.affected.length;
          confirm.checked = false;

          preview.value = r.draft;
          lab.update(parts, r.draft, limit);
          feedback.textContent = "";
          refreshReview(r);
          batch.disabled = !trim(parts).some(
            (p, i) => p.mode !== parts[i].mode,
          );
        }
        function refreshReview(r = review(parts)) {
          const warnings = warningsFor(parts, r.omissions, lab.missingChecks());
          showOmissions(warnings);
          const canRecover = advise();
          recoverDraft.disabled = !canRecover || r.after > Number(budget.value);
          function syncCopy() {
            copy.disabled =
              !r.draft ||
              r.blank ||
              (!!r.affected.length && !confirm.checked) ||
              (!!warnings.length && !acknowledge.checked);
          }
          confirm.onchange = acknowledge.onchange = syncCopy;
          syncCopy();
        }
        budget.onchange = update;
        function render() {
          list.replaceChildren();
          parts.forEach((part, i) => {
            const row = el("article");
            const name =
              i + 1 + " · " + (part.role === "user" ? "User" : "Assistant");
            row.tabIndex = -1;
            row.setAttribute("aria-label", name);
            const title = el("strong", name);
            const size = el(
              "small",
              " ≈ " + number(estimate(part.text)) + " tokens",
            );
            const actions = el("div");
            const original = el("p", part.text);
            const edit = el("textarea");
            edit.value = part.brief;
            edit.setAttribute("aria-label", "Excerpt for " + name);
            const signals = el(
              "small",
              part.reasons?.length
                ? "Kept in this excerpt · " + part.reasons.join(" · ")
                : "",
            );
            signals.className = "cs-signals";
            edit.oninput = () => {
              signals.hidden = true;
              part.brief = edit.value;
              part.ranges = undefined;
              update();
            };
            function choose(mode: Mode) {
              part.mode = mode;
              row.dataset.mode = mode;
              edit.hidden = mode !== "shorten";
              signals.hidden =
                edit.hidden || !part.ranges || !part.reasons?.length;
              for (const b of Array.from(actions.children)) {
                b.setAttribute(
                  "aria-pressed",
                  String(b.getAttribute("data-mode") === mode),
                );
                (b as HTMLButtonElement).disabled =
                  mode === "pin" &&
                  b.getAttribute("data-mode") !== "keep" &&
                  b.getAttribute("data-mode") !== "pin";
              }
            }
            for (const mode of ["keep", "pin", "shorten", "cut"] as const) {
              const label = {
                keep: "Keep",
                pin: "Pin",
                shorten: "Excerpt",
                cut: "Cut",
              }[mode];
              const b = button(label, () => {
                choose(mode);
                update();
                if (mode === "shorten") edit.focus();
              });
              b.dataset.mode = mode;
              b.setAttribute("aria-label", label + " " + name);
              actions.append(b);
            }
            choose(part.mode);
            row.append(title, size, original, actions, signals, edit);
            list.append(row);
          });
          workspace.hidden = tools.hidden = !parts.length;
          update();
        }
        function clear() {
          generation++;
          parts = [];
          saved = [];
          lab.load([], false);
          render();
        }
        async function load() {
          clear();
          const request = generation;
          const key = source.value;
          status.textContent = "Reading visible messages…";
          try {
            const result = key
              ? await ctx.host.request<{ messages: unknown[] }>(
                  "chat.history",
                  { sessionKey: key, limit: 80 },
                )
              : { messages: sample };
            if (request !== generation || ctx.signal.aborted) return;
            if (!Array.isArray(result.messages)) throw new Error();
            saved = readParts(result.messages);
            lab.load(
              saved,
              !key,
              ctx.host.sessions.rows.find((row) => row.key === key),
            );
            parts = saved.map((p) => ({ ...p }));
            status.textContent = parts.length
              ? (key ? "Visible snapshot · " : "Fictional example · ") +
                parts.length +
                " messages. History may be shortened or incomplete."
              : "No visible user or assistant text in this snapshot.";
            render();
          } catch {
            if (request === generation && !ctx.signal.aborted)
              status.textContent =
                "Could not read this chat. Check your Gateway connection and read access, then retry.";
          }
        }
        const open = button("Load snapshot", () => void load());
        function roster() {
          source.replaceChildren(new Option("Example · Night Train", ""));
          if (connected)
            for (const row of ctx.host.sessions.rows)
              source.add(
                new Option(
                  row.label ? row.label + " · " + row.key : row.key,
                  row.key,
                ),
              );
        }
        const refresh = button("Refresh list", async () => {
          clear();
          const request = generation;
          status.textContent = "Refreshing sessions…";
          try {
            await ctx.host.sessions.refresh();
            if (request !== generation || ctx.signal.aborted) return;
            roster();
            status.textContent = "Choose a session, then load its snapshot.";
          } catch {
            if (request === generation)
              status.textContent =
                "Could not refresh sessions. Check Gateway access.";
          }
        });
        source.onchange = () => {
          clear();
          status.textContent = "Load a snapshot to begin.";
        };
        header.append(source, open, refresh);
        tools.append(
          batch,
          recoverDraft,
          reset,
          el(
            "small",
            "Shortening recovers key details automatically. Recover to target also uses failed checks. […] marks gaps.",
          ),
        );
        aside.append(
          el("h2", "Handoff"),
          target,
          total,
          meter,
          risk,
          preview,
          el(
            "small",
            "Review sensitive text before copying. Estimates use four characters per token, including handoff labels.",
          ),
          flag,
          consent,
          check,
          copy,
          feedback,
        );
        header.append(target);
        workspace.append(list, aside);
        root.append(
          titleRow,
          el(
            "p",
            "Prepare a shorter handoff for a fresh chat. This snapshot covers visible conversation text only. Nothing changes in the original session.",
          ),
          header,
          status,
          tools,
          advice,
          recovery,
          lab.panel,
          warnings,
          workspace,
        );
        container.append(root);
        roster();
        void load();
        const stop = ctx.host.subscribe(() => {
          if (connected === ctx.host.connection.connected) return;
          connected = ctx.host.connection.connected;
          clear();
          roster();
          status.textContent = connected
            ? "Choose a session or refresh the list."
            : "Disconnected. Snapshot cleared.";
        });
        let refreshing = false;
        const timer = window.setInterval(async () => {
          if (
            !connected ||
            refreshing ||
            !source.value ||
            !parts.length ||
            document.hidden ||
            ctx.signal.aborted
          )
            return;
          const request = generation;
          const key = source.value;
          refreshing = true;
          try {
            await ctx.host.sessions.refresh();
            if (request === generation && !ctx.signal.aborted)
              lab.usageLabel(
                ctx.host.sessions.rows.find((row) => row.key === key),
              );
          } catch {
            if (request === generation && !ctx.signal.aborted) lab.usageLabel();
          } finally {
            refreshing = false;
          }
        }, 15000);
        return {
          dispose() {
            window.clearInterval(timer);
            themeObserver.disconnect();
            mode.removeEventListener("change", follow);
            stop();
            clear();
            root.remove();
          },
        };
      },
    });
    const nav = host.ui.registerNavigation({
      id: "review",
      label: "Context Surgeon",
      page: { id: "review" },
      defaultVisible: true,
      icon: "brain",
    });
    return () => {
      nav();
      page();
    };
  },
});
