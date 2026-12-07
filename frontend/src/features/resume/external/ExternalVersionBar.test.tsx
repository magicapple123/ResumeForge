// SPDX-License-Identifier: Apache-2.0
/**
 * 原件页版本条（#15）。
 *
 * 守四件事：
 * 1. 来源不同 → 措辞不同（`upload` 不说"当前"）；
 * 2. 「查看最初上传的版本」是**懒加载**：点之前一次请求都不发；
 * 3. 挑的是「时间倒序列表里最后一条 upload」，没有 upload 时回退到最早一条并改文案；
 * 4. #13 的体检标记位正常时不占位（没有 `health` 就不渲染）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { formatDateTime } from "../../../utils/format";
import ExternalVersionBar from "./ExternalVersionBar";
import { pickFirstUploaded, versionLabelKey } from "./revisionLabels";
import type { VersionPick } from "./revisionLabels";
import type { ExternalResumeRevision } from "../../../api/externalResumes";

const apiMocks = vi.hoisted(() => ({ listExternalResumeRevisions: vi.fn() }));
vi.mock("../../../api/externalResumes", () => apiMocks);

const RECORD = {
  id: 7,
  file_id: 21,
  name: "resume.pdf",
  mime: "application/pdf",
  text_chars: 12,
  has_text: true,
  job_id: null,
  job_title: "",
  created_at: "2026-11-10T10:00:00",
  updated_at: "2026-11-10T12:30:00",
  warnings: [],
  text: "Zhang San Backend Engineer",
  current_source: "edit",
};

/** 历史行夹具：后端按 `created_at desc` 返回，所以列表第 0 条是最新的。 */
function revisionOf(
  id: number,
  source: string,
  createdAt: string,
  current = false,
): ExternalResumeRevision {
  return {
    id,
    file_id: 20 + id,
    text_chars: 12,
    has_text: true,
    source,
    created_at: createdAt,
    current,
  };
}

function renderBar(
  overrides: Partial<typeof RECORD> = {},
  onViewRevision: (revision: VersionPick) => void = vi.fn(),
  health?: ReactNode,
) {
  const handle = vi.fn(onViewRevision);
  render(
    <AntdApp>
      <ExternalVersionBar
        record={{ ...RECORD, ...overrides }}
        onViewRevision={handle}
        health={health}
      />
    </AntdApp>,
  );
  return { onViewRevision: handle };
}

