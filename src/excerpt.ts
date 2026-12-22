import {
  detailShape,
  findDetails,
  detailBudget,
  priority,
  type Detail,
} from "./details.js";
// Only use the source text. The checks evaluating this excerpt are independent.
const gap = "\n[…]\n";
const cues = [
  /\b(?:correction|corrected|supersedes?|instead of|do not|don['’]t|must not|never|only if|unless|wait for|requires? approval|no longer|not approved|not authorized)\b/i,
  /\b(?:decided|decision|approved|rejected|must|deadline|due|blocked|blocker|failed|failure|error|warning|rollback|next steps?|action required|todo|owner)\b/i,
  /\b(?:final|result|version|total|remaining|status|pending|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|\b(?:v?\d+\.\d+\.\d+|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2})\b|[$€£]\d/i,
];

type Span = { start: number; end: number };

function merge(spans: Span[]) {
  const joined: Span[] = [];
  for (const span of spans.slice().sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last && span.start - last.end <= gap.length) {
      last.end = Math.max(last.end, span.end);
    } else joined.push({ ...span });
  }
  return joined;
}

export function smartExcerpt(
  text: string,
  details: Detail[] = findDetails(text),
): string {
  if (text.length <= 480) return text;
  const chars = Array.from(text);
  const n = chars.length;
  if (n <= 480) return text;
  let budget = Math.min(720, Math.floor(n * 0.78));
  // Snap outwards to nearby sentence or line boundaries, then word breaks.
  function boundary(at: number, direction: -1 | 1) {
    let word: number | undefined;
    for (let i = 0; i <= 32; i++) {
      const k = at + i * direction;
      if (k <= 0 || k >= n) break;
      if (!/\s/u.test(chars[k])) continue;
      if (chars[k] === "\n" || /[.!?。！？]/u.test(chars[k - 1])) return k;
      word ??= k;
    }
    // Avoid leaving a fragment of the next record at a cut.
    for (let i = 1; i <= 20; i++) {
      const k = at - i * direction;
      if (
        chars[k] === "\n" ||
        (/\s/u.test(chars[k]) && /[.!?。！？]/u.test(chars[k - 1]))
      )
        return k;
    }
    return word ?? at;
  }
  let selected: Span[] = [
    { start: 0, end: boundary(110, 1) },
    { start: boundary(n - 180, -1), end: n },
  ];
  function add(span: Span) {
    const next = merge([...selected, span]);
    const size =
      next.reduce((sum, s) => sum + s.end - s.start, 0) +
      (next.length - 1) * gap.length;
    if (size <= budget) selected = next;
  }

  // Prefer whole sentences and later corrections. For a very long block
  // without sentence breaks, take context around the highest priority cue.
  const buckets: Span[][] = cues.map(() => []);
  let start = 0;
  for (let i = 0; i < n; i++) {
    if (
      i + 1 < n &&
      chars[i] !== "\n" &&
      !(/[.!?。！？]/u.test(chars[i]) && /\s/u.test(chars[i + 1]))
    )
      continue;
    const end = i + 1;
    if (end > selected[0].end && start < selected[1].start) {
      const sentence = chars.slice(start, end).join("");
      for (const [rank, pattern] of cues.entries()) {
        const match = pattern.exec(sentence);
        if (!match) continue;
        if (end - start <= 280) {
          buckets[rank].push({ start, end });
        } else {
          const at = start + Array.from(sentence.slice(0, match.index)).length;
          buckets[rank].push({
            start: Math.max(start, at < 48 ? 0 : boundary(at - 48, -1)),
            end: Math.min(end, at + 144 >= n ? n : boundary(at + 144, 1)),
          });
        }
        break;
      }
    }
    start = end;
  }
  for (const span of buckets[0].reverse()) add(span);
  for (const span of buckets[1].reverse()) add(span);

  // Keep some interior coverage before spending space on lower-priority numbers.
  const middle = Math.floor(n / 2);
  for (const radius of [84, 60, 36]) {
    add({
      start: boundary(middle - radius, -1),
      end: boundary(middle + radius, 1),
    });
  }
  for (const span of buckets[2].reverse()) add(span);
  // Preserve v0.3's starting coverage, then use the additional allowance for
  // complete, high-priority facts anywhere in the source. Check phrases are
  // intentionally unavailable here.
  const allowance = detailBudget(text, details, n);
  budget = allowance.limit;
  const ranked = [...details].sort(
    (a, b) =>
      priority(a) - priority(b) ||
      b.kinds.length - a.kinds.length ||
      b.start - a.start,
  );
  const shapes = new Set<string>();
  const repeats: Span[] = [];
  for (const d of ranked) {
    const shape = detailShape(d);
    if (shapes.has(shape)) repeats.push(d);
    else {
      shapes.add(shape);
      add(d);
    }
  }

  // Give the largest unrepresented sections a chance before keeping more
  // of a repetitive list. Do not split short records if a boundary is nearby.
  const seen = new Set<string>();
  for (let pass = 0; allowance.varied && pass < 8; pass++) {
    const holes = selected
      .slice(1)
      .map((next, i) => ({ start: selected[i].end, end: next.start }))
      .filter((s) => s.end - s.start > 180 && !seen.has(s.start + "-" + s.end))
      .sort((a, b) => b.end - b.start - (a.end - a.start));
    if (!holes.length) break;
    const hole = holes[0];
    seen.add(hole.start + "-" + hole.end);
    const at = Math.floor((hole.start + hole.end) / 2);
    for (const radius of [95, 68, 44]) {
      const before = selected;
      add({ start: boundary(at - radius, -1), end: boundary(at + radius, 1) });
      if (before !== selected) break;
    }
  }
  if (allowance.varied) for (const span of repeats) add(span);
  return selected
    .map((s) => chars.slice(s.start, s.end).join("").trim())
    .join(gap);
}
