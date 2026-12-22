import test from "node:test";
import assert from "node:assert/strict";
import { smartExcerpt } from "../dist/excerpt.js";
import {
  readParts,
  trim,
  automaticBaseline,
  retention,
  review,
} from "../dist/plan.js";

const filler = "Normal progress. ".repeat(50);
const assistant = (content) => ({ role: "assistant", content });
const last = assistant("Latest answer. ".repeat(90));

test("keep the opening, correction, deadline and final instruction in source order", () => {
  const final = "Wait for the signed proof before printing.";
  const text = [
    "Initial run: 500.",
    filler,
    "Correction: use 50 instead of 500.",
    filler,
    "Deadline: Friday at 15:00.",
    filler,
    final,
  ].join("\n");
  const brief = smartExcerpt(text);
  assert.ok(brief.startsWith("Initial run: 500."));
  assert.match(
    brief,
    /Correction: use 50 instead of 500\.[\s\S]*Deadline: Friday at 15:00\./,
  );
  assert.ok(brief.endsWith(final));
  assert.ok(brief.includes("\n[…]\n"));
  let offset = 0;
  for (const part of brief.split("\n[…]\n")) {
    const at = text.indexOf(part, offset);
    assert.ok(at >= offset);
    offset = at + part.length;
  }
});

test("late correction wins scarce space over earlier status lines", () => {
  const text =
    filler +
    "\n" +
    Array.from(
      { length: 120 },
      (_, i) => "Status " + i + ": version 3.5.0",
    ).join("\n") +
    "\nCorrection: do not deploy until approval.\n" +
    filler +
    "End.";
  assert.match(
    smartExcerpt(text),
    /Correction: do not deploy until approval\./,
  );
});

test("retain a warning inside a long unpunctuated passage", () => {
  const text =
    "intro ".repeat(100) +
    "never publish before legal approval " +
    "detail ".repeat(400);
  assert.match(smartExcerpt(text), /never publish before legal approval/);
});

test("preserve whole modest replies, pins, user text, manual choices and latest answer", () => {
  const original = readParts([
    assistant("a".repeat(480)),
    assistant(filler),
    assistant(filler),
    assistant(filler),
    { role: "user", content: filler },
    assistant(filler),
    last,
  ]);
  original[1].mode = "pin";
  original[2].mode = "cut";
  original[3].mode = "shorten";
  original[3].brief = "Edited.";
  const parts = trim(original);
  assert.deepEqual(
    parts.map((p) => p.mode),
    ["keep", "pin", "cut", "shorten", "keep", "shorten", "keep"],
  );
  assert.equal(parts[3].brief, "Edited.");
  assert.deepEqual(trim(parts), parts);
  assert.ok(review(parts).after < review(parts).before);
  assert.deepEqual(review(parts).affected, []);
});

test("independent checks detect an omitted line without changing the excerpt", () => {
  const text =
    filler +
    "\nThe pelican wears a scarf.\n" +
    filler.repeat(3) +
    "Final report.";
  const parts = readParts([assistant(text), last]);
  const baseline = automaticBaseline(parts);
  const draft = trim(parts);
  const checks = ["The pelican wears a scarf.", "Final report."].map(
    (phrase) => ({ index: 0, question: "What?", phrase }),
  );
  assert.deepEqual(
    retention(baseline, checks).map((r) => r.retained),
    [false, true],
  );
  draft[0].brief += "\nThe pelican wears a scarf.";
  assert.deepEqual(
    retention(draft, checks).map((r) => r.retained),
    [true, true],
  );
  assert.deepEqual(
    retention(baseline, checks).map((r) => r.retained),
    [false, true],
  );
});

test("bounded Unicode excerpts stay well formed across thresholds and large inputs", () => {
  for (const n of [481, 482, 500, 600, 750, 900, 1000, 8192, 100000]) {
    for (const unit of ["🎨", "字", "abc. ", "Version 2.1.0\n"]) {
      const text = Array.from(unit.repeat(n)).slice(0, n).join("").trimEnd();
      const excerpt = smartExcerpt(text);
      assert.ok(excerpt.isWellFormed());
      assert.ok(text.endsWith(excerpt.slice(-30)));
      if (Array.from(text).length > 480)
        assert.ok(
          Array.from(excerpt).length <= Math.min(720, Math.floor(n * 0.78)),
        );
    }
  }
});

test("stock records are kept as complete lines, including the final one", () => {
  const text =
    "The paper supplier returned the following stock records.\n" +
    Array.from(
      { length: 32 },
      (_, i) =>
        "Box " + (i + 1) + " · A3 uncoated, 120 gsm · 250 sheets in stock.",
    ).join("\n");
  const excerpt = smartExcerpt(text);
  assert.ok(excerpt.includes("Box 32 · A3"));
  assert.ok(!excerpt.includes("Box 8 · A3"));
  for (const line of excerpt.split("\n"))
    assert.ok(line === "[…]" || text.split("\n").includes(line));
});
