import { describe, expect, it } from "vitest";
import { sheetKey } from "./sheetKey";

describe("sheetKey", () => {
  it("keeps search in the key for query-driven pages", () => {
    expect(sheetKey("/settings", "?tab=ai")).toBe("/settings?tab=ai");
    expect(sheetKey("/profile", "?section=projects")).toBe("/profile?section=projects");
  });

  it("keeps /ai mounted when its deep-link query is cleared", () => {
    expect(sheetKey("/ai", "?workflow=job_compare&jobs=1,2")).toBe("/ai");
    expect(sheetKey("/ai", "")).toBe("/ai");
  });
});
