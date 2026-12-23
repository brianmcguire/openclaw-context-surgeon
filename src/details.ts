// Local heuristics only. No checks, embeddings or session-specific vocabulary.
const rules = [
  [
    "Correction",
    /\b(?:correction|corrected|supersedes?|revised|replaces?|instead of|no longer|actually|changed (?:from|to)|updated (?:to|from)|disregard (?:the )?(?:earlier|previous)|(?:new|revised) (?:value|date|amount|total)|was changed)\b/i,
  ],
  [
    "Constraint",
    /\b(?:do not|don['’]t|must(?: not)?|cannot|can['’]t|never|unless|only (?:if|after|when)|wait (?:for|until)|requires? approval|not (?:approved|authorized|allowed)|forbidden|prohibited|at most|at least|no more than|no later than|maximum|minimum|limit(?:ed)? to|read[- ]only|without (?:permission|approval|consent)|(?:hold|pause|stop) (?:until|pending)|only (?:use|allow|send|ship)|off limits|no (?:access|changes|exceptions)|requires? (?:consent|authorization)|not permitted|(?:staging|testing|internal|production) only)\b/i,
  ],
  [
    "Decision",
    /\b(?:decid(?:e[ds]?|ing)|decision|agreed|chosen|selected|approved|rejected|confirmed|settled on|going with|go with|opted for|final choice|signed off|opted to)\b/i,
  ],
  [
    "Deadline",
    /\b(?:deadline|due(?!\s+to\b)(?: date)?|expires?|cutoff|today|tomorrow|tonight|yesterday|eod|cob|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:by|before|until|after|on) (?:noon|midnight|next week|\d{1,2}\b)|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[:/]\d{1,2}(?:[:/]\d{2,4})?|\d{1,2}\s?(?:am|pm)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})\b/i,
  ],
  [
    "Commitment",
    /\b(?:i|we|you|they)['’]ll\b|\b(?:will|shall|promised|committed to|responsible for|assigned to|owned by|owner|assignee|point of contact|responsibility|handoff to|next steps?|action (?:item|required)|follow[- ]up|todo|agreed to|plan to|scheduled to)\b/i,
  ],
  [
    "Risk",
    /\b(?:blocked|blocker|failed|failure|error|warning|rollback|unresolved|at risk|timed? out|overdue|regression|unavailable|denied|cannot proceed|outage|pending approval)\b/i,
  ],
  [
    "Reference",
    /\b(?:ticket|issue|case|build|release|revision|order id|tracking number|reference id)\s*(?:[:=#-]\s*)?(?:[a-z]+-)?\d[\w.-]*\b|\bv?\d+\.\d+\.\d+(?:[-+][\w.-]+)?\b|\b(?:branch|repository|artifact|endpoint|target|region|environment|destination|location|contact)\s*[:=]\s*\S|\b[\w.-]+\.(?:json|ya?ml|toml|csv|sql|md|pdf|xlsx|zip|tgz)\b/i,
  ],
  [
    "Quantity",
    /[$€£¥]\s?\d+(?:[,.]\d+)*|\b\d[\d,.]*\s?(?:%|(?:[kmgwt]i?b|ms|sec(?:onds?)?|mins?|minutes?|hours?|days?|weeks?|months?|years?|kg|lbs?|km|units?|copies|boxes|licenses?|licences?|machines?|packages?|customers?|participants?|people|pounds?|batches|lots?|orders?|items?|users?|seats?|requests?|tokens?|records?|sheets?|files?|nodes?|servers?|instances?|dollars?|usd|eur|gbp|percent|x)\b)|\b(?:quantity|qty|count|total|budget|cap|cost|price|quota|remaining|balance)\s*(?:is |of |to |[:=]\s*)?\d+(?:[,.]\d+)*/i,
  ],
] as const;
export type Kind = (typeof rules)[number][0];
export type Detail = {
  start: number;
  end: number;
  kinds: Kind[];
  quote: string;
};
// A number standing alone under a short label needs that label in the handoff.
export function monetary(text: string) {
  return /[$€£¥]\s?\d|\d\s?(?:dollars?|usd|eur|gbp)\b/i.test(text);
}
export function priority(detail: Detail) {
  return rules.findIndex(([kind]) => detail.kinds.includes(kind));
}

// Offsets use Unicode code points so the excerpt can slice safely. In very
// long lines, keep context around matches without treating the whole log as a fact.
export function findDetails(text: string): Detail[] {
  const chars = Array.from(text);
  const details: Detail[] = [];
  let start = 0;
  function collect(end: number) {
    while (start < end && /\s/u.test(chars[start])) start++;
    while (end > start && /\s/u.test(chars[end - 1])) end--;
    if (end <= start) return;
    const quote = chars.slice(start, end).join("");
    const kinds = rules
      .filter(([, pattern]) => pattern.test(quote))
      .map(([kind]) => kind);
    if (!kinds.length) return;
    if (end - start <= 360) {
      let from = start;
      if (
        kinds.includes("Quantity") &&
        /^(?:[-*•]\s*)?(?:[$€£¥]\s*)?\d/.test(quote)
      ) {
        const prefix = chars.slice(Math.max(0, start - 100), start).join("");
        const heading = prefix.match(
          /(?:^|\n|[.!?。！？][ \t]+)([^\n:]{1,84}:[ \t]*\r?\n[ \t]*)$/u,
        );
        if (heading) from -= Array.from(heading[1].trimStart()).length;
      }
      details.push({
        start: from,
        end,
        kinds,
        quote: chars.slice(from, end).join(""),
      });
      return;
    }
    const matches = rules
      .flatMap(([kind, pattern]) =>
        Array.from(quote.matchAll(new RegExp(pattern.source, "gi")), (m) => ({
          at: m.index,
          kind,
        })),
      )
      .sort((a, b) => a.at - b.at);
    let offset = 0,
      index = start;
    for (const hit of matches) {
      while (offset < hit.at) offset += chars[index++].length;
      const last = details.at(-1);
      if (last && last.start >= start && index + 48 < last.end) {
        if (!last.kinds.includes(hit.kind)) last.kinds.push(hit.kind);
        continue;
      }
      const left = Math.max(start, index - 64),
        right = Math.min(end, index + 144);
      details.push({
        start: left,
        end: right,
        kinds: [hit.kind],
        quote: chars.slice(left, right).join("").trim(),
      });
    }
  }
  for (let i = 0; i < chars.length; i++) {
    if (
      i + 1 === chars.length ||
      chars[i] === "\n" ||
      (/[.!?。！？]/u.test(chars[i]) && /\s/u.test(chars[i + 1]))
    ) {
      collect(i + 1);
      start = i + 1;
    }
  }
  return details;
}

// Keep numbers attached to units. A changed quantity in a repetitive
// inventory is meaningful even if the surrounding row looks identical.
export function detailShape(d: Detail) {
  if (d.kinds.some((k) => k !== "Quantity"))
    return d.quote.toLowerCase().replace(/\s+/g, " ");
  const pattern = rules.find(([kind]) => kind === "Quantity")![1];
  const quantities = d.quote.match(new RegExp(pattern.source, "gi")) ?? [];
  return (
    d.quote.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ") +
    "|" +
    quantities.join("|")
  );
}

// Repeated inventory and log lines should not consume the same allowance
// as independent instructions. Count their distinct wording and categories.
export function detailBudget(text: string, details: Detail[], length: number) {
  const shapes = new Set(details.map(detailShape));
  const kinds = new Set(details.flatMap((d) => d.kinds));
  const vocabulary = new Set(text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []);
  const extra =
    Math.min(960, shapes.size * 85 + kinds.size * 45) +
    Math.min(480, vocabulary.size * 3);
  return {
    limit: Math.min(
      720 + extra,
      Math.floor(length * (shapes.size >= 3 ? 0.88 : 0.78)),
    ),
    varied: vocabulary.size >= 10,
  };
}
