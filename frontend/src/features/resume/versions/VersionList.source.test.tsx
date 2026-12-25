// SPDX-License-Identifier: Apache-2.0
/** W18 P1-3：版本来源徽标如实区分 pre_restore / assistant，不再一律显示「手动创建」。 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { VersionOut } from "./types";
import VersionList from "./VersionList";

function version(id: number, source: string): VersionOut {
  return {
    id,
    resume_id: 7,
    name: `来源-${source}`,
    change_summary: "",
    job_id: null,
    job_title: "",
    company: "",
    content_sha256: "",
    params_sha256: "",
    source_revision: 0,
    parent_version_id: null,
    frozen: false,
    source,
    created_at: "2026-12-25T10:00:00",
  };
}

afterEach(cleanup);

describe("VersionList 来源徽标（W18 P1-3）", () => {
  it("pre_restore 显示恢复前备份、assistant 显示助手修改前备份、仅 manual 显示手动创建", () => {
    const versions = [
      version(1, "pre_restore"),
      version(2, "assistant"),
      version(3, "restore"),
      version(4, "manual"),
      version(5, ""),
    ];
    render(
      <AntdApp>
        <VersionList
          versions={versions}
          loading={false}
          error=""
          actionError=""
          restoringId={null}
          conflict={null}
          currentRevision={1}
          onCreate={vi.fn()}
          onFreeze={vi.fn()}
          onRestore={vi.fn()}
          onCompare={vi.fn()}
          onRefresh={vi.fn()}
        />
      </AntdApp>,
    );
    expect(screen.getAllByText(t("versions.source.preRestore")).length).toBe(1);
    expect(screen.getAllByText(t("versions.source.assistant")).length).toBe(1);
    expect(screen.getAllByText(t("versions.source.restore")).length).toBe(1);
    // manual 与空串（旧数据）两条才是「手动创建」，其余来源不再被误标。
    expect(screen.getAllByText(t("versions.source.manual")).length).toBe(2);
  });
});
