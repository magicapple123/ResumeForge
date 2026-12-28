// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_CLOSED,
  JOB_STATUS_OPEN,
  JOB_TYPE_OPTIONS,
} from "../../../types/job";
import {
  JSON_RECOGNITION_SOURCE,
  PASTED_RECOGNITION_SOURCE,
  parseJobImportJson,
  validatePastedJob,
} from "./importJobs";

const TYPE_VALUES = JOB_TYPE_OPTIONS.map((option) => option.value);

describe("parseJobImportJson", () => {
  it("accepts a single object and fills desktop defaults", () => {
    const result = parseJobImportJson(
      JSON.stringify({ title: "  Frontend Engineer  ", company: "  Acme  " }),
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.total).toBe(1);
    expect(result.skipped).toEqual([]);
    expect(result.valid).toHaveLength(1);
    const job = result.valid[0];
    expect(job.title).toBe("Frontend Engineer");
    expect(job.company).toBe("Acme");
    expect(job.location).toBe("");
    expect(job.salary).toBe("");
    expect(job.job_type).toBe(TYPE_VALUES[0]);
    expect(job.status).toBe(JOB_STATUS_OPEN);
    expect(job.recognition_source).toBe(JSON_RECOGNITION_SOURCE);
    expect(JSON_RECOGNITION_SOURCE).toBe(JOB_RECOGNITION_SOURCES[0]);
    expect(job.favorite).toBe(false);
    expect(job.description).toBe("");
    expect(job.requirements).toBe("");
    expect(job.additional_info).toBe("");
    expect(job.source_url).toBe("");
    expect(job.origin_source).toBe("");
    expect(job.note).toBe("");
  });

  it("accepts an array and maps every supported field", () => {
    const result = parseJobImportJson(
      JSON.stringify([
        {
          title: "Data Analyst",
          company: "Globex",
          location: "Shanghai",
          salary: "20k",
          job_type: TYPE_VALUES[1],
          status: JOB_STATUS_CLOSED,
          description: "Analyze data",
          requirements: "SQL",
          additional_info: "Bonus",
          source_url: "https://example.com/jobs/2",
          origin_source: "Referral",
          note: "Call back",
          favorite: true,
        },
        { title: "Backend Engineer" },
      ]),
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.total).toBe(2);
    expect(result.skipped).toEqual([]);
    expect(result.valid).toHaveLength(2);
    const first = result.valid[0];
    expect(first.title).toBe("Data Analyst");
    expect(first.company).toBe("Globex");
    expect(first.location).toBe("Shanghai");
    expect(first.salary).toBe("20k");
    expect(first.job_type).toBe(TYPE_VALUES[1]);
    expect(first.status).toBe(JOB_STATUS_CLOSED);
    expect(first.description).toBe("Analyze data");
    expect(first.requirements).toBe("SQL");
    expect(first.additional_info).toBe("Bonus");
    expect(first.source_url).toBe("https://example.com/jobs/2");
    expect(first.origin_source).toBe("Referral");
    expect(first.note).toBe("Call back");
    expect(first.favorite).toBe(true);
    expect(result.valid[1].title).toBe("Backend Engineer");
  });

  it("keeps long-form text verbatim while trimming single-line fields", () => {
    const result = parseJobImportJson(
      JSON.stringify({
        title: " Role ",
        location: "  Remote  ",
        description: "  line 1\nline 2  ",
        note: " note ",
      }),
    );
    expect(result.valid[0].location).toBe("Remote");
    expect(result.valid[0].description).toBe("  line 1\nline 2  ");
    expect(result.valid[0].note).toBe(" note ");
  });

  it("skips items with a missing, blank, or non-text title and reports the index", () => {
    const result = parseJobImportJson(
      JSON.stringify([
        { title: "Good" },
        { company: "No title" },
        { title: "   " },
        { title: 123 },
      ]),
    );
    expect(result.total).toBe(4);
    expect(result.valid.map((job) => job.title)).toEqual(["Good"]);
    expect(result.skipped).toEqual([
      { index: 1, title: "", issues: [{ field: "title", code: "required" }] },
      { index: 2, title: "", issues: [{ field: "title", code: "required" }] },
      { index: 3, title: "", issues: [{ field: "title", code: "invalid-type" }] },
    ]);
  });

  it("reports a single bad object as skipped without dropping the batch", () => {
    const result = parseJobImportJson(JSON.stringify({ company: "Acme" }));
    expect(result.total).toBe(1);
    expect(result.valid).toEqual([]);
    expect(result.skipped).toEqual([
      { index: 0, title: "", issues: [{ field: "title", code: "required" }] },
    ]);
  });

  it("accepts boundary lengths and rejects values over the limits", () => {
    const maxTitle = "t".repeat(128);
    const longTitle = "t".repeat(129);
    const maxDescription = "d".repeat(200000);
    const longDescription = "d".repeat(200001);
    const result = parseJobImportJson(
      JSON.stringify([
        { title: maxTitle, description: maxDescription },
        { title: longTitle },
        { title: "Overlong body", description: longDescription },
        { title: "Overlong company", company: "c".repeat(129) },
      ]),
    );
    expect(result.total).toBe(4);
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0].title).toBe(maxTitle);
    expect(result.valid[0].description).toHaveLength(200000);
    expect(result.skipped).toEqual([
      { index: 1, title: longTitle, issues: [{ field: "title", code: "too-long", max: 128 }] },
      {
        index: 2,
        title: "Overlong body",
        issues: [{ field: "description", code: "too-long", max: 200000 }],
      },
      {
        index: 3,
        title: "Overlong company",
        issues: [{ field: "company", code: "too-long", max: 128 }],
      },
    ]);
  });

  it("rejects wrong field types, unknown options and non-boolean favorite", () => {
    const result = parseJobImportJson(
      JSON.stringify({
        title: "Role",
        company: 7,
        job_type: "not-a-type",
        status: "not-a-status",
        favorite: "yes",
        unknown_field: "ignored",
      }),
    );
    expect(result.valid).toEqual([]);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0].issues).toEqual([
      { field: "company", code: "invalid-type" },
      { field: "job_type", code: "invalid-option" },
      { field: "status", code: "invalid-option" },
      { field: "favorite", code: "invalid-favorite" },
    ]);
  });

  it("skips non-object entries inside an array", () => {
    const result = parseJobImportJson(
      JSON.stringify([{ title: "One" }, null, { title: "Two" }, 7, ["nested"]]),
    );
    expect(result.total).toBe(5);
    expect(result.valid.map((job) => job.title)).toEqual(["One", "Two"]);
    expect(result.skipped).toEqual([
      { index: 1, title: "", issues: [{ field: "item", code: "not-object" }] },
      { index: 3, title: "", issues: [{ field: "item", code: "not-object" }] },
      { index: 4, title: "", issues: [{ field: "item", code: "not-object" }] },
    ]);
  });

  it("reports empty input, invalid JSON and unsupported top-level shapes", () => {
    expect(parseJobImportJson("")).toMatchObject({
      errorCode: "empty",
      valid: [],
      skipped: [],
      total: 0,
    });
    expect(parseJobImportJson("   ")).toMatchObject({ errorCode: "empty" });
    expect(parseJobImportJson("{bad json")).toMatchObject({
      errorCode: "invalid-json",
      valid: [],
      skipped: [],
    });
    expect(parseJobImportJson("[]")).toMatchObject({ errorCode: "empty", total: 0 });
    expect(parseJobImportJson('"text"')).toMatchObject({ errorCode: "unsupported-shape" });
    expect(parseJobImportJson("42")).toMatchObject({ errorCode: "unsupported-shape" });
    expect(parseJobImportJson("null")).toMatchObject({ errorCode: "unsupported-shape" });
  });

  it("ignores unknown fields and keeps valid items when others fail", () => {
    const result = parseJobImportJson(
      JSON.stringify([{ title: "Keeper", unknown_field: "ignored" }, { title: "" }]),
    );
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0].title).toBe("Keeper");
    expect(result.skipped.map((entry) => entry.index)).toEqual([1]);
    expect("unknown_field" in result.valid[0]).toBe(false);
  });
});

