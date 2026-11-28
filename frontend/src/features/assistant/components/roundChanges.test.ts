// SPDX-License-Identifier: Apache-2.0
/** #31 聚合口径（纯函数）：只收本轮真实写入、动作与可撤销判定、对象落点。 */
import { describe, expect, it } from "vitest";
import type { AssistantToolCall } from "../../../types";
import { collectRoundChanges } from "./roundChanges";

function call(overrides: Partial<AssistantToolCall> = {}): AssistantToolCall {
  return {
    name: "update_resume_field",
    arguments: {},
    summary: "Updated one resume field",
    link: "/resumes",
    ok: true,
    error: "",
    changed: true,
    ...overrides,
  };
}

const RESUME_PREVIEW = {
  before: "3.8/4.0",
  after: "3.9/4.0",
  version_id: 12,
  undo_text: "Assistant snapshot before edit",
  resume_id: 3,
  revision: 9,
};

describe("collectRoundChanges", () => {
  it("counts every write in the round and nothing else", () => {
    const changes = collectRoundChanges([
      call(),
      // A read tool never claims a change; it must not be counted as "changed this round".
      call({ name: "list_jobs", changed: false, summary: "Listed jobs" }),
      // A failed write did not write anything.
      call({ name: "update_profile", ok: false, error: "boom", preview: null }),
      call({ name: "create_job", preview: null, changed: true }),
    ]);
    expect(changes.map((change) => change.tool)).toEqual(["update_resume_field", "create_job"]);
  });

  it("ignores messages without the changed flag (older messages are not guessed)", () => {
    expect(collectRoundChanges([call({ changed: undefined })])).toEqual([]);
  });

  it("ignores pending proposals: they have not written anything yet", () => {
    const proposal = {
      proposal_id: "p-1",
      tool_name: "update_profile",
      dataset_id: "main",
      preview: { target: "profile", scope: "single", changes: [] },
      created_at: "2026-11-28T00:00:00Z",
      expires_at: "2026-11-28T00:10:00Z",
      status: "pending" as const,
    };
    expect(
      collectRoundChanges([call({ name: "update_profile", preview: null, proposal })]),
    ).toEqual([]);
  });

  it("derives the action from the preview, not from the tool name", () => {
    const added = collectRoundChanges([
      call({ name: "add_resume_entry", preview: { ...RESUME_PREVIEW, before: null } }),
    ]);
    const removed = collectRoundChanges([
      call({ name: "update_resume_field", preview: { ...RESUME_PREVIEW, after: null } }),
    ]);
    expect(added[0].actionKey).toBe("toolCalls.round.action.create");
    expect(removed[0].actionKey).toBe("toolCalls.round.action.delete");
    expect(collectRoundChanges([call({ preview: RESUME_PREVIEW })])[0].actionKey).toBe(
      "toolCalls.round.action.update",
    );
  });

  it("falls back to the tool-name prefix when there is no preview", () => {
    expect(
      collectRoundChanges([call({ name: "create_claim", preview: null })])[0].actionKey,
    ).toBe("toolCalls.round.action.create");
    expect(
      collectRoundChanges([call({ name: "update_claim", preview: null })])[0].actionKey,
    ).toBe("toolCalls.round.action.update");
  });

  it("treats only resume document writes as undoable", () => {
    const [resumeWrite] = collectRoundChanges([call({ preview: RESUME_PREVIEW })]);
    expect(resumeWrite.undo).toEqual({ resumeId: 3, versionId: 12, revision: 9 });
    // A resume write without a snapshot version has nothing to restore: no fake button.
    const [noVersion] = collectRoundChanges([
      call({ preview: { ...RESUME_PREVIEW, version_id: null } }),
    ]);
    expect(noVersion.undo).toBeNull();
    const [profileWrite] = collectRoundChanges([
      call({ name: "update_profile", preview: null }),
    ]);
    expect(profileWrite.undo).toBeNull();
  });

  it("maps objects to a real page and keeps unknown tools honest", () => {
    const [job] = collectRoundChanges([call({ name: "create_job", preview: null })]);
    expect(job.objectKey).toBe("toolCalls.round.object.job");
    expect(job.page).toBe("/jobs");
    const [unknown] = collectRoundChanges([call({ name: "some_future_write_tool", preview: null })]);
    expect(unknown.objectKey).toBe("toolCalls.round.object.other");
    expect(unknown.page).toBeNull();
  });

  it("handles empty input", () => {
    expect(collectRoundChanges([])).toEqual([]);
    expect(collectRoundChanges(undefined)).toEqual([]);
    expect(collectRoundChanges(null)).toEqual([]);
  });
});
