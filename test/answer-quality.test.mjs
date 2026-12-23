import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diagnosis,
  answerOptions,
  recoveryTrial,
  locateEvidence,
  answerPair,
  answerReview,
} from "../dist/answer.js";
import { readParts, estimate, handoff } from "../dist/plan.js";
import { renderRanges } from "../dist/excerpt.js";
import { benchmark, windows, protectedRecovery } from "../tools/benchmark.mjs";
const check = { index: 0, phrase: "copper lane", question: "Which route?" };
const text =
  "Start here. " +
  "💡".repeat(410) +
  "Take copper lane after the rain. " +
  "🛤".repeat(430) +
  "End here.";
function parts(kept = false) {
  const out = readParts([
    { role: "assistant", content: text },
    { role: "user", content: "Continue" },
    { role: "assistant", content: "Done." },
  ]);
  const ranges = [
    { start: 0, end: 11 },
    { start: text.length - 9, end: text.length },
  ];
  const start = text.indexOf(check.phrase);
  if (kept) ranges.splice(1, 0, { start, end: start + check.phrase.length });
  Object.assign(out[0], {
    mode: "shorten",
    ranges,
    brief: renderRanges(text, ranges),
  });
  return out;
}
test("only baseline-passing questions can indicate a loss", () => {
  assert.equal(diagnosis("Both correct", false), "Preserved");
  assert.equal(diagnosis("Original only", true), "Incorrect answer");
  assert.equal(diagnosis("Original only", false), "Missing context");
  for (const outcome of [
    "Neither correct",
    "Draft only",
    "Both correct",
    "Unrated",
  ]) {
    const ps = parts();
    assert.equal(answerOptions(ps, check, outcome, 1024).options.length, 0);
    if (outcome === "Neither correct" || outcome === "Draft only")
      assert.equal(diagnosis(outcome, true), "Inconclusive");
  }
});
for (const kept of [true, false])
  test(
    "expand evidence without changing Auto or carrying over a stale answer, retained=" +
      kept,
    () => {
      const ps = parts(kept),
        r = answerReview(),
        copy = structuredClone(ps);
      r.rate(check, answerPair(ps, check), "Original only");
      const [repair] = answerOptions(ps, check, "Original only", 1024).options;
      assert.ok(repair);
      assert.ok(
        repair.parts[0].brief.includes("Take copper lane after the rain."),
      );
      assert.ok(repair.parts[0].brief.isWellFormed());
      assert.equal(repair.after, estimate(handoff(repair.parts)));
      assert.equal(r.summary(repair.parts, [check]).rated, 0);
      assert.equal(repair.parts[1], ps[1]);
      assert.deepEqual(ps, copy);
    },
  );
test("budget includes headings and never expands an over-budget handoff", () => {
  const ps = parts(),
    n = estimate(handoff(ps));
  for (const target of [n - 1, n, 0, NaN, Infinity])
    assert.equal(
      answerOptions(ps, check, "Original only", target).options.length,
      0,
    );
  const { options } = answerOptions(ps, check, "Original only", n + 44);
  assert.ok(options.length && options.every((c) => c.after <= n + 44));
});
test("respect pins, edits, cuts, last replies, user text and ambiguous matches", () => {
  for (const mutate of [
    (p) => (p.mode = "pin"),
    (p) => (p.mode = "cut"),
    (p) => (p.brief += "edit"),
    (p) => (p.ranges = undefined),
    (p) => (p.role = "user"),
  ]) {
    const ps = parts();
    mutate(ps[0]);
    assert.equal(
      answerOptions(ps, check, "Original only", 1024).options.length,
      0,
    );
  }
  assert.equal(
    answerOptions(parts().slice(0, 1), check, "Original only", 1024).options
      .length,
    0,
  );
  for (const phrase of ["💡", "none", "  "])
    assert.equal(
      answerOptions(parts(), { ...check, phrase }, "Original only", 1024)
        .options.length,
      0,
    );
});
const messages = [
  {
    role: "assistant",
    content: Array.from(
      { length: 52 },
      (_, i) =>
        "Station " + i + " | The blue parcel follows the river to the bridge.",
    ).join("\n"),
  },
  { role: "assistant", content: "Done." },
];
test("sampling is deterministic, bounded and ignores unshortened text", () => {
  const ps = parts();
  assert.deepEqual(windows(ps), windows(ps));
  assert.ok(windows(ps).length >= 12);
  for (const w of windows(ps))
    assert.ok(w.i === 0 && text.includes(w.focus) && w.focus.isWellFormed());
  assert.equal(windows(readParts(messages)).length, 0);
});
test("count invalid, duplicate and inconclusive probes separately, never expose content", () => {
  let n = 0;
  const reader = () => {
    n++;
    if (n === 1) return { status: "inconclusive" };
    if (n === 2) return { status: "invalid" };
    if (n === 3) throw Error();
    return {
      status: "pass",
      quiz: { question: "Which color?", answer: "blue" },
    };
  };
  const r = benchmark(messages, { reader, max: 6 });
  assert.deepEqual(
    [
      r.attempted,
      r.inconclusive,
      r.invalid,
      r.unavailable,
      r.duplicates,
      r.firstPass,
      r.valid,
    ],
    [6, 1, 1, 1, 2, 1, 1],
  );
  assert.ok(Object.values(r).every(Number.isInteger));
});
test("a changed draft alone cannot count as a successful answer", () => {
  const initial = Array.from({ length: 52 }, (_, i) => ({
    i: 0,
    focus: "Station " + i + " |",
  }));
  for (const status of ["pass", "failed", "error"]) {
    let calls = 0;
    const reader = (mode, p) => {
      if (mode === "--probe")
        return {
          status: "failed",
          quiz: { question: "What is the identifier?", answer: p.focus },
        };
      calls++;
      assert.ok(p.draft.includes(p.quiz.answer));
      return { status };
    };
    const r = benchmark(messages, { initial, reader, goal: 1, holdout: 0 });
    assert.equal(calls, r.attempts + r.rechecked);
    assert.equal(r.accepted, Number(status === "pass"));
    assert.equal(r.expanded, 1);
    assert.equal(r.firstPass, 0);
    assert.equal(r.recovered, Number(status === "pass"));
    assert.equal(r.retestErrors, Number(status === "error"));
  }
});

