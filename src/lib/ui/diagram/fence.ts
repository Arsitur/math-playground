/** Extracts the inner body of a markdown fenced code block matching any of `langs`. */
export function extractFence(text: string, langs: readonly string[]): string | null {
  const trimmed = text.trim();
  const match = /^```([a-zA-Z0-9_-]*)\s*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(trimmed);
  if (!match) return null;
  const lang = match[1].toLowerCase();
  if (langs.length > 0 && lang && !langs.includes(lang)) return null;
  return match[2].trim();
}

/** Unwraps optional markdown JSON/math-board fences and parses a JSON object. */
export function parseJsonCandidate(text: string, langs: readonly string[]): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const candidate = extractFence(trimmed, langs) ?? trimmed;
  if (!candidate.startsWith('{')) return undefined;
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}
