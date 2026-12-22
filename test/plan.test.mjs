import test from "node:test";
import assert from "node:assert/strict";
import { readParts, handoff, trim, review } from "../dist/plan.js";
const reply = { role: "assistant", content: "Long reply. ".repeat(100) };
const correction = { role: "user", content: "Wait for confirmation." };
test("only visible text, never reasoning, tool results or binary content", () => {
  assert.equal(
    handoff(
      readParts([
        null,
        { role: "tool", content: "private" },
        {
          role: "assistant",
          content: [
            { type: "thinking", text: "private" },
            { type: "text", text: "public" },
            { type: "image", data: "private" },
          ],
        },
      ]),
    ),
    "Session handoff · quoted history for reference\n\n[1 · assistant]\npublic",
  );
});
test("shorten preserves pins, user text and most recent reply", () => {
  const parts = readParts([reply, reply, correction, reply]);
  parts[0].mode = "pin";
  const edited = trim(parts);
  assert.deepEqual(
    edited.map((p) => p.mode),
    ["pin", "shorten", "keep", "keep"],
  );
  assert.equal(parts[1].mode, "keep");
  assert.deepEqual(edited, trim(edited));
  const r = review(edited);
  assert.ok(r.before > r.after);
  assert.deepEqual(r.affected, []);
  assert.match(r.draft, /Wait for confirmation/);
});
test("cut and edited user text require review, even if the draft still fits", () => {
  const parts = readParts([correction, reply, correction]);
  parts[0].mode = "cut";
  parts[2].mode = "shorten";
  parts[2].brief = "Proceed";
  assert.deepEqual(review(parts).affected, [1, 3]);
  parts[2].brief = "   ";
  assert.ok(review(parts).blank);
  assert.doesNotMatch(handoff(parts), /Wait for confirmation/);
});
test("empty handoffs have zero tokens", () => {
  assert.equal(review([]).after, 0);
  assert.equal(handoff([{ ...readParts([reply])[0], mode: "cut" }]), "");
});
test("excerpts keep complete unicode code points", () => {
  assert.equal(
    readParts([{ role: "user", content: "🎨".repeat(201) }])[0].brief,
    "🎨".repeat(200) + "…",
  );
});

import { allocation, retention, sessionUsage, estimate } from "../dist/plan.js";

test("retention checks use exact text from the selected message only", () => {
  const rows = readParts([correction, reply, correction]);
  const checks = [
    {
      index: 0,
      question: "What is blocked?",
      phrase: "Wait for confirmation.",
    },
  ];
  assert.ok(retention(rows, checks)[0].retained);
  rows[0].mode = "shorten";
  rows[0].brief = "Proceed";
  assert.equal(retention(rows, checks)[0].retained, false);
  rows[0].mode = "pin";
  assert.ok(retention(rows, checks)[0].retained);
  rows[0].mode = "cut";
  assert.equal(retention(rows, checks)[0].retained, false);
  assert.equal(retention([], checks)[0].original, false);
});
test("visible allocation always adds up to the draft, including labels", () => {
  const rows = readParts([correction, reply]);
  for (const mode of ["keep", "shorten", "pin", "cut"]) {
    rows[1].mode = mode;
    const draft = handoff(rows);
    const values = allocation(rows, draft);
    assert.ok(values.every((v) => Number.isInteger(v) && v >= 0));
    assert.equal(
      values.reduce((a, b) => a + b, 0),
      estimate(draft),
    );
    if (mode === "cut") assert.equal(values[1], 0);
  }
});
test("only fresh complete session totals are shown", () => {
  const row = {
    totalTokens: 94001,
    contextTokens: 98304,
    totalTokensFresh: true,
  };
  assert.deepEqual(sessionUsage(row), { used: 94001, limit: 98304 });
  for (const val of [
    undefined,
    {},
    { ...row, totalTokensFresh: false },
    { ...row, contextTokens: 0 },
    { ...row, totalTokens: -1 },
  ])
    assert.equal(sessionUsage(val), null);
});

import { tokenMap } from "../dist/plan.js";
test("the heatmap accounts for every category once, including pinned and cut messages", () => {
  const parts = readParts([correction, reply, correction, reply, reply]);
  parts[2].mode = "pin";
  parts[3].mode = "shorten";
  parts[4].mode = "cut";
  for (const target of [1, 2048, 98304]) {
    const map = tokenMap(parts, target);
    assert.equal(map.tiles.length, 384);
    assert.ok(map.tiles.every((n) => n >= 0 && n < 6));
    assert.equal(
      map.counts.reduce((a, b) => a + b, 0),
      Math.max(map.used, target),
    );
    assert.equal(map.used, estimate(handoff(parts)));
    assert.equal(map.counts[5], Math.max(0, target - map.used));
    assert.equal(map.counts[0], estimate(reply.content));
  }
  assert.ok(tokenMap([], 512).tiles.every((x) => x === 5));
});

import { automaticBaseline } from "../dist/plan.js";

test("Auto keeps the original excerpts when a draft is edited or pinned", () => {
  const snapshot = readParts([
    { role: "assistant", content: "Stock. ".repeat(50) + "Box 32. " + "Stock. ".repeat(150) },
    correction,
    reply,
  ]);
  const baseline = automaticBaseline(snapshot);
  const checks = ["Stock.", "Box 32"].map((phrase) => ({
    phrase, question: "Which record?", index: 0,
  }));
  const flags = (parts) => retention(parts, checks).map((row) => row.retained);
  const draft = trim(snapshot);
  assert.deepEqual(flags(baseline), [true, false]);
  draft[0].brief = "Box 32";
  assert.deepEqual(flags(draft), [false, true]);
  assert.deepEqual(flags(baseline), [true, false]);
  draft[0].mode = "pin";
  assert.deepEqual(flags(draft), [true, true]);
  assert.deepEqual(flags(baseline), [true, false]);
  draft[1].mode = "cut";
  assert.equal(baseline[1].mode, "keep");
  assert.deepEqual(automaticBaseline([]), []);
});