test("repeated evidence uses its source window or a decisive question match and refuses ties", () => {
  const text =
    "First gate · copper lane for freight.\nSecond gate · copper lane for express buses.";
  assert.equal(locateEvidence(text, check), undefined);
  assert.equal(
    locateEvidence(text, { ...check, focus: text.split("\n")[1] }).start,
    text.lastIndexOf(check.phrase),
  );
  assert.equal(
    locateEvidence(text, {
      ...check,
      question: "Which route for express buses?",
    }).start,
    text.lastIndexOf(check.phrase),
  );
  assert.equal(
    locateEvidence(text, { ...check, question: "Which gate?" }),
    undefined,
  );
  assert.equal(
    locateEvidence(text, { ...check, focus: "invented copper lane" }),
    undefined,
  );
  assert.equal(
    locateEvidence(text, {
      ...check,
      question: "Which freight route?",
      focus: text.split("\n")[0],
    }).start,
    text.indexOf(check.phrase),
  );
});
const guard = {
  index: 0,
  question: "How does it start?",
  phrase: "Start here.",
};
test("a regression discards the trial and retries from the unmodified draft", () => {
  const input = parts(),
    original = structuredClone(input);
  const run = recoveryTrial(
    input,
    check,
    [guard, guard, { ...guard, index: 2 }],
    1024,
  );
  assert.equal(run.tests.length, 2);
  assert.equal(run.current().candidate.radius, 32);
  run.rate("pass");
  assert.equal(run.current().check, guard);
  assert.equal(run.accepted, undefined);
  run.rate("failed");
  assert.equal(run.losses, 1);
  assert.equal(run.current().check, check);
  assert.equal(run.current().candidate.radius, 80);
  run.rate("pass");
  run.rate("pass");
  assert.equal(run.accepted.radius, 80);
  assert.equal(run.current(), undefined);
  assert.deepEqual(input, original);
});
test("a wider retry requires a fresh target pass and every prior success", () => {
  const input = parts();
  const run = recoveryTrial(
    input,
    check,
    [guard, { ...guard, phrase: "End here." }],
    1024,
  );
  run.rate("failed");
  assert.equal(run.misses, 1);
  run.rate("pass");
  run.rate("pass");
  assert.equal(run.accepted, undefined);
  run.rate("unavailable");
  assert.equal(run.accepted, undefined);
  assert.equal(run.current(), undefined);
  assert.equal(run.errors, 1);
});
test("every losing repair rolls back, even when the number correct would stay constant", () => {
  const input = parts(),
    before = handoff(input);
  const run = recoveryTrial(input, check, [guard], 1024);
  while (run.current()) run.rate(run.current().position ? "failed" : "pass");
  assert.equal(run.losses, run.plan.options.length);
  assert.ok(run.losses >= 2);
  assert.equal(run.accepted, undefined);
  assert.equal(handoff(input), before);
});
test("CLI guards all prior answers, including ones sampled after the miss", () => {
  const input = parts();
  const trials = [check, guard].map(({ question, phrase }, n) => ({
    i: 0,
    quiz: { question, answer: phrase },
    original: text,
    draft: input[0].brief,
    status: n ? "pass" : "failed",
  }));
  const reader = (_, p) => ({
    status: p.quiz.question === guard.question ? "failed" : "pass",
  });
  const { parts: result, stats } = protectedRecovery(
    input,
    trials,
    1024,
    reader,
  );
  assert.equal(stats.accepted, 0);
  assert.ok(stats.regressions > 0);
  assert.equal(stats.correct, 1);
  assert.equal(stats.lost, 0);
  assert.equal(stats.delta, 0);
  assert.equal(result, input);
});
test("the final audit uses one combined draft and reports any inconsistent model answer", () => {
  const input = parts(),
    trials = [check, guard].map(({ question, phrase }, n) => ({
      i: 0,
      quiz: { question, answer: phrase },
      original: text,
      draft: input[0].brief,
      status: n ? "pass" : "failed",
    }));
  let count = 0;
  const { stats } = protectedRecovery(input, trials, 1024, () => ({
    status: ++count === 4 ? "failed" : "pass",
  }));
  assert.equal(stats.rechecked, 2);
  assert.equal(stats.lost, 1);
  assert.equal(stats.correct, 1);
});
