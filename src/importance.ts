// Local, extractive ranking. Only the preceding user turn and this reply are
// available here. No quiz answers, generated summaries or cross-session data.
import type { Span } from "./excerpt.js";

const stop = new Set(
  "about again all also and any are been but can could did does explain find for from get had has have help here how into its just let like make more need not now our out please should show tell than that the their them then there these they this those use want was were what when where which who whose why will with would your".split(
    " ",
  ),
);
const groups = [
  ["cost", "price", "pricing", "budget", "fee", "charge"],
  ["deliver", "delivery", "ship", "shipping", "dispatch"],
  ["owner", "owns", "responsible", "assignee", "contact"],
  ["reason", "cause", "because", "caused", "rationale"],
  ["deadline", "due", "cutoff", "expires"],
  ["failure", "failed", "error", "fault", "broken"],
  ["permission", "approval", "consent", "authorization"],
  ["deploy", "deployment", "release", "rollout"],
];
const concepts = new Map(
  groups.flatMap((g) => g.map((word) => [word, g[0]] as const)),
);
function terms(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu) ?? [])
      .filter((w) => !stop.has(w))
      .map((w) => concepts.get(w) ?? w),
  );
}

export type Signal = Span & { reason: string; score: number };
export function rankPassages(chars: string[], request: string) {
  const topic = terms(request.slice(-2000));
  const units: Array<Span & { text: string; words: Set<string> }> = [];
  const freq = new Map<string, number>();
  let start = 0;
  for (let i = 0; i < chars.length; i++) {
    if (
      i + 1 < chars.length &&
      chars[i] !== "\n" &&
      !(/[.!?。！？]/u.test(chars[i]) && /\s/u.test(chars[i + 1]))
    )
      continue;
    const end = i + 1;
    while (start < end && /\s/u.test(chars[start])) start++;
    if (end - start >= 12 && end - start <= 320) {
      const text = chars.slice(start, end).join("").trimEnd();
      const words = terms(text);
      if (words.size >= 3) {
        units.push({
          start,
          end: start + Array.from(text).length,
          text,
          words,
        });
        for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
      }
    }
    start = end;
  }
  const ranked: Signal[] = [];
  const seen = new Set<string>();
  for (const { start, end, text, words } of units) {
    if (seen.has(text)) continue;
    seen.add(text);
    const condition =
      /\b(?:except (?:for|when|if)|subject to|provided that|depends? on|contingent on|only once|as long as|otherwise|in the event of|prerequisite)\b/i.test(
        text,
      );
    const cause =
      /\b(?:because|so that|due to|root cause|in order to|as a result|therefore|reason for|caused by|that means|which means)\b/i.test(
        text,
      );
    const matches = [...words].filter((w) => topic.has(w));
    const weight = matches.reduce(
      (sum, w) => sum + Math.log2((units.length + 1) / (freq.get(w)! + 1)),
      0,
    );
    // Avoid promoting every row just because the topic labels the whole list.
    const focused = matches.length >= 2 && weight >= 1.5;
    if (!condition && !cause && !focused) continue;
    const reason = condition ? "Condition" : cause ? "Reason" : "Request match";
    const score =
      (condition ? 5 : cause ? 3 : 0) + Math.min(7, weight) + (focused ? 3 : 0);
    ranked.push({
      start,
      end,
      reason,
      score: score / Math.sqrt(48 + end - start),
    });
  }
  return ranked
    .sort((a, b) => b.score - a.score || b.start - a.start)
    .slice(0, 4);
}
