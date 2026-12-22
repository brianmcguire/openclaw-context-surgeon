import { content, type Part, type Check, type omissions } from "./plan.js";
import { merge, renderRanges, type Span } from "./excerpt.js";

export const levels = ["Critical", "Important", "Informational"] as const;
export type Warning = {
  index: number;
  quote: string;
  kinds: string[];
  severity: (typeof levels)[number];
  duplicate?: number;
  passage: Span;
};

// A failed check may cover just a few words. Include nearby context from the
// same sentence or line, while keeping very long unpunctuated records bounded.
function context(text: string, start: number, end: number): Span {
  const left = Array.from(text.slice(0, start)).slice(-96).join("");
  const right = Array.from(text.slice(end)).slice(0, 96).join("");
  const lead = left.split(/(?:\r?\n|[.!?。！？]\s+)/u).at(-1) ?? "";
  const trail = /[.!?。！？]\s*$/u.test(text.slice(start, end))
    ? ""
    : right.split(/\r?\n|(?<=[.!?。！？])\s/u)[0];
  return {
    start: start - lead.trimStart().length,
    end: end + trail.trimEnd().length,
  };
}

// Ignore substrings inside a different sentence such as "Do not ship."
// when a source originally said "ship.".
function standalone(text: string, quote: string) {
  let pos = text.indexOf(quote);
  while (pos >= 0) {
    const end = pos + quote.length;
    if (
      (pos === 0 ||
        /(?:\n|[.!?。！？])[\t ]*$/u.test(
          text.slice(Math.max(0, pos - 40), pos),
        )) &&
      (end === text.length ||
        /^[\t ]*\r?\n/u.test(text.slice(end, end + 40)) ||
        (/[.!?。！？]$/u.test(quote) && /\s/u.test(text[end])))
    )
      return true;
    pos = text.indexOf(quote, pos + 1);
  }
  return false;
}

export function warningsFor(
  parts: Part[],
  omitted: ReturnType<typeof omissions>,
  failed: Check[],
): Warning[] {
  const candidates = omitted.map(({ index, quote, kinds }) => ({
    index,
    quote,
    kinds: [...kinds] as string[],
  }));
  for (const { index, phrase } of failed) {
    const match = candidates.find(
      (x) => x.index === index && x.quote.includes(phrase),
    );
    if (!match)
      candidates.push({ index, quote: phrase, kinds: ["Failed check"] });
    else if (!match.kinds.includes("Failed check"))
      match.kinds.unshift("Failed check");
  }
  const drafts = parts.map(content);
  const items: Warning[] = candidates.map(({ index, quote, kinds }) => {
    const text = parts[index].text;
    const start = text.indexOf(quote),
      end = start + quote.length;
    const passage =
      kinds.length === 1 && kinds[0] === "Failed check"
        ? context(text, start, end)
        : { start, end };
    const other = drafts.findIndex(
      (d, i) => i !== index && standalone(d, quote),
    );
    const severity = kinds.includes("Failed check")
      ? "Critical"
      : other >= 0
        ? "Informational"
        : kinds.some((k) =>
              ["Correction", "Constraint", "Risk", "Deadline"].includes(k),
            )
          ? "Critical"
          : "Important";
    return {
      index,
      quote,
      kinds,
      severity,
      duplicate: other < 0 ? undefined : other,
      passage,
    };
  });
  return items.sort(
    (a, b) =>
      levels.indexOf(a.severity) - levels.indexOf(b.severity) ||
      a.index - b.index ||
      a.passage.start - b.passage.start,
  );
}

// Keep the baseline immutable. Source ranges are UTF-16 offsets into the
// original text and are replaced, never mutated, when the draft changes.
export function restorePassage(part: Part, passage: Span): Part {
  const { start, end } = passage;
  if (
    start < 0 ||
    end > part.text.length ||
    start >= end ||
    part.mode === "pin" ||
    part.mode === "keep"
  )
    return part;
  const quote = part.text.slice(start, end);
  if (content(part).includes(quote)) return part;
  const ranges = part.mode === "cut" ? [] : part.ranges;
  if (
    ranges &&
    (part.mode === "cut" || renderRanges(part.text, ranges) === part.brief)
  ) {
    const next = merge([...ranges, passage]);
    return {
      ...part,
      mode: "shorten",
      ranges: next,
      brief: renderRanges(part.text, next),
    };
  }
  // Manual edits no longer have reliable source positions. Never overwrite them.
  const brief = part.brief.trim() ? part.brief + "\n[…]\n" + quote : quote;
  return { ...part, mode: "shorten", ranges: undefined, brief };
}
