import {
  allocation,
  estimate,
  handoff,
  retention,
  sessionUsage,
  type Part,
  type Check,
} from "./plan.js";

const exampleChecks: Check[] = [
  { question: "Which job?", phrase: "Night Train", index: 0 },
  {
    question: "What is the corrected quantity?",
    phrase: "50 copies only",
    index: 2,
  },
  { question: "Which paper weight?", phrase: "120 gsm", index: 1 },
  { question: "Was the final box counted?", phrase: "Box 32 · A3", index: 1 },
  {
    question: "What blocks printing?",
    phrase: "Do not print until I approve the proof.",
    index: 2,
  },
];
function create<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}
function action(name: string, run: () => void) {
  const button = create("button", name);
  button.type = "button";
  button.onclick = run;
  return button;
}
const fmt = (n: number) => n.toLocaleString("en-US");
export function inspection(pin: (i: number) => void, go: (i: number) => void) {
  const panel = create("section");
  panel.className = "cs-inspect";
  const chart = create("section");
  const live = create("div");
  const bars = create("div");
  const largest = create("div");
  chart.append(create("h2", "Context window"), live, bars, largest);
  const tests = create("section");
  const score = create("strong");
  score.setAttribute("role", "status");
  const results = create("div");
  const form = create("form");
  const question = create("input");
  question.placeholder = "Question";
  question.setAttribute("aria-label", "Question");
  question.maxLength = 120;
  const phrase = create("input");
  phrase.placeholder = "Exact phrase from a message";
  phrase.setAttribute("aria-label", "Expected phrase");
  phrase.maxLength = 300;
  const add = create("button", "Add check");
  add.type = "submit";
  const feedback = create("small");
  feedback.setAttribute("role", "status");
  form.append(question, phrase, add);
  tests.append(
    create("h2", "Memory retention"),
    score,
    results,
    form,
    feedback,
    create(
      "small",
      "Checks match exact text in the same message. They do not measure a model’s recall or verify meaning.",
    ),
  );
  panel.append(chart, tests);
  let checks: Check[] = [];
  let parts: Part[] = [];

  function test() {
    const rows = retention(parts, checks);
    score.textContent = rows.length
      ? rows.filter((r) => r.retained).length +
        " / " +
        rows.length +
        " phrases retained"
      : "Add a question and a phrase from the original chat.";
    results.replaceChildren();
    for (const [j, row] of rows.entries()) {
      const line = create("div");
      line.className = "cs-check";
      const title = create("div");
      title.append(
        create("strong", row.question),
        create("small", "№ " + (row.index + 1) + " · " + row.phrase),
      );
      const status = create("span", row.retained ? "Kept" : "Lost");
      const show = action(row.retained ? "View" : "Restore & pin", () =>
        row.retained ? go(row.index) : pin(row.index),
      );
      show.setAttribute("aria-label", show.textContent + " · " + row.question);
      const remove = action("×", () => {
        checks.splice(j, 1);
        feedback.textContent = "";
        test();
        question.focus();
      });
      remove.setAttribute("aria-label", "Remove check · " + row.question);
      line.dataset.kept = String(row.retained);
      line.append(title, status, show, remove);
      results.append(line);
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const q = question.value.trim(),
      p = phrase.value.trim();
    const index = parts.findLastIndex((m) => m.text.includes(p));
    if (!q || !p) {
      feedback.textContent = "Enter both a question and its answer.";
      return;
    }
    if (index < 0) {
      feedback.textContent =
        "No exact match in the original messages. Check spelling and case.";
      return;
    }
    if (checks.some((c) => c.index === index && c.phrase === p)) {
      feedback.textContent = "This phrase is already checked.";
      return;
    }
    checks.push({ question: q, phrase: p, index });
    question.value = phrase.value = "";
    feedback.textContent =
      "Checking the last matching message, № " + (index + 1) + ".";
    test();
    question.focus();
  };
  function bar(name: string, values: number[], scale: number) {
    const group = create("div");
    group.className = "cs-breakdown";
    const total = values.reduce((a, b) => a + b, 0);
    group.append(create("strong", name + " · " + fmt(total) + " est. tokens"));
    const strip = create("div");
    strip.className = "cs-strip";
    const key = create("div");
    key.className = "cs-legend";
    values.forEach((n, i) => {
      const seg = create("span");
      seg.style.width = (100 * n) / Math.max(1, scale) + "%";
      strip.append(seg);
      key.append(
        create("span", ["User", "Assistant", "Labels"][i] + " " + fmt(n)),
      );
    });
    group.append(strip, key);
    return group;
  }
  return {
    panel,
    load(
      input: Part[],
      example: boolean,
      row?: Parameters<typeof sessionUsage>[0],
    ) {
      checks = example ? exampleChecks.map((c) => ({ ...c })) : [];
      parts = input;
      question.value = phrase.value = feedback.textContent = "";
      const usage = sessionUsage(row);
      live.replaceChildren();
      if (usage) {
        const meter = create("meter");
        meter.max = Math.max(usage.limit, usage.used);
        meter.value = usage.used;
        meter.setAttribute("aria-label", "Reported session usage");
        live.append(
          create(
            "strong",
            "Gateway · " +
              fmt(usage.used) +
              " / " +
              fmt(usage.limit) +
              " tokens",
          ),
          meter,
        );
      } else
        live.append(
          create(
            "small",
            example
              ? "Example · the bars show visible handoff text."
              : "No fresh Gateway usage total. Showing the visible handoff only.",
          ),
        );
      live.append(
        create(
          "small",
          "The estimates below exclude hidden prompts, tool calls and media.",
        ),
      );
    },
    update(input: Part[], draft: string) {
      parts = input;
      panel.hidden = !parts.length;
      if (!parts.length) {
        live.replaceChildren();
        bars.replaceChildren();
        results.replaceChildren();
        largest.replaceChildren();
        return;
      }
      const original = parts.map((p): Part => ({ ...p, mode: "keep" }));
      const before = handoff(original);
      const scale = Math.max(estimate(before), estimate(draft));
      bars.replaceChildren(
        bar("Original", allocation(original, before), scale),
        bar("Draft", allocation(parts, draft), scale),
      );
      largest.replaceChildren(create("small", "Largest original messages"));
      const ranked = parts
        .map((p, i) => ({ p, i }))
        .sort((a, b) => b.p.text.length - a.p.text.length)
        .slice(0, 3);
      for (const { p, i } of ranked)
        largest.append(
          action(
            "№ " + (i + 1) + " · " + p.role + " · " + fmt(estimate(p.text)),
            () => go(i),
          ),
        );
      test();
    },
  };
}
