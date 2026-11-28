// SPDX-License-Identifier: Apache-2.0
/**
 * 按视角切换的起步提问（#23）。
 *
 * 守三件事：
 * 1. 每个视角都有 3 条、且 key 互不重复（漏配文案会在渲染时露出裸 key）；
 * 2. 通用视角仍是原来那 4 条；
 * 3. 空态真的跟着视角换——点一下把该视角的提问填进输入框（反证：把
 *    `starterPromptsFor` 改回固定 `STARTER_PROMPTS` → 第三条红）。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { STARTER_PROMPTS, type StarterPrompt } from "./assistantTypes";
import { starterPromptsFor } from "./starterPrompts";
import { PERSONA_IDS } from "./personas/personaApi";
import { resetPersonaDraft, setDraftPersona } from "./personas/personaDraft";
import AssistantEmptyState from "./components/AssistantEmptyState";

function renderEmptyState(onChoosePrompt: (prompt: StarterPrompt) => void = vi.fn()) {
  render(
    <AssistantEmptyState
      variant="page"
      surface="page"
      onChoosePrompt={onChoosePrompt}
      enabledSkillCount={1}
      skillsLoaded
      onManageSkills={() => undefined}
    />,
  );
  return { onChoosePrompt };
}

beforeEach(() => resetPersonaDraft());
afterEach(() => cleanup());

describe("starterPromptsFor", () => {
  it("通用视角沿用原来的 4 条", () => {
    const prompts = starterPromptsFor("");
    expect(prompts).toHaveLength(STARTER_PROMPTS.length);
    expect(prompts.map((prompt) => prompt.labelKey)).toEqual(
      STARTER_PROMPTS.map((prompt) => prompt.labelKey),
    );
  });

  it("七个视角各有 3 条，key 不重复且文案都取得到", () => {
    const seen = new Set<string>();
    for (const personaId of PERSONA_IDS) {
      const prompts = starterPromptsFor(personaId);
      expect(prompts).toHaveLength(3);
      for (const prompt of prompts) {
        // 文案真的存在（缺 key 时 t() 会原样返回 key）。
        expect(t(prompt.labelKey)).not.toBe(prompt.labelKey);
        expect(t(prompt.promptKey)).not.toBe(prompt.promptKey);
        expect(seen.has(prompt.promptKey)).toBe(false);
        seen.add(prompt.promptKey);
      }
    }
    // 七个视角 21 条，一条都不许与别的视角重复。
    expect(seen.size).toBe(PERSONA_IDS.length * 3);
  });
});

describe("空态起步提问跟随视角", () => {
  it("通用视角渲染通用提问", () => {
    renderEmptyState();
    expect(screen.getByText(t("assistantUi.starter.matchAnalysis"))).toBeTruthy();
    expect(screen.queryByText(t("assistantUi.starter.offerNegotiate.one.label"))).toBeNull();
  });

  it("切到谈薪视角后空态换成该视角的提问，点击填入输入框", () => {
    setDraftPersona("page", "offer_negotiate");
    const { onChoosePrompt } = renderEmptyState();

    expect(screen.queryByText(t("assistantUi.starter.matchAnalysis"))).toBeNull();
    const label = t("assistantUi.starter.offerNegotiate.one.label");
    fireEvent.click(screen.getByText(label));

    expect(onChoosePrompt).toHaveBeenCalledTimes(1);
    const chosen = vi.mocked(onChoosePrompt).mock.calls[0][0];
    expect(chosen.labelKey).toBe("assistantUi.starter.offerNegotiate.one.label");
    expect(chosen.promptKey).toBe("assistantUi.starter.offerNegotiate.one.prompt");
  });

  it("另一个视角用另一组提问（按 surface 分键，互不串味）", () => {
    setDraftPersona("floating", "overseas");
    renderEmptyState();
    // page 这一份没被 floating 的草稿影响。
    expect(screen.getByText(t("assistantUi.starter.matchAnalysis"))).toBeTruthy();
  });
});
