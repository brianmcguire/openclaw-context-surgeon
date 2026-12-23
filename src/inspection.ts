import { validationPanel } from "./validation.js";
import { automaticWithRecovery } from "./recovery.js";
import {
  answerPair,
  diagnosis,
  recoveryTrial,
  readerPrompt,
  assessments,
  answerReview,
  type Verdict,
} from "./answer.js";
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
  applyAnswer: (check: Check, next: Part[], note: string) => void,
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
  const reviews = answerReview();
  const reviewPanel = create("details");
  reviewPanel.className = "cs-answer";
  const title = create("summary", "Test answer quality");
  const tally = create("small");
  tally.setAttribute("role", "status");
  const active = create("p");
  const picker = create("div");
  const field = create("textarea");
  field.readOnly = true;
  field.setAttribute("aria-label", "Selected test input");
  field.hidden = true;
  const help = create("small");
  const verdict = create("select");
  verdict.setAttribute("aria-label", "Which answers were correct?");
  for (const label of assessments) verdict.append(new Option(label, label));
  const result = create("p");
  result.className = "cs-diagnosis";
  result.setAttribute("role", "status");
  const automatic = create("input");
  automatic.type = "checkbox";
  automatic.checked = true;
  const preference = create("label");
  preference.append(
    automatic,
    " Test nearby context when only the original is correct",
  );
  const reviewLabel = create("label", "Which answers were correct? ");
  reviewLabel.append(verdict);
  reviewPanel.append(
    title,
    active,
    create(
      "small",
      "Test one message in two fresh, isolated chats using the same model, with tools off. Review private text before sharing. The Mac option prepares both inputs for the local helper.",
    ),
    picker,
    help,
    field,
    preference,
    reviewLabel,
    result,
    tally,
  );
  const trialPanel = create("div");
  trialPanel.className = "cs-trial";
  trialPanel.hidden = true;
  const retry = action("Try answer recovery", () =>
    startTrial(checks[selected]),
  );
  retry.hidden = true;
  reviewPanel.append(retry, trialPanel);

  function closeTrial() {
    trialPanel.hidden = true;
    trialPanel.replaceChildren();
    preference.hidden = reviewLabel.hidden = picker.hidden = false;
    resetInput();
  }
  function startTrial(check: Check) {
    if (!check || reviews.get(check) !== "Original only") return;
    const previous = checks.filter((c) => reviews.get(c) === "Both correct");
    const trial = recoveryTrial(parts, check, previous, autoTarget);
    retry.hidden = true;
    function finish(message: string) {
      closeTrial();
      result.textContent = message;
      retry.hidden = reviews.get(check) !== "Original only";
      verdict.focus();
    }
    function showTrial() {
      const step = trial.current();
      if (!step) {
        const accepted = trial.accepted;
        if (!accepted) {
          const reason =
            trial.plan.reason ||
            "No safe change. " +
              trial.misses +
              " missed the target answer and " +
              trial.losses +
              " lost a previous answer.";
          finish(reason + " Draft and ratings unchanged.");
          return;
        }
        const prior = trial.tests.length - 1;
        const discarded = trial.misses + trial.losses;
        const note =
          (prior
            ? "Verified · 1 answer recovered · " +
              prior +
              " of " +
              prior +
              " previous " +
              (prior === 1 ? "answer" : "answers") +
              " preserved"
            : "Target verified · No other passing answers were rated for this message") +
          " · " +
          fmt(accepted.cost) +
          " added tokens for this answer · " +
          (accepted.kind === "full reply"
            ? "Full reply restored"
            : "Lowest-cost passing option") +
          (discarded
            ? " · " +
              discarded +
              (discarded === 1 ? " option discarded" : " options discarded")
            : "") +
          ".";
        for (const c of trial.tests)
          reviews.rate(c, answerPair(accepted.parts, c), "Both correct");
        closeTrial();
        applyAnswer(check, accepted.parts, note);
        result.textContent = note;
        verdict.focus();
        return;
      }
      resetInput();
      preference.hidden = reviewLabel.hidden = picker.hidden = true;
      trialPanel.hidden = false;
      const { candidate, position } = step;
      const pair = answerPair(candidate.parts, step.check);
      const phase = position
        ? "Recheck a previous pass"
        : "Test the missing answer";
      const lead = create(
        "strong",
        phase + " · " + (position + 1) + " of " + trial.tests.length,
      );
      lead.tabIndex = -1;
      const progress = create(
        "small",
        "Provisional · " +
          (trial.plan.method === "unique"
            ? "unique phrase"
            : trial.plan.method) +
          " · " +
          (candidate.radius
            ? "up to " + candidate.radius + " characters per side"
            : candidate.kind) +
          " · " +
          fmt(candidate.cost) +
          " added tokens" +
          (candidate.kind === "full reply"
            ? " · Restores the entire message"
            : step.attempt === 1
              ? " · Lowest cost"
              : ""),
      );
      const meta = create("div");
      meta.className = "cs-trial-cost";
      meta.append(
        create(
          "b",
          "Option " + step.attempt + " / " + trial.plan.options.length,
        ),
        create(
          "span",
          fmt(trial.plan.before) +
            " → " +
            fmt(candidate.after) +
            " of " +
            fmt(autoTarget) +
            " tokens",
        ),
      );
      const excerpt = create("details");
      excerpt.append(
        create("summary", "Review proposed excerpt"),
        create("p", pair.draft),
      );
      const output = create("textarea");
      output.readOnly = true;
      output.hidden = true;
      output.setAttribute("aria-label", "Proposed answer test input");
      const note = create(
        "small",
        "Run the proposed prompt in a fresh chat or use the local Mac helper. Judge the answer against the original.",
      );
      function reveal(mac: boolean) {
        output.value = mac ? JSON.stringify(pair) : readerPrompt(pair, "draft");
        output.hidden = false;
        note.textContent = mac
          ? "Private input for the Mac helper only. Includes both versions."
          : "Use a fresh chat with tools and memory off.";
        output.focus();
        output.select();
      }
      const inputs = create("div");
      inputs.append(
        action("Proposed prompt", () => reveal(false)),
        action("Proposed Mac input", () => reveal(true)),
      );
      function record(pass: boolean) {
        trial.rate(pass ? "pass" : "failed");
        showTrial();
      }
      const actions = create("div");
      actions.className = "cs-trial-actions";
      actions.append(
        action("Passed", () => record(true)),
        action("Failed", () => record(false)),
        action("Cancel repair", () =>
          finish("Repair cancelled. Draft and ratings unchanged."),
        ),
      );
      trialPanel.replaceChildren(
        meta,
        progress,
        lead,
        create("p", step.check.question),
        create("small", "Expected · " + step.check.phrase),
        excerpt,
        inputs,
        output,
        note,
        actions,
      );
      result.textContent = trial.losses
        ? "Rolled back · A previous answer failed. Testing another passage."
        : trial.misses
          ? "The answer still failed. Trying the next lowest-cost passage."
          : "Pending review · The draft stays unchanged until all required answers pass.";
      lead.focus();
    }
    showTrial();
  }

  const resetInput = () => {
    field.value = "";
    field.hidden = true;
    help.textContent = "";
    for (const b of picker.querySelectorAll("button"))
      b.setAttribute("aria-pressed", "false");
  };
  reviewPanel.ontoggle = () => {
    if (!reviewPanel.open) {
      resetInput();
      for (const t of trialPanel.querySelectorAll("textarea")) {
        t.value = "";
        t.hidden = true;
      }
    }
  };
  function refreshRatings() {
    const r = reviews.summary(parts, checks);
    const inconclusive = r.rated - r.original;
    tally.textContent = r.rated
      ? "Answer retention · " +
        (r.original
          ? r.both + "/" + r.original + " preserved"
          : "No validated questions") +
        " · " +
        inconclusive +
        " inconclusive · " +
        (checks.length - r.rated) +
        " unrated"
      : "Rate the original first. Only questions it answers correctly count toward answer retention.";
  }
  function explain(check: Check) {
    const verdict = reviews.get(check);
    const label = diagnosis(
      verdict,
      content(parts[check.index]).includes(check.phrase),
    );
    result.textContent =
      label === "Unrated"
        ? ""
        : label +
          " · " +
          {
            Preserved: "Both answers passed.",
            Inconclusive:
              "The original failed. Refine the question or verify the source.",
            "Missing context": "The draft lost the expected phrase.",
            "Incorrect answer": "The phrase survived but the answer failed.",
          }[label];
  }
  function selectAnswer(check: Check) {
    closeTrial();
    active.textContent =
      "Message " + (check.index + 1) + " · " + check.question;
    const pair = answerPair(parts, check);
    const show = (label: string, value: () => string, instructions: string) => {
      const button = action(label, () => {
        resetInput();
        button.setAttribute("aria-pressed", "true");
        field.value = value();
        help.textContent = instructions;
        field.hidden = false;
        field.focus();
        field.select();
      });
      button.setAttribute("aria-pressed", "false");
      return button;
    };
    picker.replaceChildren(
      show(
        "Original prompt",
        () => readerPrompt(pair, "original"),
        "Use the full source message in the first chat.",
      ),
      show(
        "Draft prompt",
        () => readerPrompt(pair, "draft"),
        "Use the edited message in a new chat without the original.",
      ),
      show(
        "Mac input",
        () => JSON.stringify(pair),
        "Private JSON for AnswerCheck.swift. Copy into the local helper only. This contains both versions. See the README for setup.",
      ),
    );
    refreshRatings();
    verdict.value = reviews.get(check);
    explain(check);
    retry.hidden = verdict.value !== "Original only";
    verdict.onchange = () => {
      reviews.rate(check, pair, verdict.value as Verdict);
      refreshRatings();
      explain(check);
      retry.hidden = verdict.value !== "Original only";
      if (!retry.hidden && automatic.checked) startTrial(check);
    };
  }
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
  const generator = create("details");
  generator.className = "cs-generate";
  const message = create("select");
  message.setAttribute("aria-label", "Question source");
  const position = create("select");
  position.setAttribute("aria-label", "Source position");
  for (const name of ["Opening", "Middle", "End"])
    position.append(new Option(name, name));
  const payload = create("textarea");
  payload.readOnly = true;
  payload.setAttribute("aria-label", "Local question input");
  const response = create("textarea");
  response.placeholder = "Paste validated JSON from the Mac helper";
  response.setAttribute("aria-label", "Validated question JSON");
  const notice = create("small");
  notice.setAttribute("role", "status");
  function clearGeneration() {
    payload.value = response.value = notice.textContent = "";
    payload.hidden = response.hidden = importQuiz.hidden = true;
  }
  const prepare = action("Prepare Mac input", () => {
    clearGeneration();
    const original = parts[message.selectedIndex]?.text;
    if (!original) return;
    const chars = Array.from(original);
    const offset = Math.floor(
      (Math.max(0, chars.length - 480) * position.selectedIndex) / 2,
    );
    const focus = chars.slice(offset, offset + 480).join("");
    payload.value = JSON.stringify({ original, draft: "", focus });
    payload.hidden = response.hidden = importQuiz.hidden = false;
    payload.focus();
    payload.select();
  });
  const importQuiz = action("Add generated check", () => {
    try {
      const { quiz, status } = JSON.parse(response.value);
      const index = message.selectedIndex;
      const { focus } = JSON.parse(payload.value);
      if (
        status !== "validated" ||
        typeof quiz?.question !== "string" ||
        typeof quiz?.answer !== "string" ||
        !quiz.question.trim() ||
        quiz.question.length > 120 ||
        !quiz.answer.trim() ||
        quiz.answer.length > 300 ||
        !focus.includes(quiz.answer) ||
        quiz.question.toLowerCase().includes(quiz.answer.toLowerCase()) ||
        !parts[index]?.text.includes(quiz.answer)
      )
        throw Error();
      if (checks.some((c) => c.index === index && c.phrase === quiz.answer)) {
        notice.textContent = "That phrase is already checked.";
        return;
      }
      validation.reset();
      checks.push({
        index,
        question: quiz.question.trim(),
        phrase: quiz.answer,
        focus,
      });
      selected = checks.length - 1;
      column = 2;
      clearGeneration();
      generator.open = false;
      feedback.textContent =
        "Question added for message " +
        (index + 1) +
        ". Compare both answers before rating.";
      test();
      checksChanged();
      reviewPanel.open = true;
      title.focus();
    } catch {
      notice.textContent =
        "Use validated JSON for the selected passage. If the source failed, try a different position.";
    }
  });
  message.onchange = position.onchange = clearGeneration;
  generator.ontoggle = () => {
    if (!generator.open) clearGeneration();
  };
  generator.append(
    create("summary", "Generate a question on Mac"),
    create(
      "small",
      "Choose a message and passage. The input includes the entire original message. Review it before copying. Run the local AnswerCheck helper with --generate, then paste its result here.",
    ),
    message,
    position,
    prepare,
    payload,
    response,
    importQuiz,
    notice,
  );
  clearGeneration();
  const validation = validationPanel(() => ({
    parts,
    auto: autoParts,
    checks,
  }));
  tests.append(
    create("h2", "Memory retention"),
    score,
    results,
    detail,
    form,
    generator,
    feedback,
    reviewPanel,
    validation.panel,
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
  let autoTarget = -1,
    lastDraft = "";

  let selected = 0,
    column = 2,
    segment = 0;
  function clearReview() {
    reviews.clear();
    closeTrial();
    retry.hidden = true;
    picker.replaceChildren();
    reviewPanel.open = false;
    verdict.onchange = null;
    active.textContent = tally.textContent = result.textContent = "";
    verdict.value = "Unrated";
  }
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
    reviewPanel.hidden = !rows.length;
    if (!rows.length) {
      clearReview();
      return;
    }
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
      selectAnswer(checks[index]);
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
    validation.reset();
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
      clearReview();
      checks = example ? exampleChecks.map((c) => ({ ...c })) : [];
      parts = input;
      validation.reset(input);
      lastDraft = "";
      clearGeneration();
      generator.open = false;
      message.replaceChildren(
        ...parts.map(
          (p, i) =>
            new Option("Message " + (i + 1) + " · " + p.role, String(i)),
        ),
      );
      message.selectedIndex = Math.max(
        0,
        parts.findIndex((p) => p.role === "assistant"),
      );
      position.selectedIndex = 1;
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
      if (draft !== lastDraft || target !== autoTarget) validation.reset();
      lastDraft = draft;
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
