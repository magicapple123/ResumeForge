// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_CLOSED,
  JOB_STATUS_OPEN,
  JOB_TYPE_OPTIONS,
} from "../../../types/job";
import {
  emptyJobInput,
  isHttpUrl,
  jobExcerpt,
  jobRecognitionOptions,
  jobRecognitionLabel,
  jobStatusLabel,
  jobStatusOptions,
  jobTypeLabel,
  jobTypeOptions,
  normalizeJobInput,
  resolveFavoriteChange,
} from "./jobFields";

const keyOnly = (key: string) => key;

describe("resolveFavoriteChange", () => {
  it("stamps favorited_at when favoriting and clears it when unfavoriting", () => {
    const now = "2026-12-28 13:42:30";
    const off = { favorite: false, favorited_at: null, favorited_at_estimated: false };
    expect(resolveFavoriteChange(off, true, now)).toEqual({
      favorite: true,
      favorited_at: now,
      favorited_at_estimated: false,
    });
    const on = { favorite: true, favorited_at: now, favorited_at_estimated: false };
    expect(resolveFavoriteChange(on, false, now)).toEqual({
      favorite: false,
      favorited_at: null,
      favorited_at_estimated: false,
    });
  });

  it("is idempotent and keeps the original favorite timestamp", () => {
    const now = "2026-12-28 13:42:30";
    const on = {
      favorite: true,
      favorited_at: "2026-01-01 00:00:00",
      favorited_at_estimated: true,
    };
    expect(resolveFavoriteChange(on, true, now)).toBeNull();
    const off = { favorite: false, favorited_at: null, favorited_at_estimated: false };
    expect(resolveFavoriteChange(off, false, now)).toBeNull();
  });

  it("backfills a missing timestamp for an already-favorite row", () => {
    const now = "2026-12-28 13:42:30";
    const legacy = { favorite: true, favorited_at: null, favorited_at_estimated: true };
    expect(resolveFavoriteChange(legacy, true, now)).toEqual({
      favorite: true,
      favorited_at: now,
      favorited_at_estimated: false,
    });
  });
});

describe("job input helpers", () => {
  it("fills protocol defaults for a new job", () => {
    const input = emptyJobInput();
    expect(input.title).toBe("");
    expect(input.job_type).toBe(JOB_TYPE_OPTIONS[0].value);
    expect(input.status).toBe(JOB_STATUS_OPEN);
    expect(input.recognition_source).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(input.favorite).toBe(false);
  });

  it("normalizes single-line fields while keeping long-form text intact", () => {
    const normalized = normalizeJobInput({
      ...emptyJobInput(),
      title: "  Role  ",
      company: "  Acme  ",
      location: "  Remote  ",
      salary: "  20k  ",
      job_type: "",
      status: "",
      description: "  keep\nspacing  ",
      requirements: " req ",
      additional_info: " info ",
      source_url: "  https://example.com  ",
      origin_source: "  Referral  ",
      note: "  note  ",
      recognition_source: "",
      favorite: 1 as unknown as boolean,
    });
    expect(normalized.title).toBe("Role");
    expect(normalized.company).toBe("Acme");
    expect(normalized.location).toBe("Remote");
    expect(normalized.salary).toBe("20k");
    expect(normalized.job_type).toBe(JOB_TYPE_OPTIONS[0].value);
    expect(normalized.status).toBe(JOB_STATUS_OPEN);
    expect(normalized.description).toBe("  keep\nspacing  ");
    expect(normalized.requirements).toBe(" req ");
    expect(normalized.additional_info).toBe(" info ");
    expect(normalized.source_url).toBe("https://example.com");
    expect(normalized.origin_source).toBe("Referral");
    expect(normalized.note).toBe("  note  ");
    expect(normalized.recognition_source).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(normalized.favorite).toBe(true);
  });

  it("extracts a single-line excerpt in priority order", () => {
    const base = {
      ...emptyJobInput(),
      description: "",
      requirements: "",
      additional_info: "",
      note: "",
    };
    expect(jobExcerpt({ ...base, description: "JD\n  text ", requirements: "Req" })).toBe(
      "JD text",
    );
    expect(jobExcerpt({ ...base, requirements: "Req" })).toBe("Req");
    expect(jobExcerpt({ ...base, additional_info: "Info" })).toBe("Info");
    expect(jobExcerpt({ ...base, note: "Note" })).toBe("Note");
    expect(jobExcerpt(base)).toBe("");
  });

  it("detects only http(s) links", () => {
    expect(isHttpUrl("https://example.com/jobs/1")).toBe(true);
    expect(isHttpUrl(" HTTP://example.com ")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("example.com")).toBe(false);
  });
});

describe("label lookups", () => {
  it("maps known values to message keys and falls back to raw data values", () => {
    expect(jobTypeLabel(JOB_TYPE_OPTIONS[1].value, keyOnly)).toBe("browserJobs.type.internship");
    expect(jobStatusLabel(JOB_STATUS_CLOSED, keyOnly)).toBe("browserJobs.status.closed");
    expect(jobRecognitionLabel(JOB_RECOGNITION_SOURCES[1], keyOnly)).toBe(
      "browserJobs.recognition.pasted",
    );
    expect(jobTypeLabel("legacy", keyOnly)).toBe("legacy");
    expect(jobStatusLabel("legacy", keyOnly)).toBe("legacy");
    expect(jobRecognitionLabel("legacy", keyOnly)).toBe("legacy");
  });

  it("appends an unknown legacy value to select options exactly once", () => {
    const types = jobTypeOptions(keyOnly);
    expect(types).toHaveLength(JOB_TYPE_OPTIONS.length);
    const withLegacy = jobTypeOptions(keyOnly, "legacy");
    expect(withLegacy).toHaveLength(JOB_TYPE_OPTIONS.length + 1);
    expect(withLegacy[withLegacy.length - 1]).toEqual({ value: "legacy", label: "legacy" });
    expect(jobTypeOptions(keyOnly, JOB_TYPE_OPTIONS[0].value)).toHaveLength(
      JOB_TYPE_OPTIONS.length,
    );
    expect(jobStatusOptions(keyOnly)).toHaveLength(3);
    expect(jobRecognitionOptions(keyOnly)).toHaveLength(JOB_RECOGNITION_SOURCES.length);
  });
});
