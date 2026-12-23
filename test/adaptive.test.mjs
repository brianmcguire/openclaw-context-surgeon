import test from "node:test";
import assert from "node:assert/strict";
import { findDetails } from "../dist/details.js";
import { selectExcerpt, renderRanges } from "../dist/excerpt.js";
import { readParts, trim, estimate, handoff } from "../dist/plan.js";
import { recover, suggestTarget, targets } from "../dist/recovery.js";

const messages = (...lines) =>
  readParts(
    [...lines, "Latest reply."].map((content) => ({
      role: "assistant",
      content,
    })),
  );
const prose = Array.from(
  { length: 72 },
  (_, i) =>
    "🌱 Garden " +
    i +
    " has willow cedar spruce conifer maple pine hazel juniper holly alder.",
).join("\n");

test("varied replies receive coverage across sections within the adaptive cap", () => {
  const { brief, ranges } = selectExcerpt(prose, findDetails(prose));
  assert.ok(brief.isWellFormed());
  assert.equal(renderRanges(prose, ranges), brief);
  assert.ok(Array.from(brief).length <= 2440);
  for (let i = 0; i < 8; i++)
    assert.ok(
      ranges.some(
        (r) =>
          r.start < ((i + 1) * prose.length) / 8 &&
          r.end > (i * prose.length) / 8,
      ),
    );
  for (let i = 1; i < ranges.length; i++)
    assert.ok(ranges[i].start > ranges[i - 1].end);
});

test("structured references, restrictions, ownership and deadline risks retain their context", () => {
  const lines = [
    ["Reference", "Track the change under issue #4821."],
    ["Reference", "Use the manifest release.yaml for this environment."],
    ["Reference", "The live version is v4.12.1."],
    ["Reference", "Region: west-coast."],
    ["Correction", "Disregard the previous estimate."],
    ["Constraint", "Pause until signoff."],
    ["Commitment", "Assignee: Jordan."],
    ["Risk", "The transfer timed out."],
  ];
  const input = messages(
    lines.map(([, line]) => prose.slice(0, 600) + "\n" + line).join("\n") +
      prose,
  );
  const result = recover(trim(input), 4096);
  for (const [kind, line] of lines) {
    assert.ok(
      findDetails(line).some((d) => d.kinds.includes(kind)),
      line,
    );
    assert.ok(result.parts[0].brief.includes(line), line);
  }
  assert.equal(findDetails("Here is another ordinary sentence.").length, 0);
});

test("a closing sentence before a footer survives without splitting emoji", () => {
  const final = "The courier uses the north gate near the river.";
  const text =
    prose + "\n" + final + "\n" + "https://example.org/" + "x".repeat(204);
  const { brief } = selectExcerpt(text, findDetails(text));
  assert.ok(
    brief.includes(final) &&
      brief.endsWith("x".repeat(204)) &&
      brief.isWellFormed(),
  );
});

test("suggested preset covers the actual automatic handoff including pinned text", () => {
  const p = messages(prose, prose);
  p[0].mode = "pin";
  const copy = structuredClone(p);
  const plan = suggestTarget(p);
  assert.ok(plan.shortening);
  assert.equal(
    plan.suggested,
    targets.find((n) => n >= plan.required),
  );
  assert.equal(recover(trim(p), plan.suggested).after, plan.estimate);
  assert.deepEqual(copy, p);
});

test("price a failed check exactly and leave hand-edited excerpts alone", () => {
  const phrase = "The hidden bird wears a yellow scarf.";
  const p = messages("Intro.\n" + phrase + "\nLast.");
  const part = p[0];
  part.mode = "shorten";
  part.ranges = [
    { start: 0, end: 6 },
    { start: part.text.length - 5, end: part.text.length },
  ];
  part.brief = renderRanges(part.text, part.ranges);
  const checks = [{ index: 0, phrase, question: "Which bird?" }];
  const plan = suggestTarget(p, checks);
  assert.equal(plan.passages, 1);
  assert.equal(plan.estimate, estimate(handoff(p)) + plan.added);
  assert.equal(plan.estimate, recover(p, plan.suggested, checks).after);
  part.brief = "Edited.";
  assert.equal(suggestTarget(p, checks).passages, 0);
});

test("honor exact preset boundaries and report overflow rather than recommending too little", () => {
  const p = messages();
  const extra = 256 * 4 - handoff(p).length;
  p[0].text += "a".repeat(extra);
  assert.equal(suggestTarget(p).suggested, 256);
  p[0].text += "b";
  assert.equal(suggestTarget(p).suggested, 512);
  p[0].text += "x".repeat(32768 * 4);
  assert.equal(suggestTarget(p).suggested, undefined);
});
