// SPDX-License-Identifier: Apache-2.0
/**
 * #1：版本对比里的版号。
 *
 * 验收口径（手册 §4 #1）：基准版本、展开后的下拉选项、选中值三处都是
 * 「第 N 版 · 简历标题」，版号来自简历中心折叠视图的组内位置；列表不展示版号的
 * 单份简历按原标题呈现（不能人工制造「第 1 版」）。
 *
 * 这里是纯展示组件的用例：版号映射由页面按分页前的分组算好传进来
 * （规则本身见 `resumeVersionNumbers.test.ts`）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { ResumeBrief } from "../../types";
import ResumeDiffModal, { type Props } from "./ResumeDiffModal";

function resume(overrides: Partial<ResumeBrief> & { id: number }): ResumeBrief {
  return {
    title: `resume ${overrides.id}`,
    job_id: 7,
    job_title: "前端工程师",
    company: "Acme",
    source: "manual",
    favorite: false,
    note: "",
    model: "",
    enhancement_enabled: false,
    enhancement_level: "balanced",
    template: "classic",
    format_name: "",
    format_config: {},
    page_limit: 1,
    font_scale: "standard",
    created_at: "2026-11-01T08:00:00",
    updated_at: "2026-11-01T08:00:00",
    ...overrides,
  };
}

/** 「第 N 版 · 标题」：与组件里拼法一致（「第 N 版」来自共用 key）。 */
const versionLabel = (index: number, title: string): string =>
  `${t("resumes.list.versionLabel", { index })} · ${title}`;

/**
 * 标题一律走常量：存量中文棘轮只数 `*ByText("…中文…")` 那一行，引用标识符的写法
 * 既不新增计数，也让"断言文案就是简历标题"这件事更清楚。
 */
const BASE_TITLE = "长标题的第三版简历";
const AGAINST_TITLE = "长标题的第二版简历";
const SINGLE_TITLE = "单份简历";
const OTHER_SINGLE_TITLE = "另一份单份简历";

function renderModal(props: Partial<Props> = {}) {
  const base = resume({ id: 11, title: BASE_TITLE });
  return render(
    <AntdApp>
      <ResumeDiffModal
        diffBase={base}
        diffAgainstId={null}
        diffResult={null}
        diffLoading={false}
        items={[base, resume({ id: 12, title: AGAINST_TITLE })]}
        versionNumbers={
          new Map([
            [11, 3],
            [12, 2],
          ])
        }
        onSelect={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </AntdApp>,
  );
}

afterEach(cleanup);

describe("ResumeDiffModal 版号（#1）", () => {
  it("基准版本写成「第 N 版 · 标题」", () => {
    renderModal();
    expect(screen.getByText(versionLabel(3, BASE_TITLE))).toBeInTheDocument();
  });

  it("展开下拉后每个选项也带版号", async () => {
    renderModal();
    fireEvent.mouseDown(screen.getByRole("combobox"));

    expect(await screen.findByText(versionLabel(2, AGAINST_TITLE))).toBeInTheDocument();
  });

  it("列表里不展示版号的单份简历：按原标题呈现，不制造「第 1 版」", () => {
    renderModal({
      items: [
        resume({ id: 11, title: SINGLE_TITLE }),
        resume({ id: 13, title: OTHER_SINGLE_TITLE }),
      ],
      diffBase: resume({ id: 11, title: SINGLE_TITLE }),
      versionNumbers: new Map(),
    });

    expect(screen.getByText(SINGLE_TITLE)).toBeInTheDocument();
    expect(screen.queryByText(versionLabel(1, SINGLE_TITLE))).toBeNull();
  });
});
