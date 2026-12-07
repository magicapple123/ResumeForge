// SPDX-License-Identifier: Apache-2.0
/** 面经详情阅读型抽屉（Q11）：Hero 元信息、标签去重、正文阅读块、问题卡片与编辑回调。 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import InterviewExperienceDetailDrawer from "./InterviewExperienceDetailDrawer";
import type { InterviewExperience } from "../../types";
import { t } from "../../i18n";
import { formatDateTime } from "../../utils/format";

const BASE: InterviewExperience = {
  id: 7,
  title: "某司 HR 面",
  company: "示例公司",
  position: "后端开发",
  job_id: null,
  content: "先做自我介绍，然后逐个问项目细节。",
  questions: ["说一个你主导的项目", "这个指标怎么算的"],
  tags: ["HR面", "后端"],
  source: "self",
  difficulty: "中等",
  round_type: "HR面",
  interview_date: "2026-09-20",
  created_at: "2026-09-20T10:00:00",
  updated_at: "2026-09-21T09:30:00",
};

/** 元信息行：轮次 · 日期 · 难度（与组件里的拼法一致，断言才真的在验排版）。 */
const META = `${BASE.round_type} · ${BASE.interview_date} · ${BASE.difficulty}`;

function renderDrawer(overrides: Partial<InterviewExperience> = {}, jobLabel?: string) {
  const detail = { ...BASE, ...overrides };
  const onEdit = vi.fn();
  const onClose = vi.fn();
  render(
    <InterviewExperienceDetailDrawer
      open
      detail={detail}
      jobLabel={jobLabel}
      onClose={onClose}
      onEdit={onEdit}
    />,
  );
  return { detail, onEdit, onClose, jobLabel };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("InterviewExperienceDetailDrawer", () => {
  it("渲染抽屉标题、主标题、公司岗位与元信息", () => {
    renderDrawer();

    expect(screen.getByText(t("interviewExperience.detail.title"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: BASE.title })).toBeInTheDocument();
    expect(screen.getByText(`${BASE.company} · ${BASE.position}`)).toBeInTheDocument();
    // 来源 Tag + 「轮次 · 日期 · 难度」一行元信息。
    expect(screen.getByText(t("enumsInterview.experienceSource.self"))).toBeInTheDocument();
    expect(screen.getByText(META)).toBeInTheDocument();
  });

  it("用户标签只过滤与元信息逐字相同的项", () => {
    renderDrawer();

    // 「HR面」已在元信息里出现一次，用户标签行不再重复；「后端」保留。
    expect(screen.getAllByText(new RegExp(`^${BASE.round_type}`))).toHaveLength(1);
    expect(screen.getByText(BASE.tags[1])).toBeInTheDocument();
  });

  it("正文放在阅读块里，问题清单带数量与序号", () => {
    renderDrawer();

    expect(screen.getByText(t("interviewExperience.detail.content"))).toBeInTheDocument();
    expect(screen.getByText(BASE.content)).toBeInTheDocument();
    expect(
      screen.getByText(t("interviewExperience.section.questions", { count: 2 })),
    ).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("1");
    expect(items[0]).toHaveTextContent(BASE.questions[0]);
    expect(screen.getByText(BASE.questions[1])).toBeInTheDocument();
  });

  it("创建/更新时间放在正文之后的小字里", () => {
    renderDrawer();

    expect(
      screen.getByText(
        t("interviewExperience.detail.createdUpdated", {
          created: formatDateTime(BASE.created_at),
          updated: formatDateTime(BASE.updated_at),
        }),
      ),
    ).toBeInTheDocument();
  });

  it("无正文时不渲染正文分区，但仍展示问题清单", () => {
    renderDrawer({ content: "" });

    expect(screen.queryByText(t("interviewExperience.detail.content"))).toBeNull();
    expect(
      screen.getByText(t("interviewExperience.section.questions", { count: 2 })),
    ).toBeInTheDocument();
  });

  it("无问题时只渲染正文分区", () => {
    renderDrawer({ questions: [] });

    expect(screen.queryByText(t("interviewExperience.section.questions", { count: 0 }))).toBeNull();
    expect(screen.getByText(t("interviewExperience.detail.content"))).toBeInTheDocument();
  });

  it("正文与问题都为空时显示空态，不摆空分区标题", () => {
    renderDrawer({ content: "   ", questions: [] });

    expect(screen.queryByText(t("interviewExperience.detail.content"))).toBeNull();
    expect(screen.queryByText(t("interviewExperience.section.questions", { count: 0 }))).toBeNull();
    expect(screen.getByText(t("common.recordDetail.empty"))).toBeInTheDocument();
  });

  it("标题为空时回落到「未命名面经」", () => {
    renderDrawer({ title: "" });

    expect(
      screen.getByRole("heading", { name: t("interviewExperience.untitled") }),
    ).toBeInTheDocument();
  });

  it("关联岗位有值才渲染；没有就整行不出现", () => {
    const jobLabel = "高级后端工程师";
    renderDrawer({}, jobLabel);
    expect(screen.getByText(t("interviewExperience.field.job"))).toBeInTheDocument();
    expect(screen.getByText(jobLabel)).toBeInTheDocument();

    cleanup();
    document.body.innerHTML = "";
    renderDrawer();
    expect(screen.queryByText(t("interviewExperience.field.job"))).toBeNull();
  });

  it("点页脚「编辑」把当前面经交给面板", () => {
    const { detail, onEdit } = renderDrawer({}, "高级后端工程师");

    fireEvent.click(screen.getByRole("button", { name: /编辑/ }));

    expect(onEdit).toHaveBeenCalledWith(detail);
  });
});
