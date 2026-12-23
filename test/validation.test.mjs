import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validationQuestions,
  validateDraft,
  benchmark,
  protectedRecovery,
} from "../tools/benchmark.mjs";
import { validationError } from "../dist/validation.js";
import { answerOptions, locateEvidence } from "../dist/answer.js";
import { readParts, estimate, handoff } from "../dist/plan.js";
import { renderRanges } from "../dist/excerpt.js";

const check = {
  index: 0,
  phrase: "Station 9",
  question: "Which depot accepts deliveries?",
};
const messages = [
  {
    role: "assistant",
    content:
      "Before. " +
      "A".repeat(460) +
      "\n## Express freight\nUse Station 9. Freight access requires a permit.\n" +
      "B".repeat(460) +
      "\nAfter.",
  },
  { role: "assistant", content: "Done." },
];
function parts() {
  const parts = readParts(messages),
    p = parts[0];
  const ranges = [
    { start: 0, end: 7 },
    { start: p.text.length - 6, end: p.text.length },
  ];
  Object.assign(p, {
    mode: "shorten",
    ranges,
    brief: renderRanges(p.text, ranges),
  });
  return parts;
}
test("a heading breaks a tie only when it uniquely identifies the passage", () => {
  const text =
    "## Express freight\nUse Station 9.\n## Local service\nUse Station 9.";
  const q = { ...check, question: "Which stop for express freight?" };
  assert.deepEqual(locateEvidence(text, q), {
    start: text.indexOf(check.phrase),
    method: "heading match",
  });
  assert.equal(
    locateEvidence(text.replace("Local service", "Express freight"), q),
    undefined,
  );
  assert.equal(
    locateEvidence(text, { ...q, question: "Which stop for freight?" }),
    undefined,
  );
});
test("shorter complete assertions fit tight budgets and all cost estimates include overhead", () => {
  const input = parts(),
    before = estimate(handoff(input));
  const plan = answerOptions(input, check, "Original only", 1024);
  const [first] = plan.options;
  assert.equal(first.kind, "sentence");
  assert.ok(first.parts[0].brief.includes("Use Station 9."));
  assert.ok(
    plan.options.some(
      (o) =>
        o.kind === "heading" && o.parts[0].brief.includes("## Express freight"),
    ),
  );
  assert.ok(
    plan.options.some(
      (o) =>
        o.kind === "explanation" &&
        o.parts[0].brief.includes("requires a permit."),
    ),
  );
  assert.deepEqual(
    plan.options.map((o) => o.cost),
    plan.options.map((o) => o.cost).sort((a, b) => a - b),
  );
  for (const o of plan.options)
    assert.equal(o.cost, estimate(handoff(o.parts)) - before);
  const tight = answerOptions(input, check, "Original only", first.after);
  assert.equal(tight.options[0].after, first.after);
  assert.ok(tight.options.every((o) => o.after <= first.after));
  assert.equal(
    answerOptions(input, check, "Original only", first.after - 1).options
      .length,
    0,
  );
});
test("the lowest cost option has to pass the reader before it earns credit", () => {
  const input = parts(),
    trial = {
      i: 0,
      quiz: { question: check.question, answer: check.phrase },
      status: "failed",
      original: input[0].text,
      draft: input[0].brief,
    };
  const { stats } = protectedRecovery(input, [trial], 1024, (_, p) => ({
    status: p.draft.includes("permit") ? "pass" : "failed",
  }));
  assert.ok(stats.attempts > 1);
  assert.equal(stats.cheapest, 0);
  assert.equal(stats.accepted, 1);
  assert.equal(stats.tokensPerRecovery, stats.delta);
  assert.equal(stats.maxRepairTokens, stats.delta);
});
test("manual validation excludes reused questions, reused keys and leaked answers", () => {
  const fresh = {
    index: 0,
    question: "What does freight access require?",
    phrase: "a permit",
  };
  assert.equal(validationError(fresh, [check], parts()), undefined);
  for (const invalid of [
    { phrase: "Station 9" },
    { question: "Which DEPOT accepts deliveries!" },
    { question: "Is a permit required?" },
    { phrase: "not in the record" },
  ])
    assert.ok(validationError({ ...fresh, ...invalid }, [check], parts()));
});
test("validation generation uses only the original, filters duplicates and never retries a repair", () => {
  const input = parts(),
    original = structuredClone(input),
    trials = [{ quiz: { question: check.question, answer: check.phrase } }];
  let n = 0;
  const { counts, questions } = validationQuestions(
    input,
    trials,
    (mode, p) => {
      assert.equal(mode, "--generate");
      assert.equal(p.draft, "");
      assert.equal(p.original, input[0].text);
      assert.ok(p.original.includes(p.focus));
      n++;
      const quiz = {
        answer: n === 1 ? check.phrase : "permit",
        question: n === 2 ? check.question : "What document is required?",
      };
      return { status: "validated", quiz };
    },
  );
  assert.equal(counts.validationProbes, n);
  assert.ok(n <= 10 && n >= 3);
  assert.equal(counts.validationUnavailable, 0);
  assert.equal(counts.validationValid, 1);
  assert.equal(questions[0].quiz.answer, "permit");
  assert.deepEqual(input, original);
});
test("paired scoring exposes a loss even if another fresh question improves", () => {
  const before = parts(),
    after = readParts(messages);
  const questions = ["gain", "loss", "unavailable"].map((question) => ({
    i: 0,
    quiz: { question, answer: "private" },
  }));
  const stats = validateDraft(before, after, questions, (_, p) => {
    const changed = p.draft === p.original;
    if (changed && p.quiz.question === "unavailable") throw Error();
    return {
      status: changed === (p.quiz.question === "gain") ? "pass" : "failed",
    };
  });
  assert.deepEqual(stats, {
    validationScored: 2,
    validationBefore: 1,
    validationAfter: 1,
    validationGained: 1,
    validationLost: 1,
    validationEdited: 2,
    validationErrors: 1,
  });
  assert.ok(!JSON.stringify(stats).includes("private"));
});
test("a validation failure is reported separately and cannot guide another change", () => {
  const initial = [{ i: 0, focus: "Use Station 9." }];
  let reserved = false;
  const result = benchmark(messages, {
    initial,
    goal: 1,
    holdout: 1,
    reader: (mode, p) => {
      if (mode === "--probe")
        return {
          status: "failed",
          quiz: { question: check.question, answer: check.phrase },
        };
      if (mode === "--generate") {
        reserved = true;
        return {
          status: "validated",
          quiz: { question: "What document is required?", answer: "permit" },
        };
      }
      if (reserved) {
        assert.equal(p.quiz.answer, "permit");
        return { status: "failed" };
      }
      assert.equal(p.quiz.answer, check.phrase);
      return { status: "pass" };
    },
  });
  assert.equal(result.validationValid, 1);
  assert.equal(result.validationAfter, 0);
  assert.equal(result.validationScored, 1);
  assert.equal(result.correct, 1);
  assert.equal(result.accepted, 1);
  assert.ok(Object.values(result).every(Number.isInteger));
});
test("a full reply is a budgeted last resort, subject to previous answer checks", () => {
  const input = parts(),
    p = input[0],
    start = p.text.indexOf(check.phrase);
  p.ranges.splice(1, 0, { start, end: start + check.phrase.length });
  p.brief = renderRanges(p.text, p.ranges);
  const target = estimate(handoff(readParts(messages)));
  const last = answerOptions(input, check, "Original only", target).options.at(
    -1,
  );
  assert.equal(last.kind, "full reply");
  assert.equal(last.parts[0].mode, "keep");
  assert.equal(last.after, target);
  assert.ok(
    !answerOptions(input, check, "Original only", target - 1).options.some(
      (o) => o.kind === "full reply",
    ),
  );
  const trials = [
    { question: check.question, answer: check.phrase },
    { question: "What opens it?", answer: "Before." },
  ].map((quiz, i) => ({
    i: 0,
    quiz,
    status: i ? "pass" : "failed",
    original: p.text,
    draft: p.brief,
  }));
  for (const safe of [true, false]) {
    const { stats } = protectedRecovery(input, trials, target, (_, t) => ({
      status:
        t.draft === p.text && (t.quiz.question === check.question || safe)
          ? "pass"
          : "failed",
    }));
    assert.equal(stats.fullReplies, Number(safe));
    assert.equal(stats.fullTokens, safe ? last.cost : 0);
    assert.equal(stats.regressions, Number(!safe));
    assert.equal(stats.lost, 0);
  }
});