beforeEach(() => {
  apiMocks.listExternalResumeRevisions.mockReset().mockResolvedValue({
    resume_id: 7,
    total: 2,
    items: [
      revisionOf(6, "edit", "2026-11-10T12:00:00", true),
      revisionOf(5, "upload", "2026-11-10T10:00:00"),
    ],
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ExternalVersionBar", () => {
  it("来源是编辑：说「当前版本 · 经过改字」，并给出到最初上传版的入口", () => {
    renderBar();

    expect(screen.getByTestId("external-version-label")).toHaveTextContent(
      t("externalEdit.versionBar.currentEdited"),
    );
    expect(screen.getByTestId("external-version-source")).toHaveTextContent(
      t("externalEdit.revisions.source.edit"),
    );
    expect(screen.getByTestId("external-version-saved-at")).toHaveTextContent(
      t("externalEdit.versionBar.savedAt", { time: formatDateTime(RECORD.updated_at) }),
    );
    expect(screen.getByTestId("external-version-view-uploaded")).toHaveTextContent(
      t("externalEdit.versionBar.viewUploaded"),
    );
  });

  it("Q4-C 历史开关关闭：即使来源是编辑，也不给「查看最初上传的版本」入口", () => {
    render(
      <AntdApp>
        <ExternalVersionBar record={RECORD} onViewRevision={vi.fn()} showRevisionEntry={false} />
      </AntdApp>,
    );
    expect(screen.queryByTestId("external-version-view-uploaded")).toBeNull();
  });

  it("来源是 upload：说「最初上传的版本」，没有跳转按钮、也不挂来源 chip", () => {
    renderBar({ current_source: "upload" });

    expect(screen.getByTestId("external-version-label")).toHaveTextContent(
      t("externalEdit.versionBar.uploaded"),
    );
    // 这一页就是最初那份，再给一个"查看最初版本"的按钮只会让人以为还有更早的。
    expect(screen.queryByTestId("external-version-view-uploaded")).toBeNull();
    expect(screen.queryByTestId("external-version-source")).toBeNull();
  });

  it("来源未知：只说「当前版本」，不猜来源", () => {
    renderBar({ current_source: "" });

    expect(screen.getByTestId("external-version-label")).toHaveTextContent(
      t("externalEdit.versionBar.current"),
    );
    expect(screen.queryByTestId("external-version-source")).toBeNull();
    // 不知道来源不等于一定是最初版，所以入口仍然给。
    expect(screen.getByTestId("external-version-view-uploaded")).toBeInTheDocument();
  });

  it("懒加载：点击前不请求历史版本，点击后挑「最早那条 upload」并交给弹层", async () => {
    const { onViewRevision } = renderBar();

    expect(apiMocks.listExternalResumeRevisions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("external-version-view-uploaded"));

    await waitFor(() => {
      expect(onViewRevision).toHaveBeenCalledWith({
        id: 5,
        created_at: "2026-11-10T10:00:00",
        source: "upload",
      });
    });
    expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledTimes(1);
    expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledWith(7);
  });

  it("最初那份已被清理：回退到最早可用的一条，按钮文案改成「查看最早版本」", async () => {
    apiMocks.listExternalResumeRevisions.mockResolvedValue({
      resume_id: 7,
      total: 2,
      items: [
        revisionOf(6, "edit", "2026-11-10T12:00:00", true),
        revisionOf(3, "restore", "2026-11-09T09:00:00"),
      ],
    });
    const { onViewRevision } = renderBar();

    fireEvent.click(screen.getByTestId("external-version-view-uploaded"));

    await waitFor(() => {
      expect(onViewRevision).toHaveBeenCalledWith({
        id: 3,
        created_at: "2026-11-09T09:00:00",
        source: "restore",
      });
    });
    // 文案如实改口：不说"最初上传"，因为最初那份已经不在了。
    expect(screen.getByTestId("external-version-view-uploaded")).toHaveTextContent(
      t("externalEdit.versionBar.viewEarliest"),
    );
  });

  it("读取历史版本失败：给可重试的说明，不跳到空白页", async () => {
    apiMocks.listExternalResumeRevisions.mockRejectedValue(new Error("boom"));
    const { onViewRevision } = renderBar();

    fireEvent.click(screen.getByTestId("external-version-view-uploaded"));

    expect(await screen.findByTestId("external-version-failed")).toHaveTextContent(
      t("externalEdit.versionBar.viewFailed"),
    );
    expect(onViewRevision).not.toHaveBeenCalled();
    // 按钮仍在，用户可以再点一次。
    expect(screen.getByTestId("external-version-view-uploaded")).toBeInTheDocument();
  });

  it("#13 的体检标记位：不传时不占位，传了就显示在同一行", () => {
    const { onViewRevision } = renderBar();
    expect(screen.queryByTestId("external-version-health")).toBeNull();
    cleanup();
    render(
      <AntdApp>
        <ExternalVersionBar
          record={RECORD}
          onViewRevision={onViewRevision}
          health={<span data-testid="health-mark">x</span>}
        />
      </AntdApp>,
    );
    expect(screen.getByTestId("external-version-health")).toContainElement(
      screen.getByTestId("health-mark"),
    );
  });
});

describe("versionLabelKey / pickFirstUploaded（纯函数）", () => {
  it("四个已知来源各有自己的措辞，未知来源回落到「当前版本」", () => {
    expect(versionLabelKey("upload")).toBe("externalEdit.versionBar.uploaded");
    expect(versionLabelKey("edit")).toBe("externalEdit.versionBar.currentEdited");
    expect(versionLabelKey("restore")).toBe("externalEdit.versionBar.currentRestored");
    expect(versionLabelKey("recognize")).toBe("externalEdit.versionBar.currentRecognized");
    expect(versionLabelKey("")).toBe("externalEdit.versionBar.current");
    expect(versionLabelKey("mystery")).toBe("externalEdit.versionBar.current");
  });

  it("时间倒序列表里取最后一条 upload；一条都没有时回退到最早一条并标记 fellBack", () => {
    const uploaded = pickFirstUploaded([
      revisionOf(9, "edit", "2026-11-10T12:00:00", true),
      revisionOf(8, "upload", "2026-11-10T11:00:00"),
      revisionOf(5, "upload", "2026-11-10T10:00:00"),
    ]);
    expect(uploaded.revision?.id).toBe(5);
    expect(uploaded.fellBack).toBe(false);

    const withoutUpload = pickFirstUploaded([
      revisionOf(9, "edit", "2026-11-10T12:00:00", true),
      revisionOf(4, "recognize", "2026-11-08T10:00:00"),
    ]);
    expect(withoutUpload.revision?.id).toBe(4);
    expect(withoutUpload.fellBack).toBe(true);

    expect(pickFirstUploaded([])).toEqual({ revision: null, fellBack: false });
  });
});
