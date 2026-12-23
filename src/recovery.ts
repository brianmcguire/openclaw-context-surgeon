import { detailShape } from "./details.js";
import { renderRanges } from "./excerpt.js";
import {
  content,
  estimate,
  handoff,
  omissions,
  automaticBaseline,
  trim,
  type Part,
  type Check,
} from "./plan.js";
import { restorePassage, warningsFor, type Warning } from "./passages.js";

export type Recovery = {
  parts: Part[];
  before: number;
  after: number;
  target: number;
  peak: number;
  changes: Warning[];
  tooLarge: number;
  skipped: number;
};

// Use the full formatted handoff for accounting. Only the selected excerpt
// changes length, so a trial does not need to rebuild the entire transcript.
export function recover(
  input: Part[],
  target: number,
  failed: Check[] = [],
): Recovery {
  const parts = input.slice();
  let units = handoff(parts).length;
  const before = Math.ceil(units / 4);
  let peak = before;
  const changes: Warning[] = [];
  const limit = Number.isSafeInteger(target) && target > 0 ? target : 0;
  const last = parts.findLastIndex((p) => p.role === "assistant");
  const ready = parts.map(
    (p, i) =>
      i !== last &&
      p.role === "assistant" &&
      p.mode === "shorten" &&
      !!p.ranges?.length &&
      !!p.brief.trim() &&
      renderRanges(p.text, p.ranges) === p.brief,
  );
  const checks = failed.filter(
    (c) =>
      ready[c.index] &&
      c.phrase.trim() &&
      parts[c.index].text.includes(c.phrase) &&
      !content(parts[c.index]).includes(c.phrase),
  );
  const flags = warningsFor(parts, omissions(parts), checks);
  // A long inventory with identical quantities can otherwise consume the
  // whole budget. Keep distinct amounts eligible and leave repeats for review.
  const repeated = parts.map((p, i) => {
    const first = new Map<string, string>(),
      repeat = new Set<string>();
    if (ready[i])
      for (const d of p.details) {
        if (d.kinds.length !== 1 || d.kinds[0] !== "Quantity") continue;
        const key = detailShape(d),
          previous = first.get(key);
        if (previous) {
          repeat.add(previous);
          repeat.add(d.quote);
        } else first.set(key, d.quote);
      }
    return repeat;
  });
  const eligible = flags.filter(
    (w) =>
      ready[w.index] &&
      (w.kinds.includes("Failed check") ||
        (w.severity !== "Informational" && !repeated[w.index].has(w.quote))),
  );
  function rank(w: Warning) {
    if (w.kinds.some((k) => ["Correction", "Constraint"].includes(k))) return 0;
    if (w.kinds.includes("Failed check")) return 1;
    if (w.severity === "Critical") return 2;
    if (w.kinds.includes("Decision") || w.kinds.includes("Commitment"))
      return 3;
    return 4;
  }
  // Prefer cheaper fixes within a priority class. Fit each against the draft
  // as it stands now, including overlaps with already restored passages.
  const queue = eligible
    .map((w) => {
      const p = parts[w.index];
      return {
        w,
        priority: rank(w),
        cost: restorePassage(p, w.passage).brief.length - p.brief.length,
      };
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.cost - b.cost ||
        b.w.index - a.w.index ||
        b.w.passage.start - a.w.passage.start,
    );
  const deferred: Warning[] = [];
  const recovered = new Set<string>();
  for (const { w } of queue) {
    const p = parts[w.index];
    if (content(p).includes(w.quote)) continue;
    if (!w.kinds.includes("Failed check") && recovered.has(w.quote)) continue;
    const next = restorePassage(p, w.passage);
    const cost = content(next).length - content(p).length;
    if (before > limit || units + cost > limit * 4) {
      deferred.push(w);
      continue;
    }
    parts[w.index] = next;
    units += cost;
    peak = Math.max(peak, Math.ceil(units / 4));
    recovered.add(w.quote);
    changes.push(w);
  }
  const tooLarge = deferred.filter(
    (w) => !content(parts[w.index]).includes(w.quote),
  ).length;
  const skipped =
    flags.filter((w) => !content(parts[w.index]).includes(w.quote)).length -
    tooLarge;
  return {
    parts,
    before,
    after: estimate(handoff(parts)),
    target: limit,
    peak,
    changes,
    tooLarge,
    skipped,
  };
}

// Keep Auto independent of the current draft and of the test phrases.
export function automaticWithRecovery(snapshot: Part[], target: number) {
  return recover(automaticBaseline(snapshot), target).parts;
}

export const targets = [
  256, 512, 1024, 2048, 4096, 8192, 16384, 32768,
] as const;

// Preview an untouched session after shortening. Once the operator edits
// a draft, price the eligible recoveries on that exact draft instead.
export function suggestTarget(input: Part[], failed: Check[] = []) {
  const preview = !input.some((p) => p.mode === "shorten" || p.mode === "cut");
  const base = preview ? trim(input) : input;
  const shortening = base.some((p, i) => p.mode !== input[i].mode);
  const result = recover(
    base,
    Number.MAX_SAFE_INTEGER,
    shortening ? [] : failed,
  );
  const suggested = targets.find((n) => n >= result.peak);
  return {
    shortening,
    estimate: result.after,
    added: result.after - result.before,
    passages: result.changes.length,
    suggested,
    required: result.peak,
  };
}
