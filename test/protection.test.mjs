import test from "node:test";
import assert from "node:assert/strict";
import { readParts, trim, retention, handoff } from "../dist/plan.js";
import { renderRanges, selectExcerpt } from "../dist/excerpt.js";
import { findDetails } from "../dist/details.js";
import { answerPair, answerReview, readerPrompt } from "../dist/answer.js";

const lines = (n) =>
  Array.from(
    { length: n },
    (_, i) =>
      "The courtyard " +
      i +
      " overlooks a garden with many tall pine trees beside the old road.",
  );
const closing =
  "Remember to bring the original letter with you before boarding the last train. "
    .repeat(3)
    .trim();
const footer =
  "https://example.org/" +
  "x".repeat(170) +
  " https://example.org/" +
  "x".repeat(85);
test("protects closing prose before link-heavy footers while keeping the last link", () => {
  const text = [...lines(68), closing, footer].join("\n");
  const p = selectExcerpt(text, findDetails(text));
  assert.ok(p.reasons.includes("Closing passage"));
  assert.ok(p.brief.includes(closing));
  assert.ok(p.brief.endsWith(footer.split(" ")[1]));
  const shorter = text.replace(
    footer,
    footer.replace("x".repeat(170), "x".repeat(70)),
  );
  const intact = selectExcerpt(shorter, findDetails(shorter));
  assert.ok(intact.brief.endsWith(shorter.slice(shorter.indexOf(closing))));
  assert.equal(renderRanges(text, p.ranges), p.brief);
  assert.ok(p.brief.length <= Math.min(text.length * 0.94, 2952));
});
test("ranking keeps the matched answer without dropping neutral numbered records", () => {
  const rows = lines(36);
  rows[12] = "The shipping fee covers both parcels and nearby villages.";
  const text = rows.join("\n");
  const plain = selectExcerpt(text, findDetails(text));
  const focused = selectExcerpt(
    text,
    findDetails(text),
    "What is the delivery cost?",
  );
  assert.ok(focused.reasons.includes("Protected detail"));
  assert.ok(focused.reasons.includes("Request match"));
  assert.ok(focused.brief.includes(rows[12]));
  for (const row of rows.filter((line) => plain.brief.includes(line)))
    assert.ok(focused.brief.includes(row));
});
test("ending refinements preserve Unicode, the source order and the savings bound", () => {
  for (const n of [8, 17, 59, 99]) {
    const text = [...lines(n), "🛤️ " + closing, footer].join("\r\n");
    const p = selectExcerpt(text, findDetails(text));
    assert.equal(p.brief, renderRanges(text, p.ranges));
    assert.ok(p.brief.isWellFormed());
    assert.ok([...p.brief].length <= Math.floor([...text].length * 0.94));
    assert.ok(
      p.ranges.every((s, i) => i === 0 || s.start > p.ranges[i - 1].end),
    );
  }
});
const check = { question: "Which gate?", phrase: "green gate", index: 0 };
const example = () =>
  readParts([
    { role: "assistant", content: "Use the green gate." },
    { role: "user", content: "Unrelated private message" },
  ]);
test("reader prompts isolate the requested message and withhold the other version and key", () => {
  const parts = example();
  parts[0].mode = "shorten";
  parts[0].brief = "Use an entrance.";
  const pair = answerPair(parts, check);
  assert.deepEqual(pair, {
    question: "Which gate?",
    original: "Use the green gate.",
    draft: "Use an entrance.",
  });
  assert.ok(!readerPrompt(pair, "draft").includes(check.phrase));
  assert.ok(!readerPrompt(pair, "original").includes(pair.draft));
  assert.throws(() => answerPair(parts, { ...check, index: 1 }));
  parts[0].mode = "cut";
  assert.equal(answerPair(parts, check).draft, "");
});
test("human answer ratings cannot change the draft or its phrase scores", () => {
  const ps = example(),
    r = answerReview();
  ps[0].mode = "shorten";
  ps[0].brief = "Use the gate painted green.";
  const original = handoff(ps);
  assert.deepEqual(r.summary(ps, [check]), {
    rated: 0,
    original: 0,
    draft: 0,
    both: 0,
  });
  r.rate(check, answerPair(ps, check), "Both correct");
  assert.deepEqual(r.summary(ps, [check]), {
    rated: 1,
    original: 1,
    draft: 1,
    both: 1,
  });
  assert.equal(retention(ps, [check])[0].retained, false);
  assert.equal(handoff(ps), original);
});
test("ratings follow their check and expire after edits, removal or clearing the session", () => {
  const ps = trim(example()),
    r = answerReview();
  const pair = answerPair(ps, check);
  r.rate(check, pair, "Original only");
  assert.equal(r.summary(ps, [check]).draft, 0);
  ps[0].mode = "cut";
  assert.equal(r.summary(ps, [check]).rated, 0);
  r.rate(check, answerPair(ps, check), "Neither correct");
  assert.equal(r.summary(ps, [check]).rated, 1);
  assert.equal(r.summary(ps, []).rated, 0);
  r.rate(check, pair, "Draft only");
  r.clear();
  assert.equal(r.get(check), "Unrated");
});
