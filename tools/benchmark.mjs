// Build first. No gateway, logs, model text or identifiers in this report.
import { execFileSync } from "node:child_process";
import { readParts, content, handoff, estimate } from "../dist/plan.js";
import { automaticWithRecovery, suggestTarget } from "../dist/recovery.js";
import { recoverAnswer, diagnosis } from "../dist/answer.js";

export function windows(parts) {
  const indices = parts
    .map((p, i) => i)
    .filter((i) => parts[i].mode === "shorten" && parts[i].text.length <= 7800)
    .sort((i, j) => parts[j].text.length - parts[i].text.length);
  const output = [];
  // Spread samples over long messages and multiple positions within each.
  const pool = indices.map((i) => ({ i, used: 0 }));
  for (let slot = 0; slot < 24 && pool.length; slot++) {
    pool.sort(
      (a, b) =>
        parts[b.i].text.length / (1 + b.used) -
        parts[a.i].text.length / (1 + a.used),
    );
    const pick = pool[0],
      i = pick.i;
    let n = ++pick.used,
      f = 0,
      w = 0.5;
    while (n) {
      if (n % 2) f += w;
      n = Math.floor(n / 2);
      w /= 2;
    }
    const chars = Array.from(parts[i].text),
      at = Math.floor(chars.length * f);
    const focus = chars.slice(Math.max(0, at - 210), at + 210).join("");
    if (!output.some((x) => x.focus === focus)) output.push({ i, focus });
  }
  return output;
}
export function localReader(mode, data) {
  const response = execFileSync(process.env.CS_READER, [mode], {
    input: JSON.stringify(data),
    timeout: 90000,
    stdio: ["pipe", "pipe", "ignore"],
  });
  return JSON.parse(response.toString());
}
export function benchmark(
  messages,
  { reader = localReader, goal = 12, initial = [], max = 20, baseline } = {},
) {
  const source = readParts(messages),
    target = suggestTarget(source).suggested;
  if (!target) throw Error("No preset fits");
  const parts = automaticWithRecovery(source, target);
  if (baseline && handoff(parts) !== baseline(target))
    throw Error("Baseline changed");
  const seen = new Set(),
    windowsSeen = new Set();
  const report = {
    target,
    original: estimate(handoff(source)),
    draft: estimate(handoff(parts)),
    attempted: 0,
    invalid: 0,
    inconclusive: 0,
    duplicates: 0,
    unavailable: 0,
    valid: 0,
    firstPass: 0,
    missing: 0,
    incorrect: 0,
    expanded: 0,
    recovered: 0,
    retestErrors: 0,
    delta: 0,
  };
  for (const { i, focus } of [...initial, ...windows(parts)]) {
    if (report.valid >= goal || report.attempted >= max) break;
    if (windowsSeen.has(focus)) continue;
    windowsSeen.add(focus);
    const original = source[i].text,
      draft = content(parts[i]);
    report.attempted++;
    let result;
    try {
      result = reader("--probe", { original, draft, focus });
    } catch {
      report.unavailable++;
      continue;
    }
    const { quiz, status } = result;
    if (status === "inconclusive") {
      report.inconclusive++;
      continue;
    }
    if (
      !["pass", "failed"].includes(status) ||
      !quiz?.answer?.trim() ||
      !quiz.question?.trim() ||
      !focus.includes(quiz.answer) ||
      !original.includes(quiz.answer) ||
      quiz.question.toLowerCase().includes(quiz.answer.toLowerCase())
    ) {
      report.invalid++;
      continue;
    }
    const key = quiz.question.trim().toLowerCase();
    if (seen.has(key)) {
      report.duplicates++;
      continue;
    }
    seen.add(key);
    report.valid++;
    if (status === "pass") {
      report.firstPass++;
      continue;
    }
    if (
      diagnosis("Original only", draft.includes(quiz.answer)) ===
      "Missing context"
    )
      report.missing++;
    else report.incorrect++;
    // Each intervention starts from the same unmodified Auto draft.
    const repair = recoverAnswer(
      parts,
      { index: i, question: quiz.question, phrase: quiz.answer },
      "Original only",
      target,
    );
    if (!repair.changed) continue;
    report.expanded++;
    report.delta += repair.after - repair.before;
    try {
      const res = reader("--retest", {
        original,
        quiz,
        draft: content(repair.parts[i]),
      });
      if (res.status === "pass") report.recovered++;
      else if (res.status !== "failed") report.retestErrors++;
    } catch {
      report.retestErrors++;
    }
  }
  return report;
}
