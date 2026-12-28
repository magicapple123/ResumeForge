// SPDX-License-Identifier: Apache-2.0
/** Cross-entity LIKE search over the active dataset (jobs, resumes, profile, tracker, interviews, files). */
import { PROFILE_SECTIONS } from "../../core/contract";
import { BASIC_INFO_PRIVATE_KEYS, parseValues } from "../../domain/profileEntries";
import type { BrowserPlatform } from "../../platform/contracts";
import { formatFileSize } from "../materials/format";
import {
  SEARCH_LIMIT_PER_KIND,
  SEARCH_SUMMARY_LIMIT,
  SEARCH_TITLE_LIMIT,
  buildSearchHref,
  buildSummary,
  firstText,
  likePattern,
  normalizeSearchTerm,
  normalizeWhitespace,
  truncateText,
  type SearchKind,
} from "./searchQuery";

export interface SearchResultItem {
  id: number;
  title: string;
  summary: string;
  href: string;
  sectionKey?: string;
}

export interface SearchResultGroup {
  kind: SearchKind;
  items: SearchResultItem[];
  total: number;
}

export interface SearchResponse {
  term: string;
  groups: SearchResultGroup[];
  total: number;
}

interface TotalRow {
  total_count?: number | string | null;
}

interface JobRow extends TotalRow {
  id: number | string | null;
  title: string | null;
  company: string | null;
  description: string | null;
  requirements: string | null;
  note: string | null;
}

interface ResumeRow extends TotalRow {
  id: number | string | null;
  title: string | null;
  job_title: string | null;
  company: string | null;
  note: string | null;
}

interface TrackerRow extends TotalRow {
  id: number | string | null;
  company: string | null;
  title: string | null;
  stage_note: string | null;
  note: string | null;
  next_action: string | null;
}

interface ExperienceRow extends TotalRow {
  id: number | string | null;
  title: string | null;
  company: string | null;
  position: string | null;
  content: string | null;
}

interface ReviewRow extends TotalRow {
  id: number | string | null;
  job_title: string | null;
  company: string | null;
  resume_title: string | null;
  questions_text: string | null;
}

interface MaterialRow extends TotalRow {
  id: number | string | null;
  original_name: string | null;
  mime: string | null;
  size: number | string | null;
}

interface ProfileRow extends TotalRow {
  id: number | string | null;
  entry_id: string | null;
  section_key: string | null;
  values: string | Record<string, string> | null;
}

// Runtime SQL gets ESCAPE '\' (one backslash), matching backend search_matching.LIKE_ESCAPE.
const LIKE_ESCAPE_SQL = " ESCAPE '\\'";

function likeAny(columns: readonly string[]): string {
  return columns.map((column) => `${column} LIKE ?${LIKE_ESCAPE_SQL}`).join(" OR ");
}

const JOB_SQL = `SELECT id, title, company, description, requirements, note, COUNT(*) OVER() AS total_count
FROM job
WHERE deleted_at IS NULL
  AND (${likeAny(["title", "company", "description", "requirements", "note"])})
ORDER BY created_at DESC, id DESC
LIMIT ?`;

const RESUME_SQL = `SELECT id, title, job_title, company, note, COUNT(*) OVER() AS total_count
FROM resume_record
WHERE deleted_at IS NULL
  AND COALESCE(draft, 0) = 0
  AND (${likeAny(["title", "job_title", "company", "note"])})
ORDER BY created_at DESC, id DESC
LIMIT ?`;

const TRACKER_SQL = `SELECT id, company, title, stage_note, note, next_action, COUNT(*) OVER() AS total_count
FROM application_track
WHERE deleted_at IS NULL
  AND (${likeAny(["company", "title", "note"])})
ORDER BY created_at DESC, id DESC
LIMIT ?`;

const EXPERIENCE_SQL = `SELECT id, title, company, position, content, COUNT(*) OVER() AS total_count
FROM interview_experience
WHERE deleted_at IS NULL
  AND (${likeAny(["title", "company", "position", "content"])})
ORDER BY created_at DESC, id DESC
LIMIT ?`;

const REVIEW_SQL = `SELECT r.id, r.job_title, r.company, r.resume_title,
  CASE WHEN json_valid(r.questions) THEN (
    SELECT group_concat(CAST(j.value AS TEXT), ' ') FROM json_each(r.questions) AS j WHERE j.type = 'text'
  ) ELSE '' END AS questions_text,
  COUNT(*) OVER() AS total_count
FROM interview_review_record AS r
WHERE r.deleted_at IS NULL
  AND (
    r.job_title LIKE ?${LIKE_ESCAPE_SQL}
    OR r.company LIKE ?${LIKE_ESCAPE_SQL}
    OR r.resume_title LIKE ?${LIKE_ESCAPE_SQL}
    OR (CASE WHEN json_valid(r.questions) THEN EXISTS (
      SELECT 1 FROM json_each(r.questions) AS q
      WHERE q.type = 'text' AND CAST(q.value AS TEXT) LIKE ?${LIKE_ESCAPE_SQL}
    ) ELSE 0 END)
  )
ORDER BY r.created_at DESC, r.id DESC
LIMIT ?`;

