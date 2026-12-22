export type Mode = "keep" | "pin" | "shorten" | "cut";
export type Part = {
  role: "user" | "assistant";
  text: string;
  mode: Mode;
  brief: string;
};

export function estimate(text: string) {
  return Math.ceil(text.length / 4);
}

// Only display text blocks. Never stringify arbitrary tool, thinking or image payloads.
export function readParts(messages: unknown[]): Part[] {
  const parts: Part[] = [];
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
    const excerpt = Array.from(text).slice(0, 200).join("");
    parts.push({
      role,
      text,
      mode: "keep",
      brief: excerpt + (excerpt.length < text.length ? "…" : ""),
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
    part.text.length > 320
      ? { ...part, mode: "shorten" }
      : part,
  );
}
