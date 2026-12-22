import test from "node:test";
import assert from "node:assert/strict";
import {
  readParts,
  review,
  trim,
  retention,
  automaticBaseline,
} from "../dist/plan.js";
import { warningsFor, restorePassage } from "../dist/passages.js";
import { smartExcerpt } from "../dist/excerpt.js";
import { findDetails } from "../dist/details.js";
const parts = (...lines) =>
  readParts(lines.map((content) => ({ role: "assistant", content })));
const warnings = (p, checks = []) =>
  warningsFor(p, review(p).omissions, checks);
const check = (phrase, index = 0) => ({
  index,
  phrase,
  question: "Still there?",
});
const noise = "📦 Routine dispatch. ".repeat(55);

test("causal due to is not a deadline and independent dates stay visible", () => {
  const kinds = (t) => findDetails(t).flatMap((d) => d.kinds);
  assert.deepEqual(kinds("Workflow blocked due to rain."), ["Risk"]);
  assert.deepEqual(kinds("It failed due   to an outage."), ["Risk"]);
  assert.ok(kinds("Paused due to rain until Friday.").includes("Deadline"));
  assert.ok(kinds("Payment is due.").includes("Deadline"));
  assert.ok(kinds("The due date is tomorrow.").includes("Deadline"));
});

test("order review by severity and re-evaluate duplicates on every change", () => {
  const a = "We will check the receipt.",
    b = "Do not ship.",
    c = "Send 12 copies.";
  const p = parts(a, b, c, "Update.\n" + a);
  p.slice(0, 3).forEach((m) => (m.mode = "cut"));
  const flags = warnings(p);
  assert.deepEqual(
    flags.map((f) => f.severity),
    ["Critical", "Important", "Informational"],
  );
  assert.equal(flags[2].duplicate, 3);
  const f = warnings(p, [check(a)]).find((x) => x.index === 0);
  assert.equal(f.severity, "Critical");
  assert.deepEqual(f.kinds, ["Failed check", "Commitment"]);
  assert.equal(retention(p, [check(a)])[0].retained, false);
  p[3].mode = "cut";
  assert.equal(warnings(p).find((x) => x.index === 0).severity, "Important");
});

test("a negated substring cannot downgrade a warning", () => {
  const p = parts("ship 30 units.", "Do not ship 30 units.");
  p[0].mode = "cut";
  assert.equal(warnings(p)[0].severity, "Important");
});

test("keep the price, what it buys and a short quantity label on the preceding line", () => {
  const a = "Monthly subscription:\n$105.50 per team, excluding tax.";
  const b = "Warehouse allocation:\n25 units for quality review.";
  const output = smartExcerpt(noise + a + "\n" + noise + b + "\n" + noise);
  assert.ok(output.includes(a));
  assert.ok(output.includes(b));
});

test("restore two detected passages from a cut in source order, without pinning or restoring unrelated text", () => {
  const p = parts("Do not ship.\n" + noise + "\nSend 32 copies.");
  p[0].mode = "cut";
  const [a, b] = warnings(p);
  p[0] = restorePassage(p[0], b.passage);
  assert.equal(p[0].brief, "Send 32 copies.");
  assert.equal(warnings(p).length, 1);
  p[0] = restorePassage(p[0], a.passage);
  assert.equal(p[0].brief, "Do not ship.\n[…]\nSend 32 copies.");
  assert.equal(p[0].mode, "shorten");
  assert.equal(warnings(p).length, 0);
  assert.equal(restorePassage(p[0], a.passage), p[0]);
});
test("restore the context around an exact check and preserve immutable Auto and emoji", () => {
  const sentence = "🎁 The marigold wrapping is for the north office.";
  const p = parts(
    noise + "\n" + sentence + "\n" + noise.repeat(4) + "End.",
    "OK",
  );
  const baseline = automaticBaseline(p),
    draft = trim(p),
    checks = [check("marigold wrapping")];
  const initial = baseline[0].brief;
  assert.equal(retention(draft, checks)[0].retained, false);
  draft[0] = restorePassage(draft[0], warnings(draft, checks)[0].passage);
  assert.ok(draft[0].brief.includes(sentence));
  assert.ok(draft[0].brief.endsWith("End."));
  assert.ok(draft[0].brief.isWellFormed());
  assert.equal(retention(draft, checks)[0].retained, true);
  assert.equal(baseline[0].brief, initial);
  assert.equal(retention(baseline, checks)[0].retained, false);
  assert.ok(review(draft).after < review(p).after);
});
test("a manual edit survives an additional restore and changed user text still requires review", () => {
  const p = readParts([
    { role: "user", content: "Use 12 seats. Never deploy." },
  ]);
  p[0].mode = "shorten";
  p[0].brief = "My edited wording.";
  p[0] = restorePassage(p[0], warnings(p)[0].passage);
  assert.equal(p[0].brief, "My edited wording.\n[…]\nNever deploy.");
  assert.deepEqual(review(p).affected, [1]);
});
