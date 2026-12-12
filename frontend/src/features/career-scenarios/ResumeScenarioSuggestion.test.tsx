// SPDX-License-Identifier: Apache-2.0
/**
 * Q-11：场景建议浮层改受控后，点完里面的动作浮层就该收起来。
 *
 * 原来 `Popover` 完全非受控（trigger=hover/focus/click）：点「AI 生成通用简历」或
 * 「去岗位库挑一个」之后，浮层仍停在原位（hover 触发下要等鼠标移开才收），
 * 动作已经执行、盖在列表上的说明却还在。
 *
 * 判据看 `.ant-popover` 的 `ant-popover-hidden`：antd 关闭浮层不卸载节点，只加这个类，
 * 直接断言文案消失会读到过渡期的残留节点。生成弹窗本身换成桩，这里只看浮层开合
 * 与「动作被触发」两件事。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import ResumeScenarioSuggestion from "./ResumeScenarioSuggestion";

const navigateSpy = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateSpy };
});

// 生成弹窗自己会拉模型/模板接口，与 Q-11 无关：换成一行标记。
vi.mock("../resume/generate/GenerateResumeModal", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>generate-modal-open</div> : null),
}));

afterEach(() => {
  vi.clearAllMocks();
});

function renderSuggestion() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <ResumeScenarioSuggestion />
      </MemoryRouter>
    </AntdApp>,
  );
}

function hintTrigger(): HTMLElement {
  return screen.getByRole("button", { name: t("careerScenarios.center.suggestionTitle") });
}

/**
 * 当前"开着"的浮层。antd 关闭时给 `.ant-popover` 加 `ant-popover-hidden`（DOM 仍留着，
 * 只是不可见），所以"收起来了"= 存在但带 hidden，而不是节点消失。
 */
function visiblePopover(): Element | null {
  return document.querySelector(".ant-popover:not(.ant-popover-hidden)");
}

describe("ResumeScenarioSuggestion 受控浮层（Q-11）", () => {
  it("点「AI 生成通用简历」后浮层收起，生成弹窗打开", async () => {
    renderSuggestion();
    const trigger = hintTrigger();

    fireEvent.click(trigger);
    const action = await screen.findByText(t("careerScenarios.center.suggestionGenerate"));
    await waitFor(() => expect(visiblePopover()).not.toBeNull());

    fireEvent.click(action);

    expect(await screen.findByText("generate-modal-open")).toBeInTheDocument();
    // 反证旧实现：非受控时浮层仍开着，盖在列表上，看起来像"点了没反应"。
    await waitFor(() => expect(visiblePopover()).toBeNull());
  });

  it("点「去岗位库挑一个」后浮层收起并跳转", async () => {
    renderSuggestion();
    const trigger = hintTrigger();

    fireEvent.click(trigger);
    const action = await screen.findByText(t("careerScenarios.center.suggestionJobs"));
    await waitFor(() => expect(visiblePopover()).not.toBeNull());

    fireEvent.click(action);

    expect(navigateSpy).toHaveBeenCalledWith("/jobs");
    await waitFor(() => expect(visiblePopover()).toBeNull());
    expect(screen.queryByText("generate-modal-open")).toBeNull();
  });
});
