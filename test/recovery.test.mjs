import test from "node:test";
import assert from "node:assert/strict";
import { automaticWithRecovery, recover } from "../dist/recovery.js";
import { handoff, readParts, estimate, trim, retention } from "../dist/plan.js";
const input = (...lines) =>
  readParts(
    [...lines, "Latest reply."].map((content) => ({
      role: "assistant",
      content,
    })),
  );
const size = (p) => estimate(handoff(p));
const check = (phrase, index = 0) => ({ phrase, index, question: "Retained?" });
function shortened(...missing) {
  const head = "🎨 Intro.",
    tail = "Finished.";
  const text = [head, ...missing, tail].join("\n");
  const p = input(text);
  Object.assign(p[0], {
    mode: "shorten",
    brief: head + "\n[…]\n" + tail,
    ranges: [
      { start: 0, end: head.length },
      { start: text.length - tail.length, end: text.length },
    ],
  });
  return p;
}
test("recover within exact formatted budget, retain the original and leave over-budget drafts unchanged", () => {
  const p = shortened("Never send without permission.");
  const original = structuredClone(p);
  const cap = recover(p, 999).after;
  const yes = recover(p, cap);
  assert.equal(yes.after, cap);
  assert.equal(yes.changes.length, 1);
  assert.equal(yes.after, size(yes.parts));
  assert.deepEqual(p, original);
  assert.deepEqual(recover(yes.parts, cap).parts, yes.parts);
  for (const limit of [cap - 1, 1, 0, NaN, -10]) {
    const no = recover(p, limit);
    assert.deepEqual(no.parts, p);
    assert.equal(no.tooLarge, 1);
  }
});
test("honor restrictions first, skip oversized candidates and fit smaller ones", () => {
  const rule =
    "Never ship without the signed approval of the print supervisor.";
  const promise = "I will review.";
  const p = shortened(rule, "Unrelated notes.", promise);
  const first = recover(p, 500).changes;
  assert.equal(first[0].quote, rule);
  let one = false,
    other = false;
  for (let limit = size(p); limit < 500; limit++) {
    const result = recover(p, limit);
    assert.ok(result.after <= limit);
    assert.equal(result.after, size(result.parts));
    if (result.changes.length === 1) {
      if (result.changes[0].quote === rule) one = true;
      if (result.changes[0].quote === promise) other = true;
    }
    if (result.changes.length === 2) break;
  }
  assert.ok(one && other);
});
test("no automatic replacement of edited excerpts, pins, cuts, user text or latest reply", () => {
  const rule = "Never upload.";
  const checks = [check(rule)];
  for (const mode of ["pin", "cut", "keep"]) {
    const p = shortened(rule);
    p[0].mode = mode;
    assert.deepEqual(recover(p, 200, checks).parts, p);
  }
  const p = shortened(rule);
  p[0].brief = "Hand edited.";
  assert.deepEqual(recover(p, 200, checks).parts, p);
  const user = shortened(rule);
  user[0].role = "user";
  assert.deepEqual(recover(user, 200, checks).parts, user);
  const last = shortened(rule).slice(0, 1);
  assert.deepEqual(recover(last, 200, checks).parts, last);
});
test("duplicates are left for review unless a source-specific check requires them", () => {
  const p = shortened("We will check tomorrow.");
  p.push(...input("We will check tomorrow."));
  const c = [check("We will check tomorrow.")];
  assert.equal(recover(p, 300).skipped, 1);
  const guided = recover(p, 300, c);
  assert.equal(guided.changes.length, 1);
  assert.equal(retention(guided.parts, c)[0].retained, true);
  assert.equal(retention(p, c)[0].retained, false);
});
test("repeated numeric records stay out unless a quantity differs or is checked", () => {
  const p = shortened(
    "Box 1 contains 25 units.",
    "Box 2 contains 25 units.",
    "Box 3 contains 29 units.",
  );
  const a = recover(p, 300);
  assert.equal(a.changes.length, 1);
  assert.equal(a.changes[0].quote, "Box 3 contains 29 units.");
  const b = recover(a.parts, 300, [check("Box 2 contains")]);
  assert.equal(b.changes.length, 1);
  assert.ok(!b.parts[0].brief.includes("Box 1"));
});
test("overlapping phrase checks restore a single contextual passage and preserve source order", () => {
  const p = shortened(
    "Those gold envelopes belong to the client.",
    "Another paragraph.",
    "The matte paper stays here.",
  );
  const r = recover(p, 900, [
    check("envelopes"),
    check("gold"),
    check("matte paper"),
  ]);
  assert.equal(r.changes.length, 2);
  assert.equal(r.after, size(r.parts));
  assert.ok(
    r.parts[0].brief.indexOf("gold") < r.parts[0].brief.indexOf("matte"),
  );
  assert.ok(!r.parts[0].brief.includes("Another paragraph"));
});
test("Auto uses the original snapshot and target, independently of checks and draft edits", () => {
  const raw = input(
    Array.from(
      { length: 90 },
      (_, i) => "Decision " + i + " requires approval before launch.",
    ).join("\n"),
  );
  const small = automaticWithRecovery(raw, 256),
    large = automaticWithRecovery(raw, 2048);
  assert.equal(size(small), size(trim(raw)));
  assert.ok(size(large) > size(small) && size(large) <= 2048);
  const before = structuredClone(large);
  const edited = large.map((p) => ({ ...p }));
  edited[0].brief = "Changed";
  recover(edited, 2048, [check("Decision 1")]);
  assert.deepEqual(large, before);
  assert.deepEqual(automaticWithRecovery(raw, 2048), before);
});