const MATERIAL_SQL = `SELECT id, original_name, mime, size, COUNT(*) OVER() AS total_count
FROM user_file
WHERE original_name LIKE ?${LIKE_ESCAPE_SQL}
ORDER BY created_at DESC, id DESC
LIMIT ?`;

const HIDDEN_PROFILE_SQL = "SELECT field_id FROM profile_field_preference WHERE hidden = 1";

function buildProfileSql(excludedIds: readonly string[]): string {
  const keyFilter = excludedIds.length
    ? `AND j.key NOT IN (${excludedIds.map(() => "?").join(", ")})`
    : "";
  return `SELECT e.id, e.entry_id, e.section_key, e."values", COUNT(*) OVER() AS total_count
FROM profile_entry AS e
WHERE e.deleted_at IS NULL
  AND (
    CASE WHEN json_valid(e."values") THEN EXISTS (
      SELECT 1 FROM json_each(e."values") AS j
      WHERE j.type = 'text'
        ${keyFilter}
        AND CAST(j.value AS TEXT) LIKE ?${LIKE_ESCAPE_SQL}
    ) ELSE 0 END
  )
ORDER BY e.created_at DESC, e.id DESC
LIMIT ?`;
}

/** Mirrors desktop search_excluded_field_ids: hidden fields plus private/photo fields. */
const PRIVATE_PROFILE_FIELD_IDS: readonly string[] = PROFILE_SECTIONS.flatMap((section) =>
  section.fields
    .filter((field) => field.private || field.fieldType === "photo")
    .map((field) => field.fieldId),
);

// Display-only exclusions: never show contact/identity values from basic_info in a result snippet.
const BASIC_INFO_PRIVATE_FIELD_IDS: ReadonlySet<string> = new Set(
  [...BASIC_INFO_PRIVATE_KEYS].map((key) => `basic_info.${key}`),
);

function excludedProfileFieldIds(hiddenIds: readonly string[]): string[] {
  return [...new Set([...hiddenIds, ...PRIVATE_PROFILE_FIELD_IDS])];
}

function countTotal(rows: readonly TotalRow[], fallback: number): number {
  const total = Number(rows[0]?.total_count);
  return Number.isFinite(total) && total >= fallback ? total : fallback;
}

function jobItems(rows: readonly JobRow[], term: string): SearchResultItem[] {
  return rows.map((row) => ({
    id: Number(row.id ?? 0),
    title: truncateText(firstText(row.title, row.company), SEARCH_TITLE_LIMIT),
    summary: buildSummary(term, [row.company, row.description, row.requirements, row.note], ""),
    href: buildSearchHref("job", term),
  }));
}

function resumeItems(rows: readonly ResumeRow[], term: string): SearchResultItem[] {
  return rows.map((row) => ({
    id: Number(row.id ?? 0),
    title: truncateText(firstText(row.title, row.job_title, row.company), SEARCH_TITLE_LIMIT),
    summary: buildSummary(term, [row.company, row.job_title, row.note], ""),
    href: buildSearchHref("resume", term),
  }));
}

function trackerItems(rows: readonly TrackerRow[], term: string): SearchResultItem[] {
  return rows.map((row) => ({
    id: Number(row.id ?? 0),
    title: truncateText(firstText(row.title, row.company), SEARCH_TITLE_LIMIT),
    summary: buildSummary(term, [row.company, row.stage_note, row.note, row.next_action], ""),
    href: buildSearchHref("tracker", term),
  }));
}

function experienceItems(rows: readonly ExperienceRow[], term: string): SearchResultItem[] {
  return rows.map((row) => ({
    id: Number(row.id ?? 0),
    title: truncateText(firstText(row.title, row.position, row.company), SEARCH_TITLE_LIMIT),
    summary: buildSummary(term, [row.company, row.position, row.content], ""),
    href: buildSearchHref("interview_experience", term),
  }));
}

function reviewItems(rows: readonly ReviewRow[], term: string): SearchResultItem[] {
  return rows.map((row) => ({
    id: Number(row.id ?? 0),
    title: truncateText(
      firstText(row.job_title, row.resume_title, row.company),
      SEARCH_TITLE_LIMIT,
    ),
    summary: buildSummary(term, [row.company, row.resume_title, row.questions_text], ""),
    href: buildSearchHref("interview_review", term),
  }));
}

