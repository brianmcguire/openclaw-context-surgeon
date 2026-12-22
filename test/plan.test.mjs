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
