import { defineControlUiPlugin } from "openclaw/plugin-sdk/control-ui";
import {
  estimate,
  readParts,
  review,
  trim,
  type Mode,
  type Part,
} from "./plan.js";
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
        );
        const total = el("strong");
        const meter = el("meter");
        meter.setAttribute("aria-label", "Estimated tokens against target");
        const budget = el("select");
        for (const n of [256, 512, 1024, 2048, 4096, 8192, 16384, 32768])
          budget.add(new Option(number(n), String(n)));
        budget.value = "512";
        const target = el("label", "Target in tokens ");
        target.append(budget);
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
            "These source passages changed or disappeared. Restore the whole message or review the excerpt before copying.",
          ),
          details,
        );
        type Warning = { index: number; quote: string; kinds: string[] };
        function showOmissions(items: Warning[]) {
          warnings.hidden = flag.hidden = consent.hidden = !items.length;
          acknowledge.checked = false;
          details.replaceChildren();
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
                categories.join(", ") +
                " (" +
                group.length +
                ")",
            );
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
                li.append(el("b", item.kinds.join(" · ")), el("p", item.quote));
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
        const batch = button("Shorten older replies", () => {
          parts = trim(parts);
          render();
        });
        const reset = button("Restore all", () => {
          parts = saved.map((p) => ({ ...p }));
          render();
        });
        function update() {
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
          const warnings: Warning[] = r.omissions.map((item) => ({
            ...item,
            kinds: [...item.kinds],
          }));
          for (const missing of lab.missingChecks()) {
            const matching = warnings.find(
              (w) =>
                w.index === missing.index && w.quote.includes(missing.phrase),
            );
            if (matching) {
              if (!matching.kinds.includes("Failed check"))
                matching.kinds.unshift("Failed check");
            } else
              warnings.push({
                index: missing.index,
                kinds: ["Failed check"],
                quote: missing.phrase,
              });
          }
          showOmissions(warnings);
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
            edit.oninput = () => {
              part.brief = edit.value;
              update();
            };
            function choose(mode: Mode) {
              part.mode = mode;
              row.dataset.mode = mode;
              edit.hidden = mode !== "shorten";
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
            row.append(title, size, original, actions, edit);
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
          reset,
          el(
            "small",
            " Shortening gives more space to decisions, constraints, dates and quantities. […] marks gaps. Pin essential messages.",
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
      icon: "activity",
    });
    return () => {
      nav();
      page();
    };
  },
});
