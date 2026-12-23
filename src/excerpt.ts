import { rankPassages } from "./importance.js";
import {
  detailShape,
  findDetails,
  detailBudget,
  priority,
  monetary,
  type Detail,
} from "./details.js";
// Only use the source text. The checks evaluating this excerpt are independent.
const gap = "\n[…]\n";
const cues = [
  /\b(?:correction|corrected|supersedes?|instead of|do not|don['’]t|must not|never|only if|unless|wait for|requires? approval|no longer|not approved|not authorized)\b/i,
  /\b(?:decided|decision|approved|rejected|must|deadline|due(?!\s+to\b)|blocked|blocker|failed|failure|error|warning|rollback|next steps?|action required|todo|owner)\b/i,
  /\b(?:final|result|version|total|remaining|status|pending|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|\b(?:v?\d+\.\d+\.\d+|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2})\b|[$€£]\d/i,
];

export type Span = { start: number; end: number };

export function merge(spans: Span[]) {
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
  return selectExcerpt(text, details).brief;
}

// Track exact source positions, even when the same line occurs more than once.
export function selectExcerpt(text: string, details: Detail[], request = "") {
  const intact = () => ({
    reasons: [] as string[],
    brief: text,
    ranges: [{ start: 0, end: text.length }],
  });
  if (text.length <= 480) return intact();
  const chars = Array.from(text);
  const n = chars.length;
  if (n <= 480) return intact();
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

  for (const d of ranked) {
    const shape = detailShape(d);
    if (!shapes.has(shape)) {
      shapes.add(shape);
      add(d);
    }
  }

  const signals = rankPassages(chars, request);
  const foundation = selected;
  function sample(withSignals: boolean) {
    selected = foundation;
    budget = allowance.limit;
    // Reserve space for connections that keyword-based detail rules miss.
    // A candidate overlapping an existing excerpt costs only the new text.
    if (withSignals)
      for (const signal of signals)
        add({ start: signal.start, end: signal.end });

    // Bisect long replies into progressively smaller sections. Spend the
    // allowance on underrepresented sections first. Keep the original text
    // and prefer sentence boundaries over fragments of a line.
    const coverageLimit = allowance.varied
      ? Math.min(
          allowance.limit + Math.min(280, Math.floor(n / 7)),
          Math.floor(n * 0.88),
        )
      : allowance.limit;
    if (allowance.varied) {
      budget = coverageLimit;
      // A trailing block of links or markup can crowd out the last prose.
      // Extend the closing window to include the last complete substantive line.
      const tail = chars.slice(-360).join("");
      const lines = tail.split("\n");
      let end = n;
      for (const line of lines.reverse()) {
        const from = end - Array.from(line).length;
        if (
          (line.replace(/https?:\/\/\S+/gi, "").match(/[\p{L}]{2,}/gu)
            ?.length ?? 0) >= 4
        ) {
          if (from < selected.at(-1)!.start && from > n - 360)
            add({ start: from, end: n });
          break;
        }
        end = from - 1;
      }
      for (
        let divisions = 1;
        divisions <= 8 && n / divisions >= 280;
        divisions *= 2
      ) {
        const sections = Array.from({ length: divisions }, (_, i) => {
          const left = Math.floor((i * n) / divisions);
          const right = Math.floor(((i + 1) * n) / divisions);
          const coverage = selected.reduce(
            (count, s) =>
              count +
              Math.max(0, Math.min(right, s.end) - Math.max(left, s.start)),
            0,
          );
          return { center: Math.floor((left + right) / 2), coverage };
        });
        for (const { center, coverage } of sections.sort(
          (a, b) => a.coverage - b.coverage,
        )) {
          if (coverage > (0.9 * n) / divisions) continue;
          for (const radius of divisions <= 4 ? [76, 52, 32] : [64, 42]) {
            const before = selected;
            add({
              start: boundary(center - radius, -1),
              end: boundary(center + radius, 1),
            });
            if (selected !== before) break;
          }
        }
      }
      // Leave lower-priority gaps alone once the ordinary allowance is spent.
      budget = allowance.limit;
    }
    // Spend remaining space on the largest gaps, up to three more windows.
    const seen = new Set<string>();
    for (let pass = 0; allowance.varied && pass < 3; pass++) {
      const holes = selected
        .slice(1)
        .map((next, i) => ({ start: selected[i].end, end: next.start }))
        .filter(
          (s) => s.end - s.start > 180 && !seen.has(s.start + "-" + s.end),
        )
        .sort((a, b) => b.end - b.start - (a.end - a.start));
      if (!holes.length) break;
      const hole = holes[0];
      seen.add(hole.start + "-" + hole.end);
      const at = Math.floor((hole.start + hole.end) / 2);
      for (const radius of [88, 60, 40]) {
        const before = selected;
        add({
          start: boundary(at - radius, -1),
          end: boundary(at + radius, 1),
        });
        if (before !== selected) break;
      }
    }

    // Complete a clipped numeric record without displacing previously selected
    // text. Allow at most 192 extra code points, keeping at least 10% savings.
    const numeric = details.filter(
      (d) =>
        d.kinds.includes("Quantity") &&
        selected.some(
          (s) =>
            s.start < d.end &&
            d.start < s.end &&
            (s.start > d.start || s.end < d.end),
        ),
    );
    numeric.sort(
      (a, b) => Number(monetary(b.quote)) - Number(monetary(a.quote)),
    );
    budget = Math.min(coverageLimit + 192, Math.floor(n * 0.9));
    for (const d of numeric) add(d);
    // Trim dangling line fragments and verbatim repeat lines without moving
    // any kept passage. Never remove a selected fact or split a source record.
    if (allowance.varied) {
      selected = compactRanges(chars, selected, [...details, ...signals]);
    }
    return selected;
  }
  // Compare the ranked selection with coverage sampling from the same
  // starting ranges. The comparison receives no questions or expected text.
  const neutral = signals.length && allowance.varied ? sample(false) : [];
  selected = sample(true);
  const additions: string[] = [];
  if (allowance.varied) {
    const size = (ranges: Span[]) =>
      ranges.reduce((n, r) => n + r.end - r.start, 0) +
      Math.max(0, ranges.length - 1) * gap.length;
    const baseline = size(selected);
    budget = Math.min(baseline + 320, Math.floor(n * 0.94));
    const extend = (span: Span, label: string) => {
      if (selected.some((r) => r.start <= span.start && r.end >= span.end))
        return;
      const fragment = chars.slice(span.start, span.end).join("").trim();
      if (
        !fragment ||
        selected.some((r) =>
          chars.slice(r.start, r.end).join("").includes(fragment),
        )
      )
        return;
      const before = selected;
      add(span);
      if (selected !== before) additions.push(label);
    };
    for (const span of closingPassages(chars, selected))
      extend(span, "Closing passage");
    // Only restore from the original locations, preserving every existing
    // range. A neutral sample cannot override a ranked passage or a pin.
    for (const span of displacedDetails(chars, neutral, selected, ranked))
      extend(span, "Protected detail");
  }
  let cursor = 0,
    offset = 0;
  function utf16(at: number) {
    while (cursor < at) offset += chars[cursor++].length;
    return offset;
  }
  const ranges = selected.map((s) => ({
    start: utf16(s.start),
    end: utf16(s.end),
  }));
  const reasons = [
    ...new Set(
      signals
        .filter((s) =>
          selected.some((r) => r.start <= s.start && r.end >= s.end),
        )
        .map((s) => s.reason),
    ),
  ];
  return {
    brief: renderRanges(text, ranges),
    ranges,
    reasons: [...new Set([...reasons, ...additions])],
  };
}

export function renderRanges(text: string, ranges: Span[]) {
  return ranges.map((s) => text.slice(s.start, s.end).trim()).join(gap);
}

function compactRanges(chars: string[], spans: Span[], protectedSpans: Span[]) {
  const covered = (start: number, end: number) =>
    protectedSpans.some((p) => p.start < end && start < p.end);
  const seen = new Set<string>();
  const result: Span[] = [];
  for (const span of spans) {
    let { start, end } = span;
    // If a partial line ends very near a newline, drop the incomplete tail.
    const snippet = chars.slice(start, end);
    const left = snippet.indexOf("\n"),
      right = snippet.lastIndexOf("\n");
    if (
      start > 0 &&
      chars[start - 1] !== "\n" &&
      left > 0 &&
      left < 28 &&
      end - start - left > 72 &&
      !covered(start, start + left)
    )
      start += left + 1;
    if (
      end < chars.length &&
      chars[end] !== "\n" &&
      right >= 0 &&
      span.end - span.start - right < 28 &&
      span.start + right - start > 72 &&
      !covered(span.start + right + 1, end)
    )
      end = span.start + right + 1;
    let keep = start,
      line = start;
    for (let j = start; j <= end; j++) {
      if (chars[j] !== "\n") continue;
      if (j - line >= 28 && (line === 0 || chars[line - 1] === "\n")) {
        const key = chars.slice(line, j).join("").trim();
        if (
          seen.has(key) &&
          key.length >= 28 &&
          line > 0 &&
          j + 1 < chars.length &&
          !covered(line, j)
        ) {
          if (keep < line) result.push({ start: keep, end: line });
          keep = j + 1;
        }
        seen.add(key);
      }
      line = j + 1;
    }
    // A window may end halfway through a line already kept in full.
    if (
      line < end &&
      end < chars.length &&
      (line === 0 || chars[line - 1] === "\n") &&
      !covered(line, end)
    ) {
      const tail = chars.slice(line, line + 320);
      const stop = tail.indexOf("\n");
      if (stop >= 28 && seen.has(tail.slice(0, stop).join("").trim()))
        end = line;
    }
    if (keep < end) result.push({ start: keep, end });
  }
  return result.filter((s) => chars.slice(s.start, s.end).join("").trim());
}

// Inspect a bounded suffix. Skip link lists and markup, then complete the
// last substantive line if a footer or a partial cut obscures it.
function closingPassages(chars: string[], kept: Span[]) {
  const n = chars.length,
    spans: Span[] = [];
  const floor = Math.max(0, n - 1600);
  let end = n,
    footer = false;
  while (end > floor) {
    let start = end;
    while (start > floor && chars[start - 1] !== "\n") start--;
    const raw = chars.slice(start, end).join("").trim();
    const urls = raw.match(/https?:\/\/\S+/gi) ?? [];
    const prose = raw.replace(/https?:\/\/\S+/gi, "");
    if (
      raw &&
      (urls.length >= 2 ||
        urls.join("").length > raw.length * 0.55 ||
        (prose.match(/[\p{L}]{2,}/gu)?.length ?? 0) < 3)
    )
      footer = true;
    else if (raw) {
      if (
        footer ||
        (/\b(?:next|please|decision|final|must|before|after|until|only|never|wait|remember|confirm)\b/i.test(
          raw,
        ) &&
          start < kept.at(-1)!.start &&
          end > kept.at(-1)!.start)
      ) {
        const from = Math.max(start, end - 300);
        let at = from;
        while (at > start && at < end && !/\s/u.test(chars[at - 1])) at++;
        if (at < end) spans.push({ start: at, end });
      }
      break;
    }
    end = start - 1;
  }
  // Close a short break in the last paragraph, particularly when an
  // otherwise intact sentence would end mid-thought.
  const last = kept.at(-1)!,
    prior = kept.at(-2);
  if (prior && n - last.start <= 640 && last.start - prior.end <= 144) {
    const missing = chars.slice(prior.end, last.start).join("");
    if (
      /[\p{L}]{3}/u.test(missing) &&
      !/https?:\/\//i.test(missing) &&
      !missing.trim().includes("\n") &&
      (chars[prior.end - 1] !== "\n" ||
        /\b(?:must|only|until|before|final|decision|never)\b/i.test(missing))
    )
      spans.push({ start: prior.end, end: last.start });
  }
  return spans;
}
function displacedDetails(
  chars: string[],
  neutral: Span[],
  kept: Span[],
  ranked: Detail[],
) {
  if (!neutral.length) return [];
  const lost = (p: Span) =>
    neutral.some((s) => s.start <= p.start && p.end <= s.end) &&
    !kept.some((s) => s.start <= p.start && p.end <= s.end);
  const result: Span[] = ranked.filter(lost);
  for (const s of neutral) {
    let start = s.start;
    for (let end = start; end <= s.end; end++) {
      if (
        end < s.end &&
        chars[end] !== "\n" &&
        !(/[.!?。！？]/u.test(chars[end]) && /\s/u.test(chars[end + 1]))
      )
        continue;
      const finish = end === s.end || chars[end] === "\n" ? end : end + 1;
      const span = { start, end: finish };
      if (finish - start <= 240 && lost(span)) {
        const line = chars.slice(start, finish).join("");
        if (
          /\d|\b(?:only|without|should|avoid|except|pending|until|before|after|not|never|must|unless)\b/i.test(
            line,
          )
        )
          result.push(span);
      }
      start = end + 1;
    }
  }
  return result;
}
