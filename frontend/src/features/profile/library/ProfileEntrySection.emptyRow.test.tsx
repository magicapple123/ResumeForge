// SPDX-License-Identifier: Apache-2.0
/**
 * 条目 29：资料分区空态是**横向单行**（`[24px 水印] 一句文案 …… [添加一条] [查看填写规则]`）。
 *
 * 这里钉住三条性质：
 * 1. 一个空分区只渲染**一块**横向行，且同时带 24px 线稿水印、合并后的一句文案、两个动作；
 * 2. 文案是**整句**（一个 i18n 键），不再是标题 + `<br>` + 提示的两层结构；
 * 3. 只读态点主按钮 → 进入编辑（onRequestEdit）；编辑态点主按钮 → 直接加一条。
 *
 * 夹具文案用 ASCII：这些是测试数据、不是产品文案。
 */
import { App as AntdApp, Form } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { makeField, makeSection } from "../../../test/profileWorkspaceFixture";
import type { FieldOut, SectionOut } from "./types";
import ProfileEntrySection from "./ProfileEntrySection";

const MULTI_KEY = "projects";
const SINGLETON_KEY = "summary";

function multiSection(): SectionOut {
  return makeSection(MULTI_KEY, "Projects", "multi", [makeField(MULTI_KEY, "name", "Name")]);
}

function singletonSection(): SectionOut {
  return makeSection(SINGLETON_KEY, "Summary", "singleton", [
    makeField(SINGLETON_KEY, "text", "Text"),
  ]);
}

function renderSection(
  section: SectionOut,
  options: { editing: boolean; entries?: Array<Record<string, string>> },
) {
  const onRequestEdit = vi.fn();
  const onAddEntry = vi.fn();
  const onOpenGuide = vi.fn();
  function Harness() {
    const [form] = Form.useForm();
    return (
      <AntdApp>
        <Form
          form={form}
          initialValues={{
            sections: {
              [section.key]: (options.entries ?? []).map((values, index) => ({
                entry_key: "entry-" + index,
                values,
              })),
            },
          }}
        >
          <ProfileEntrySection
            section={section}
            editing={options.editing}
            saving={false}
            entryLimit={20}
            singleLineMax={200}
            multiLineMax={2000}
            onRequestEdit={onRequestEdit}
            onAddEntry={onAddEntry}
            onRemoveEntry={vi.fn()}
            onSetPreference={vi.fn<(field: FieldOut, patch: { hidden?: boolean }) => void>()}
            onOpenGuide={onOpenGuide}
          />
        </Form>
      </AntdApp>
    );
  }
  render(<Harness />);
  return { onRequestEdit, onAddEntry, onOpenGuide };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("资料分区空态 · 横向单行", () => {
  it("空的多条分区只渲染一块横向行：24px 水印 + 整句文案 + 两个动作", () => {
    renderSection(multiSection(), { editing: true });
    const rows = document.querySelectorAll(".profile-entry-empty");
    expect(rows).toHaveLength(1);
    const row = rows[0];

    // 24px 水印（完全去掉水印会让「这里确实是空的」信号一起消失）。
    const watermark = row.querySelector("svg");
    expect(watermark).not.toBeNull();
    expect(watermark?.getAttribute("width")).toBe("24");
    expect(watermark?.getAttribute("height")).toBe("24");

    // 文案是一句（同一个 i18n 键），不再有标题 + <br> + 提示的两层结构。
    const text = row.querySelector(".profile-entry-empty-text");
    expect(text?.textContent).toBe(t("profileLibrary.section.emptyOneLine"));
    expect(row.querySelector("br")).toBeNull();

    // 动作右对齐成一簇：主按钮 + 填写规则链接。
    const actions = row.querySelector(".profile-entry-empty-actions");
    expect(actions?.querySelectorAll("button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: t("profileLibrary.section.addEntry") })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("profileLibrary.section.guideLink") }),
    ).toBeTruthy();
  });

  it("只读态点主按钮进入编辑；编辑态点主按钮直接加一条", () => {
    const readOnly = renderSection(multiSection(), { editing: false });
    fireEvent.click(screen.getByRole("button", { name: t("profileLibrary.section.addEntry") }));
    expect(readOnly.onRequestEdit).toHaveBeenCalledTimes(1);
    expect(readOnly.onAddEntry).not.toHaveBeenCalled();
    cleanup();

    const editable = renderSection(multiSection(), { editing: true });
    fireEvent.click(screen.getByRole("button", { name: t("profileLibrary.section.addEntry") }));
    expect(editable.onAddEntry).toHaveBeenCalledWith(MULTI_KEY);
    expect(editable.onRequestEdit).not.toHaveBeenCalled();
  });

  it("单例分区无值时同一块横向行，主按钮文案是「开始填写」", () => {
    const { onOpenGuide } = renderSection(singletonSection(), { editing: false });
    expect(document.querySelectorAll(".profile-entry-empty")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: t("profileLibrary.section.guideLink") }));
    expect(onOpenGuide).toHaveBeenCalledTimes(1);
  });
});
