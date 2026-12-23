// Build first. No gateway, logs, model text or identifiers in this report.
import { execFileSync } from "node:child_process";
import { readParts, content, handoff, estimate } from "../dist/plan.js";
import { automaticWithRecovery, suggestTarget } from "../dist/recovery.js";
import { recoveryTrial, diagnosis } from "../dist/answer.js";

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
  const trials = [];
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
    trials.push({ i, quiz, status, draft, original, focus });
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
  }
  const run = protectedRecovery(parts, trials, target, reader);
  Object.assign(report, run.stats);
  return report;
}

export function protectedRecovery(parts, trials, target, reader = localReader) {
  const stats = {
    expanded: 0,
    recovered: 0,
    retestErrors: 0,
    delta: 0,
    repeated: 0,
    resolved: 0,
    ambiguous: 0,
    repeatWins: 0,
    blocked: 0,
    attempts: 0,
    rejected: 0,
    regressions: 0,
    accepted: 0,
    protectedChecks: 0,
    rechecked: 0,
    correct: 0,
    lost: 0,
    missingFixed: 0,
    presentFixed: 0,
    small: 0,
    medium: 0,
    large: 0,
    extraLarge: 0,
    widest: 0,
  };
  const eligible = new Set(trials.filter((t) => t.status === "pass"));
  let merged = parts;
  const toCheck = (t) => ({
    index: t.i,
    question: t.quiz.question,
    phrase: t.quiz.answer,
    focus: t.focus,
  });
  function retry(t, draft) {
    try {
      const res = reader("--retest", {
        original: t.original,
        quiz: t.quiz,
        draft,
      });
      if (res.status === "pass" || res.status === "failed") return res.status;
    } catch {}
    stats.retestErrors++;
    return "unavailable";
  }
  for (const t of trials) {
    if (eligible.has(t)) continue;
    const check = toCheck(t);
    const guards = [...eligible].filter((g) => g.i === t.i);
    const run = recoveryTrial(merged, check, guards.map(toCheck), target);
    const repeated =
      t.original.indexOf(check.phrase) !== t.original.lastIndexOf(check.phrase);
    if (repeated) {
      stats.repeated++;
      if (run.plan.method === "ambiguous") stats.ambiguous++;
      else stats.resolved++;
    }
    if (!run.current()) {
      stats.blocked++;
      continue;
    }
    stats.expanded++;
    for (let stage; (stage = run.current());) {
      if (!stage.position) stats.attempts++;
      else stats.protectedChecks++;
      const test = stage.position ? guards[stage.position - 1] : t;
      run.rate(retry(test, content(stage.candidate.parts[t.i])));
    }
    stats.rejected += run.misses;
    stats.regressions += run.losses;
    if (!run.accepted) continue;
    merged = run.accepted.parts;
    stats.accepted++;
    stats[
      {
        32: "small",
        80: "medium",
        160: "large",
        320: "extraLarge",
        640: "widest",
      }[run.accepted.radius]
    ]++;
    eligible.add(t);
    // Another pending question may already be fixed. Preserve it too.
    for (const other of trials) {
      if (
        other.i === t.i &&
        !eligible.has(other) &&
        retry(other, content(merged[t.i])) === "pass"
      )
        eligible.add(other);
    }
  }
  stats.delta = estimate(handoff(merged)) - estimate(handoff(parts));
  for (const t of trials) {
    const final = content(merged[t.i]);
    let outcome = t.status;
    if (final !== t.draft) {
      stats.rechecked++;
      outcome = retry(t, final);
    }
    if (outcome === "pass") {
      stats.correct++;
      if (t.status === "failed") {
        stats.recovered++;
        stats[
          t.draft.includes(t.quiz.answer) ? "presentFixed" : "missingFixed"
        ]++;
        if (
          t.original.indexOf(t.quiz.answer) !==
          t.original.lastIndexOf(t.quiz.answer)
        )
          stats.repeatWins++;
      }
    } else if (t.status === "pass") stats.lost++;
  }
  return { parts: merged, stats };
}