function materialItems(rows: readonly MaterialRow[], term: string): SearchResultItem[] {
  return rows.map((row) => {
    const name = String(row.original_name ?? "");
    const mime = String(row.mime ?? "");
    const sizeText = formatFileSize(Number(row.size ?? 0));
    return {
      id: Number(row.id ?? 0),
      title: truncateText(firstText(name), SEARCH_TITLE_LIMIT),
      summary: truncateText([mime, sizeText].filter(Boolean).join(" · "), SEARCH_SUMMARY_LIMIT),
      href: buildSearchHref("material", term, { originalName: name }),
    };
  });
}

function profileItems(
  rows: readonly ProfileRow[],
  term: string,
  displayExcluded: ReadonlySet<string>,
): SearchResultItem[] {
  const lowerNeedle = term.toLowerCase();
  return rows.map((row) => {
    const sectionKey = String(row.section_key ?? "");
    const entryId = String(row.entry_id ?? "");
    const safeTexts = Object.entries(parseValues(row.values))
      .filter(([fieldId]) => !displayExcluded.has(fieldId))
      .map(([, value]) => normalizeWhitespace(value))
      .filter(Boolean);
    const matched = lowerNeedle
      ? safeTexts.find((text) => text.toLowerCase().includes(lowerNeedle))
      : undefined;
    return {
      id: Number(row.id ?? 0),
      title: truncateText(firstText(...safeTexts), SEARCH_TITLE_LIMIT),
      summary: matched ? buildSummary(term, [matched], "") : "",
      href: buildSearchHref("profile", term, { sectionKey, entryId }),
      sectionKey,
    };
  });
}

export async function searchAll(
  platform: BrowserPlatform,
  rawTerm: string,
): Promise<SearchResponse> {
  const term = normalizeSearchTerm(rawTerm);
  if (!term) return { term: "", groups: [], total: 0 };
  const pattern = likePattern(term);
  const limit = SEARCH_LIMIT_PER_KIND;
  const [jobRows, resumeRows, hiddenRows, trackerRows, experienceRows, reviewRows, materialRows] =
    await Promise.all([
      platform.db.all<JobRow>(JOB_SQL, [pattern, pattern, pattern, pattern, pattern, limit]),
      platform.db.all<ResumeRow>(RESUME_SQL, [pattern, pattern, pattern, pattern, limit]),
      platform.db.all<{ field_id: string | null }>(HIDDEN_PROFILE_SQL),
      platform.db.all<TrackerRow>(TRACKER_SQL, [pattern, pattern, pattern, limit]),
      platform.db.all<ExperienceRow>(EXPERIENCE_SQL, [pattern, pattern, pattern, pattern, limit]),
      platform.db.all<ReviewRow>(REVIEW_SQL, [pattern, pattern, pattern, pattern, limit]),
      platform.db.all<MaterialRow>(MATERIAL_SQL, [pattern, limit]),
    ]);
  const hiddenIds = hiddenRows.map((row) => String(row.field_id ?? "")).filter(Boolean);
  const excluded = excludedProfileFieldIds(hiddenIds);
  const profileRows = await platform.db.all<ProfileRow>(buildProfileSql(excluded), [
    ...excluded,
    pattern,
    limit,
  ]);
  const displayExcluded = new Set<string>([...excluded, ...BASIC_INFO_PRIVATE_FIELD_IDS]);
  const jobs = jobItems(jobRows, term);
  const resumes = resumeItems(resumeRows, term);
  const profiles = profileItems(profileRows, term, displayExcluded);
  const trackers = trackerItems(trackerRows, term);
  const experiences = experienceItems(experienceRows, term);
  const reviews = reviewItems(reviewRows, term);
  const materials = materialItems(materialRows, term);
  const groups: SearchResultGroup[] = [
    { kind: "job", items: jobs, total: countTotal(jobRows, jobs.length) },
    { kind: "resume", items: resumes, total: countTotal(resumeRows, resumes.length) },
    { kind: "profile", items: profiles, total: countTotal(profileRows, profiles.length) },
    { kind: "tracker", items: trackers, total: countTotal(trackerRows, trackers.length) },
    {
      kind: "interview_experience",
      items: experiences,
      total: countTotal(experienceRows, experiences.length),
    },
    {
      kind: "interview_review",
      items: reviews,
      total: countTotal(reviewRows, reviews.length),
    },
    { kind: "material", items: materials, total: countTotal(materialRows, materials.length) },
  ];
  return { term, groups, total: groups.reduce((sum, group) => sum + group.total, 0) };
}