describe("validatePastedJob", () => {
  it("builds one job with the pasted-text recognition source and JD as description", () => {
    const result = validatePastedJob({
      title: " Data Analyst ",
      company: " Acme ",
      job_type: TYPE_VALUES[1],
      location: "Shanghai",
      description: "JD body\nline 2",
    });
    expect(result.issues).toEqual([]);
    expect(result.input).toBeDefined();
    const job = result.input!;
    expect(job.title).toBe("Data Analyst");
    expect(job.company).toBe("Acme");
    expect(job.description).toBe("JD body\nline 2");
    expect(job.location).toBe("Shanghai");
    expect(job.job_type).toBe(TYPE_VALUES[1]);
    expect(job.recognition_source).toBe(PASTED_RECOGNITION_SOURCE);
    expect(PASTED_RECOGNITION_SOURCE).toBe(JOB_RECOGNITION_SOURCES[1]);
    expect(job.status).toBe(JOB_STATUS_OPEN);
    expect(job.favorite).toBe(false);
  });

  it("defaults missing optional fields", () => {
    const result = validatePastedJob({ title: "Role" });
    expect(result.issues).toEqual([]);
    expect(result.input).toMatchObject({
      title: "Role",
      job_type: TYPE_VALUES[0],
      status: JOB_STATUS_OPEN,
      description: "",
      favorite: false,
      recognition_source: PASTED_RECOGNITION_SOURCE,
    });
  });

  it("reports title and length issues from the pasted form", () => {
    const missing = validatePastedJob({ title: "  " });
    expect(missing.input).toBeUndefined();
    expect(missing.issues).toEqual([{ field: "title", code: "required" }]);
    const long = validatePastedJob({
      title: "t".repeat(129),
      description: "d".repeat(200001),
      job_type: "bad",
    });
    expect(long.input).toBeUndefined();
    expect(long.issues).toEqual([
      { field: "title", code: "too-long", max: 128 },
      { field: "job_type", code: "invalid-option" },
      { field: "description", code: "too-long", max: 200000 },
    ]);
  });
});
