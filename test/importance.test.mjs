import test from "node:test";
import assert from "node:assert/strict";
import { rankPassages } from "../dist/importance.js";
import { renderRanges } from "../dist/excerpt.js";
import { readParts, trim, handoff } from "../dist/plan.js";
import { recover } from "../dist/recovery.js";

const context = "What is the delivery cost for the printed invitations?";
const fee = "The shipping fee covers both parcels.";
const line = "The courtyard overlooks the garden near a quiet stone bridge.";
const noise = Array(40).fill(line).join("\n");
const reply = [
  noise,
  fee,
  noise,
  "The driver departs because the bridge closes.",
  noise,
  "Entry depends on a valid visitor badge.",
  noise,
  "The path ends here.",
].join("\n");
const user = (content) => ({ role: "user", content });
const assistant = (content) => ({ role: "assistant", content });

test("request synonyms raise the matching passage without a check", () => {
  const best = rankPassages(Array.from(reply), context);
  const match = best.find((x) => x.reason === "Request match");
  assert.ok(match);
  assert.equal(Array.from(reply).slice(match.start, match.end).join(""), fee);
  assert.ok(
    !rankPassages(Array.from(reply), "How is the garden?").some(
      (s) => s.reason === "Request match",
    ),
  );
});
test("explanations and conditions are taken verbatim, with stable offsets", () => {
  const parts = trim(
    readParts([user(context), assistant("🎨 " + reply), assistant("End.")]),
  );
  const p = parts[1];
  assert.deepEqual([...p.reasons].sort(), [
    "Condition",
    "Reason",
    "Request match",
  ]);
  assert.ok(p.brief.includes(fee));
  assert.ok(p.brief.includes("because the bridge closes."));
  assert.ok(p.brief.includes("Entry depends on a valid visitor badge."));
  assert.ok(p.brief.isWellFormed());
  assert.equal(renderRanges(p.text, p.ranges), p.brief);
  assert.equal(parts[0].mode, "keep");
  assert.equal(parts[2].mode, "keep");
});
test("repeated complete lines shrink while a distinct restriction and final line survive", () => {
  const text = [noise, "Never ship until approved.", noise, "Last line."].join(
    "\n",
  );
  const p = trim(readParts([assistant(text), assistant("Done.")]))[0];
  assert.equal(p.brief.split(line).length - 1, 1);
  assert.ok(p.brief.includes("Never ship until approved."));
  assert.ok(p.brief.endsWith("Last line."));
  assert.ok(p.brief.includes("[…]"));
});
test("only the preceding visible user request supplies topic words", () => {
  const p = readParts([
    user(context),
    { role: "tool", content: "other data" },
    assistant(reply),
    user("What is the weather?"),
    assistant(reply),
  ]);
  assert.ok(p[1].reasons.includes("Request match"));
  assert.ok(!p[3].reasons.includes("Request match"));
  assert.ok(!handoff(p).includes("other data"));
});
test("a phrase removed by compaction remains recoverable in its own message", () => {
  const lines = Array.from(
    { length: 180 },
    (_, i) => "Garden path " + i + " winds around the stone arch.",
  ).join("\n");
  const parts = trim(readParts([assistant(lines), assistant("OK")]));
  const phrase = lines.split("\n").find((s) => !parts[0].brief.includes(s));
  assert.ok(phrase);
  const result = recover(parts, 32768, [
    { index: 0, phrase, question: "Path?" },
  ]);
  assert.ok(result.parts[0].brief.includes(phrase));
  assert.equal(
    result.parts[0].brief,
    renderRanges(lines, result.parts[0].ranges),
  );
  assert.ok(!parts[0].brief.includes(phrase));
});
test("repeated generic topic words and common words do not earn request labels", () => {
  assert.deepEqual(
    rankPassages(Array.from(noise), "The garden and stone bridge."),
    [],
  );
  assert.deepEqual(
    rankPassages(Array.from(reply), "Would you get this for me?").filter(
      (x) => x.reason === "Request match",
    ),
    [],
  );
});
