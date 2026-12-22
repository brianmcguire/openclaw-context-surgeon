import test from "node:test";
import assert from "node:assert/strict";
import { findDetails, detailBudget, detailShape } from "../dist/details.js";
import { smartExcerpt } from "../dist/excerpt.js";
import { readParts, review, trim, automaticBaseline } from "../dist/plan.js";

const noise = "A routine update. ".repeat(110);
const lines = [
  ["Correction", "Correction: replace the blue proof with the red proof."],
  ["Constraint", "Never sign without approval."],
  ["Deadline", "Submit by Friday at 15:30."],
  ["Decision", "We decided to use the west route."],
  ["Commitment", "Alex will collect the shipment."],
  ["Quantity", "Send 45 licenses for $399."],
  ["Risk", "The backup failed overnight."],
];

test("recognize and keep distinct facts away from the beginning and end", () => {
  const text =
    lines.map(([, line]) => noise + "\n" + line + "\n").join("") + noise;
  const brief = smartExcerpt(text);
  for (const [kind, line] of lines) {
    assert.ok(
      findDetails(line).some((d) => d.kinds.includes(kind)),
      kind,
    );
    assert.ok(brief.includes(line), kind);
  }
  assert.ok(brief.length < text.length / 2);
});

test("allocate additional room for distinct facts rather than repeated status text", () => {
  const dense = lines.map(([, line]) => line).join("\n") + noise;
  const sparse = noise.repeat(2).slice(0, dense.length);
  const budget = (t) => detailBudget(t, findDetails(t), t.length).limit;
  assert.ok(budget(dense) > budget(sparse));
  assert.ok(smartExcerpt(dense).length > smartExcerpt(sparse).length);
});

test("preserve a changed quantity in a repeated inventory", () => {
  const text = Array.from(
    { length: 120 },
    (_, i) => "Order " + i + " contains " + (i === 13 ? 37 : 10) + " units.",
  ).join("\n");
  assert.match(smartExcerpt(text), /Order 13 contains 37 units\./);
});

test("distinguish full prices and counts with the same first digit", () => {
  for (const [ordinary, changed] of [
    ["$1,200.40", "$1,200.45"],
    ["Qty: 120", "Qty: 125"],
  ]) {
    const row = (i, amount) => "Invoice " + i + " · " + amount;
    const shape = (i, amount) => detailShape(findDetails(row(i, amount))[0]);
    assert.equal(shape(12, ordinary), shape(14, ordinary));
    assert.notEqual(shape(12, ordinary), shape(13, changed));
    const text = Array.from({ length: 150 }, (_, i) =>
      row(i, i === 13 ? changed : ordinary),
    ).join("\n");
    assert.ok(smartExcerpt(text).includes(row(13, changed)));
  }
});

test("keep changed dates and amounts or surface each omitted passage", () => {
  const lines = Array.from(
    { length: 110 },
    (_, i) =>
      "We will deliver " +
      (i + 10) +
      " copies by Friday for $" +
      (500 + i) +
      ".",
  );
  const parts = trim(
    readParts([
      { role: "assistant", content: lines.join("\n") },
      { role: "assistant", content: "OK" },
    ]),
  );
  const r = review(parts);
  assert.ok(r.omissions.length > 0);
  for (const line of lines)
    assert.ok(
      parts[0].brief.includes(line) ||
        r.omissions.some((d) => d.index === 0 && d.quote === line),
    );
  assert.equal(
    new Set(r.omissions.map((d) => d.quote)).size,
    r.omissions.length,
  );
  parts[0].mode = "pin";
  assert.deepEqual(review(parts).omissions, []);
});

test("manual edits, cuts and identical facts in other messages are checked independently", () => {
  const full = "Do not deploy until Friday.";
  const parts = readParts([
    { role: "assistant", content: full },
    { role: "user", content: full },
  ]);
  const baseline = automaticBaseline(parts);
  parts[0].mode = "shorten";
  parts[0].brief = "Deploy until Friday.";
  assert.deepEqual(
    review(parts).omissions.map((d) => d.quote),
    [full],
  );
  parts[1].mode = "cut";
  assert.deepEqual(
    review(parts).omissions.map((d) => d.index),
    [0, 1],
  );
  assert.deepEqual(review(parts).affected, [2]);
  assert.deepEqual(review(baseline).omissions, []);
  parts[0].brief = full;
  assert.deepEqual(
    review(parts).omissions.map((d) => d.index),
    [1],
  );
});

test("long single paragraphs and emoji use source offsets and catch late commitments", () => {
  const t =
    "🎨 ".repeat(500) +
    "never upload without approval " +
    "more ".repeat(300) +
    "I’ll deliver 30 units tomorrow " +
    "tail ".repeat(500);
  const details = findDetails(t);
  assert.ok(details.length >= 2);
  for (const d of details)
    assert.equal(Array.from(t).slice(d.start, d.end).join("").trim(), d.quote);
  const output = smartExcerpt(t);
  assert.ok(output.includes("never upload without approval"));
  assert.ok(output.includes("I’ll deliver 30 units tomorrow"));
  assert.ok(output.isWellFormed());
});

test("long, information-rich replies remain bounded and preserve the ending", () => {
  const t = Array.from(
    { length: 150 },
    (_, i) =>
      "Decision " + i + ": we will ship " + (i + 1) + " packages on Monday.",
  ).join("\n");
  const out = smartExcerpt(t);
  assert.ok(Array.from(out).length <= 2160);
  assert.ok(out.endsWith(t.slice(-150)));
});
