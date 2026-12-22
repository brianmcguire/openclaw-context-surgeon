import { automaticWithRecovery } from "./recovery.js";
import {
  groups,
  group,
  tokenMap,
  content,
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
export function inspection(
  pin: (i: number) => void,
  go: (i: number) => void,
  checksChanged: () => void,
  recover: (check: Check) => void,
) {
  const panel = create("section");
  panel.className = "cs-inspect";
  const chart = create("section");
  const live = create("div");
  const bars = create("div");
  const largest = create("div");
  chart.append(create("h2", "Context window"), bars, live, largest);
  const detail = create("div");
  detail.className = "cs-detail";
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
    detail,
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
  let autoParts: Part[] = [];
  let source: Part[] = [];
  let autoTarget = -1;

  let selected = 0,
    column = 2,
    segment = 0;
  function test() {
    const rows = retention(parts, checks);
    const automatic = retention(autoParts, checks);
    const kept = rows.filter((r) => r.retained).length;
    score.replaceChildren();
    const count = create(
      "b",
      rows.length ? Math.round((100 * kept) / rows.length) + "%" : "—",
    );
    score.append(
      count,
      create(
        "span",
        rows.length
          ? kept + " / " + rows.length + " phrases retained"
          : "Add a question and a phrase from the original chat.",
      ),
    );
    results.replaceChildren();
    detail.replaceChildren();
    detail.hidden = !rows.length;
    if (!rows.length) return;
    const table = create("table");
    table.setAttribute("aria-label", "Memory retention results");
    const phases = ["Original", "Auto", "Draft"];
    const header = table.createTHead().insertRow();
    for (const title of ["Question", ...phases])
      header.append(create("th", title));
    const body = table.createTBody();
    const buttons: HTMLButtonElement[][] = [];
    const choose = (index: number, phase: number) => {
      selected = index;
      column = phase;
      const row = rows[index];
      buttons.forEach((line, j) =>
        line.forEach((button, k) =>
          button.setAttribute(
            "aria-pressed",
            String(j === index && k === phase),
          ),
        ),
      );
      const available = [row.original, automatic[index].retained, row.retained][
        phase
      ];
      const show = action(row.retained ? "View source" : "Restore & pin", () =>
        row.retained ? go(row.index) : pin(row.index),
      );
      show.setAttribute(
        "aria-label",
        (row.retained ? "View" : "Restore & pin") + " · " + row.question,
      );
      const remove = action("Remove check", () => {
        checks.splice(index, 1);
        selected = 0;
        column = 2;
        feedback.textContent = "";
        test();
        checksChanged();
        question.focus();
      });
      remove.setAttribute("aria-label", "Remove check · " + row.question);
      detail.replaceChildren(
        create("strong", row.question),
        create("small", "Expected · " + row.phrase),
        create(
          "p",
          phases[phase] +
            " · Message " +
            (row.index + 1) +
            (available ? " retains the phrase." : " is missing the phrase."),
        ),
        show,
        remove,
      );
      if (!row.retained) {
        const passage = action("Restore passage", () => recover(checks[index]));
        passage.setAttribute("aria-label", "Restore passage · " + row.question);
        detail.insertBefore(passage, show);
      }
    };
    rows.forEach((row, j) => {
      const line = body.insertRow();
      const th = create("th", row.question);
      th.scope = "row";
      line.append(th);
      buttons.push(
        [row.original, automatic[j].retained, row.retained].map((pass, k) => {
          const btn = action(pass ? "100%" : "0%", () => choose(j, k));
          btn.dataset.pass = String(pass);
          btn.setAttribute(
            "aria-label",
            row.question +
              " · " +
              phases[k] +
              " · " +
              (pass ? "retained" : "lost"),
          );
          btn.onkeydown = (e) => {
            const next = (
              {
                ArrowUp: buttons[j - 1]?.[k],
                ArrowDown: buttons[j + 1]?.[k],
                ArrowLeft: buttons[j][k - 1],
                ArrowRight: buttons[j][k + 1],
              } as Record<string, HTMLButtonElement>
            )[e.key];
            if (next) {
              e.preventDefault();
              next.focus();
            }
          };
          line.insertCell().append(btn);
          return btn;
        }),
      );
    });
    results.append(
      table,
      create(
        "small",
        "Auto includes automatic recovery at the selected target. Your checks and edits affect only Draft.",
      ),
    );
    choose(Math.min(selected, rows.length - 1), column);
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
    selected = checks.length - 1;
    column = 2;
    question.value = phrase.value = "";
    feedback.textContent =
      "Checking the last matching message, № " + (index + 1) + ".";
    test();
    checksChanged();
    question.focus();
  };
  function draw(target: number) {
    const { counts, tiles, used, scale } = tokenMap(parts, target);
    const summary = create("strong");
    summary.append(
      create("b", fmt(used)),
      create(
        "span",
        " / " +
          fmt(target) +
          " target · " +
          ((100 * used) / target).toFixed(1) +
          "%",
      ),
    );
    const map = create("div");
    map.className = "cs-pixels";
    map.setAttribute("aria-hidden", "true");
    const key = create("div");
    key.className = "cs-key";
    const selectedDetail = create("div");
    selectedDetail.className = "cs-detail";
    function pick(i: number) {
      segment = i;
      Array.from(key.children).forEach((button, k) =>
        button.setAttribute("aria-pressed", String(k === i)),
      );
      const items = parts
        .map((p, n) => ({ p, n }))
        .filter(({ p }) => group(p) === i && content(p))
        .sort((a, b) => content(b.p).length - content(a.p).length);
      selectedDetail.replaceChildren(
        create("strong", groups[i] + " · " + fmt(counts[i]) + " tokens"),
      );
      if (i >= 4 || !items.length) {
        selectedDetail.append(
          create(
            "small",
            i === 4
              ? "Handoff headings, role labels and separators."
              : i === 5
                ? "Space left in the selected handoff target."
                : "No matching draft messages.",
          ),
        );
        return;
      }
      selectedDetail.append(create("small", "Largest messages in this group"));
      for (const { p, n } of items.slice(0, 3))
        selectedDetail.append(
          action(
            "№ " + (n + 1) + " · " + fmt(estimate(content(p))) + " tokens",
            () => go(n),
          ),
        );
    }
    for (const i of tiles) {
      const cell = create("i");
      cell.dataset.category = String(i);
      cell.title = groups[i];
      map.append(cell);
    }
    map.onclick = (e) => {
      const i = Number((e.target as HTMLElement).dataset.category);
      if (i >= 0) pick(i);
    };
    groups.forEach((title, i) => {
      const btn = action(title, () => pick(i));
      const swatch = create("i");
      swatch.dataset.category = String(i);
      btn.prepend(swatch);
      btn.append(create("span", fmt(counts[i])));
      key.append(btn);
    });
    pick(segment);
    bars.replaceChildren(
      summary,
      map,
      key,
      create(
        "small",
        "Estimated draft · ≈ " +
          Number((scale / 384).toFixed(1)) +
          " tokens per square",
      ),
      selectedDetail,
    );
  }
  function usageLabel(row?: Parameters<typeof sessionUsage>[0]) {
    const usage = sessionUsage(row);
    live.replaceChildren(
      create(
        "small",
        usage
          ? "Gateway · " +
              fmt(usage.used) +
              " / " +
              fmt(usage.limit) +
              " context tokens"
          : "No fresh Gateway context total.",
      ),
    );
  }
  return {
    panel,
    missingChecks() {
      return retention(parts, checks).filter((r) => !r.retained);
    },
    load(
      input: Part[],
      example: boolean,
      row?: Parameters<typeof sessionUsage>[0],
    ) {
      checks = example ? exampleChecks.map((c) => ({ ...c })) : [];
      parts = input;
      source = input.map((p) => ({ ...p }));
      autoParts = [];
      autoTarget = -1;
      question.value = phrase.value = feedback.textContent = "";
      segment = selected = 0;
      column = 2;
      if (example)
        live.replaceChildren(
          create("small", "Fictional handoff · Night Train"),
        );
      else usageLabel(row);
    },
    usageLabel,
    update(input: Part[], draft: string, target: number) {
      parts = input;
      panel.hidden = !parts.length;
      if (!parts.length) {
        live.replaceChildren();
        bars.replaceChildren();
        results.replaceChildren();
        detail.replaceChildren();
        largest.replaceChildren();
        return;
      }
      if (target !== autoTarget) {
        autoParts = automaticWithRecovery(source, target);
        autoTarget = target;
      }
      const original = parts.map((p): Part => ({ ...p, mode: "keep" }));
      const before = handoff(original);
      draw(target);
      largest.replaceChildren(
        create(
          "small",
          "Original " +
            fmt(estimate(before)) +
            " → draft " +
            fmt(estimate(draft)) +
            " estimated tokens. Hidden prompts, tool calls and media are excluded.",
        ),
      );
      test();
    },
  };
}
