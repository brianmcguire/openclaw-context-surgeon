import { findDetails, type Detail } from "./details.js";
import { selectExcerpt, type Span } from "./excerpt.js";

export type Mode = "keep" | "pin" | "shorten" | "cut";
export type Part = {
  role: "user" | "assistant";
  text: string;
  mode: Mode;
  brief: string;
  details: Detail[];
  ranges?: Span[];
  reasons?: string[];
};

export function estimate(text: string) {
  return estimateLength(text.length);
}
function estimateLength(length: number) {
  return Math.ceil(length / 4);
}

// Only display text blocks. Never stringify arbitrary tool, thinking or image payloads.
export function readParts(messages: unknown[]): Part[] {
  const parts: Part[] = [];
  let request = "";
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const { role, content } = message as Record<string, unknown>;
    if (role !== "user" && role !== "assistant") continue;
    const text = (
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .flatMap((b) =>
                b?.type === "text" && typeof b.text === "string"
                  ? [b.text]
                  : [],
              )
              .join("\n")
          : ""
    ).trim();
    if (!text) continue;
    const details = findDetails(text);
    if (role === "user") request = text;
    const {
      brief: excerpt,
      ranges,
      reasons,
    } = role === "assistant"
      ? selectExcerpt(text, details, request)
      : {
          brief: Array.from(text).slice(0, 200).join(""),
          ranges: undefined,
          reasons: [],
        };
    parts.push({
      role,
      text,
      mode: "keep",
      details,
      ranges,
      reasons,
      brief:
        role === "user" && excerpt.length < text.length
          ? excerpt + "…"
          : excerpt,
    });
  }
  return parts;
}

export function content(part: Part) {
  if (part.mode === "cut") return "";
  return part.mode === "shorten" ? part.brief.trim() : part.text;
}

export function handoff(parts: Part[]) {
  const lines = parts.flatMap((part, i) => {
    const text = content(part);
    if (!text) return [];
    const kind =
      part.mode === "pin"
        ? " · pinned"
        : part.mode === "shorten"
          ? " · excerpt"
          : "";
    return ["[" + (i + 1) + " · " + part.role + kind + "]\n" + text];
  });
  return lines.length
    ? "Session handoff · quoted history for reference\n\n" + lines.join("\n\n")
    : "";
}

export function omissions(parts: Part[]) {
  return parts.flatMap((p, index) => {
    if (p.mode === "keep" || p.mode === "pin") return [];
    const kept = content(p);
    const seen = new Set<string>();
    return p.details.flatMap((detail) => {
      if (seen.has(detail.quote) || kept.includes(detail.quote)) return [];
      seen.add(detail.quote);
      return [{ index, ...detail }];
    });
  });
}

export function review(parts: Part[]) {
  const draft = handoff(parts);
  const original = handoff(parts.map((p) => ({ ...p, mode: "keep" })));
  const affected: number[] = [];
  let blank = false;
  parts.forEach((p, i) => {
    if (p.role === "user" && content(p) !== p.text) affected.push(i + 1);
    if (p.mode === "shorten" && !content(p)) blank = true;
  });
  return {
    draft,
    affected,
    omissions: omissions(parts),
    blank,
    before: estimate(original),
    after: estimate(draft),
  };
}

// Leave explicit decisions alone and preserve the latest answer in full.
export function trim(parts: Part[]) {
  const latest = parts.findLastIndex((p) => p.role === "assistant");
  return parts.map((part, i): Part =>
    part.mode === "keep" &&
    part.role === "assistant" &&
    i !== latest &&
    part.text.length > 480 &&
    part.brief.trim().length > 0 &&
    part.brief.length + 12 < part.text.length
      ? { ...part, mode: "shorten" }
      : part,
  );
}

// Capture the automatic comparison once when loading an unedited snapshot.
// Draft edits, including changes to the excerpt itself, must never affect it.
export function automaticBaseline(snapshot: Part[]) {
  return trim(snapshot.map((part) => ({ ...part })));
}

// Checks are intentionally scoped to their original message. A coincidental
// match in another reply or in a generated handoff header cannot pass a test.
export type Check = {
  question: string;
  phrase: string;
  index: number;
  focus?: string;
};
export function retention(parts: Part[], checks: Check[]) {
  return checks.map(({ index, phrase, question }) => {
    const part = parts[index];
    const original = !!(part && phrase.trim() && part.text.includes(phrase));
    return {
      question,
      index,
      phrase,
      original,
      retained: original && content(part).includes(phrase),
    };
  });
}
export function allocation(parts: Part[], draft: string) {
  const user = parts.reduce(
    (n, p) => n + (p.role === "user" ? content(p).length : 0),
    0,
  );
  const assistant = parts.reduce(
    (n, p) => n + (p.role === "assistant" ? content(p).length : 0),
    0,
  );
  // Round cumulative boundaries so the three categories sum to the draft.
  return [
    estimateLength(user),
    estimateLength(user + assistant) - estimateLength(user),
    estimate(draft) - estimateLength(user + assistant),
  ];
}

export function sessionUsage(row?: {
  totalTokens?: number;
  totalTokensFresh?: boolean;
  contextTokens?: number;
}) {
  const {
    totalTokens: used,
    contextTokens: limit,
    totalTokensFresh: fresh,
  } = row ?? {};
  return fresh === true &&
    typeof used === "number" &&
    Number.isSafeInteger(used) &&
    used >= 0 &&
    typeof limit === "number" &&
    Number.isSafeInteger(limit) &&
    limit > 0
    ? { used, limit }
    : null;
}

// The map uses disjoint categories and the same rounding as the handoff estimate.
export const groups = [
  "Assistant",
  "User",
  "Pinned",
  "Excerpts",
  "Labels",
  "Free",
];
export function group(p: Part) {
  return p.mode === "pin"
    ? 2
    : p.mode === "shorten"
      ? 3
      : p.role === "user"
        ? 1
        : 0;
}
export function tokenMap(parts: Part[], target: number) {
  const sizes = [0, 0, 0, 0];
  for (const p of parts) sizes[group(p)] += content(p).length;
  let chars = 0;
  const stops = sizes.map((n) => estimateLength((chars += n)));
  const used = estimate(handoff(parts));
  const scale = Math.max(used, target, 1);
  stops.push(used, scale);
  const counts = stops.map((end, i) => end - (stops[i - 1] ?? 0));
  const tiles = Array.from({ length: 384 }, (_, i) =>
    stops.findIndex((n) => n > ((i + 0.5) * scale) / 384),
  );
  return { counts, tiles, used, scale };
}
