import { answerPair, readerPrompt } from "./answer.js";
import { type Check, type Part } from "./plan.js";

const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function validationError(check: Check, used: Check[], parts: Part[]) {
  const q = normalize(check.question),
    key = normalize(check.phrase);
  if (!q || !key || !parts[check.index]?.text.includes(check.phrase))
    return "Enter a question and an exact reference from the selected message.";
  if (q.includes(key)) return "Leave the reference out of the question.";
  if (
    used.some((c) => normalize(c.question) === q || normalize(c.phrase) === key)
  )
    return "Choose a new question and reference. This one overlaps an existing check.";
}

// Validation never registers a guided check or hands a reference to recovery.
export function validationPanel(
  snapshot: () => { parts: Part[]; auto: Part[]; checks: Check[] },
) {
  function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  const panel = make("details");
  panel.className = "cs-validation";
  const message = make("select");
  message.setAttribute("aria-label", "Validation message");
  const field = (name: string, max: number) => {
    const input = make("input");
    input.placeholder = name;
    input.setAttribute("aria-label", name);
    input.maxLength = max;
    return input;
  };
  const question = field("Fresh question", 120),
    phrase = field("New reference phrase", 300);
  const form = make("form");
  const prepare = make("button", "Prepare validation");
  prepare.type = "submit";
  form.append(message, question, phrase, prepare);
  const prompts = make("div"),
    notice = make("small"),
    score = make("p");
  notice.setAttribute("role", "status");
  score.setAttribute("role", "status");
  const history = make("ol");
  const records: { check: Check; rating: string }[] = [];
  const redraw = () => {
    const rated = records.filter((r) => r.rating !== "Original failed");
    const both = rated.filter((r) => r.rating === "Both drafts").length;
    const gains = rated.filter((r) => r.rating === "Draft only").length;
    const losses = rated.filter((r) => r.rating === "Auto only").length;
    score.textContent =
      (rated.length
        ? "Fresh questions · Auto " +
          (both + losses) +
          "/" +
          rated.length +
          " · Draft " +
          (both + gains) +
          "/" +
          rated.length +
          " · " +
          gains +
          " gained · " +
          losses +
          " lost"
        : "No validated answers yet.") +
      " · " +
      (records.length - rated.length) +
      " excluded";
    history.replaceChildren(
      ...records.map(({ check, rating }, i) => {
        const row = make("li", check.question + " · " + rating + " ");
        const remove = make("button", "Remove");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove validation " + (i + 1));
        remove.onclick = () => {
          records.splice(i, 1);
          redraw();
          question.focus();
        };
        row.append(remove);
        return row;
      }),
    );
  };
  function discard() {
    prompts.replaceChildren();
    notice.textContent = "";
  }
  form.oninput = discard;
  form.onsubmit = (e) => {
    e.preventDefault();
    discard();
    const { parts, auto, checks } = snapshot();
    const check = {
      index: message.selectedIndex,
      question: question.value.trim(),
      phrase: phrase.value.trim(),
    };
    const error = validationError(
      check,
      [...checks, ...records.map((r) => r.check)],
      parts,
    );
    if (error) {
      notice.textContent = error;
      return;
    }
    const original = answerPair(parts, check),
      baseline = answerPair(auto, check);
    const text = make("textarea");
    text.readOnly = true;
    text.setAttribute("aria-label", "Validation input");
    text.hidden = true;
    const choices = make("div");
    for (const [name, value] of [
      ["Original prompt", () => readerPrompt(original, "original")],
      ["Auto prompt", () => readerPrompt(baseline, "draft")],
      ["Draft prompt", () => readerPrompt(original, "draft")],
      ["Auto Mac input", () => JSON.stringify(baseline)],
      ["Draft Mac input", () => JSON.stringify(original)],
    ] as const) {
      const button = make("button", name);
      button.type = "button";
      button.onclick = () => {
        text.value = value();
        text.hidden = false;
        text.focus();
        text.select();
      };
      choices.append(button);
    }
    const label = make("label", "Which versions answered correctly? ");
    const rating = make("select");
    rating.setAttribute("aria-label", "Which versions answered correctly?");
    for (const name of [
      "Choose a result",
      "Both drafts",
      "Auto only",
      "Draft only",
      "Neither draft",
      "Original failed",
    ])
      rating.add(new Option(name, name));
    label.append(rating);
    const save = make("button", "Record validation");
    save.type = "button";
    save.disabled = true;
    rating.onchange = () => {
      save.disabled = !rating.selectedIndex;
    };
    save.onclick = () => {
      if (!rating.selectedIndex) return;
      records.push({ check, rating: rating.value });
      discard();
      question.value = phrase.value = "";
      redraw();
      question.focus();
    };
    prompts.append(
      make(
        "small",
        "Use three isolated chats or run each Mac input separately. Exclude the question if the original fails. Check private text before sharing.",
      ),
      choices,
      text,
      label,
      save,
    );
    choices.querySelector("button")?.focus();
  };
  panel.append(
    make("summary", "Validate with fresh questions"),
    make(
      "small",
      "After all edits, compare Auto and Draft on new facts. These results stay separate from recovery. Changing the draft, target or guided checks clears them.",
    ),
    form,
    notice,
    prompts,
    score,
    history,
  );
  panel.ontoggle = () => {
    if (!panel.open) discard();
  };
  function reset(parts?: Part[]) {
    const had = records.length > 0;
    records.length = 0;
    discard();
    question.value = phrase.value = "";
    if (parts) {
      panel.open = false;
      message.replaceChildren(
        ...parts.map(
          (p, i) =>
            new Option("Message " + (i + 1) + " · " + p.role, String(i)),
        ),
      );
    } else if (had)
      notice.textContent =
        "Draft or checks changed. Validate again using new questions.";
    redraw();
  }
  return { panel, reset };
}
