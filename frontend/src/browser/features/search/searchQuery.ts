// SPDX-License-Identifier: Apache-2.0
/** Pure search helpers: trimmed keyword, LIKE escaping, bounded excerpts and deep links. */

export const SEARCH_LIMIT_PER_KIND = 10;
export const SEARCH_SUMMARY_LIMIT = 120;
export const SEARCH_TITLE_LIMIT = 80;

export const SEARCH_KINDS = [
  "job",
  "resume",
  "profile",
  "tracker",
  "interview_experience",
  "interview_review",
  "material",
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const INTERVIEW_KINDS: readonly SearchKind[] = ["interview_experience", "interview_review"];

export function normalizeSearchTerm(raw: string | null | undefined): string {
  return (raw ?? "").trim();
}

/** Literal-substring LIKE escaping: backslash first, then % and _; pair with ESCAPE '\\'. */
export function escapeLikeTerm(term: string): string {
  return (term ?? "").replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export function likePattern(term: string): string {
  return `%${escapeLikeTerm(normalizeSearchTerm(term))}%`;
}

export function normalizeWhitespace(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[\s\u00a0]+/g, " ").trim();
}

/** Collapse whitespace and cut to at most max code points; the ellipsis counts toward the cap. */
export function truncateText(raw: string | null | undefined, max = SEARCH_SUMMARY_LIMIT): string {
  const normalized = normalizeWhitespace(raw);
  if (max <= 0) return "";
  const chars = Array.from(normalized);
  if (chars.length <= max) return normalized;
  if (max === 1) return "…";
  return `${chars
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`;
}

function excerptAround(text: string, lowerNeedle: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  if (max <= 2) return truncateText(text, max);
  const jsIndex = lowerNeedle ? text.toLowerCase().indexOf(lowerNeedle) : -1;
  if (jsIndex < 0) return truncateText(text, max);
  const matchIndex = Array.from(text.slice(0, jsIndex)).length;
  const prefix = matchIndex > 24 ? "…" : "";
  const start = prefix ? matchIndex - 24 : 0;
  let end = Math.min(chars.length, start + max - prefix.length - 1);
  const suffix = end < chars.length ? "…" : "";
  end = Math.min(chars.length, start + max - prefix.length - suffix.length);
  const body = chars.slice(start, end).join("").trim();
  return `${prefix}${body}${end < chars.length ? "…" : ""}`;
}

/** Prefer the first candidate containing the keyword; always returns at most max code points. */
export function buildSummary(
  term: string,
  candidates: readonly (string | null | undefined)[],
  fallback = "",
  max = SEARCH_SUMMARY_LIMIT,
): string {
  const lowerNeedle = normalizeSearchTerm(term).toLowerCase();
  const texts = candidates.map(normalizeWhitespace).filter(Boolean);
  const matched = lowerNeedle
    ? texts.find((text) => text.toLowerCase().includes(lowerNeedle))
    : undefined;
  const chosen = matched ?? texts[0] ?? normalizeWhitespace(fallback);
  if (!chosen) return "";
  return matched && lowerNeedle
    ? excerptAround(chosen, lowerNeedle, max)
    : truncateText(chosen, max);
}

export function firstText(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    const text = normalizeWhitespace(value);
    if (text) return text;
  }
  return "";
}

export interface SearchHrefTarget {
  originalName?: string;
  sectionKey?: string;
  entryId?: string;
}

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

/** Deep links mirror each page's own query contract (jobs/resumes use q, profile uses section+entry). */
export function buildSearchHref(
  kind: SearchKind,
  term: string,
  target: SearchHrefTarget = {},
): string {
  const normalized = normalizeSearchTerm(term);
  switch (kind) {
    case "job":
      return withQuery("/jobs", { q: normalized });
    case "resume":
      return withQuery("/resumes", { q: normalized });
    case "profile":
      return withQuery("/profile", { section: target.sectionKey, entry: target.entryId });
    case "tracker":
      return "/tracker";
    case "interview_experience":
    case "interview_review":
      return "/interview";
    case "material":
      return withQuery("/materials", { q: target.originalName });
    default:
      return "/";
  }
}
