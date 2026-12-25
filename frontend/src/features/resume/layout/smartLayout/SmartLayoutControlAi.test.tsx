// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」的可选 AI 挑选：只在已配置模型时露出开关、只在候选 ≥2 时调用、
 * 只传数值摘要、任何异常都回落到规则推荐并照常写回。
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeFillPickRequest, ResumeFillPlan } from "../../../../types";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  CAND_CONFIG_1,
  cand,
  makePreview,
  planOf,
  reflow,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";

const apiMocks = vi.hoisted(() => ({
  requestFillPlan: vi.fn(),
  requestFillPlanPick: vi.fn(),
}));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);

const t1 = cand("regular-1", { config: { ...CAND_CONFIG_1, section_gap: 1.3 } });
const t2 = cand("regular-2", { config: { ...CAND_CONFIG_1, section_gap: 1.2 } });
const t3 = cand("regular-3", { config: { ...CAND_CONFIG_1, section_gap: 1.1 } });

function feasiblePreview(rendered: { used: number | null }) {
  return makePreview({ [t1.css]: 2500, [t2.css]: 2450, [t3.css]: 2400 }, rendered);
}

beforeEach(() => {
  apiMocks.requestFillPlan.mockReset();
  apiMocks.requestFillPlanPick.mockReset();
  llmMocks.getLLMConfig.mockReset();
  llmMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
  seedMeasure(2800);
});

afterEach(() => {
  cleanup();
  resetWorkbenchLayout();
});

describe("SmartLayoutControl — 可选 AI 挑选", () => {
  it("hides the AI switch when no model is configured", async () => {
    const rendered = { used: 2800 as number | null };
    const { ref } = feasiblePreview(rendered);
    renderControl({ previewRef: ref });
    await waitFor(() => expect(llmMocks.getLLMConfig).toHaveBeenCalled());
    expect(screen.queryByText(t("workbench.smartLayout.aiPick"))).toBeNull();
  });

  it("calls pick once with numeric summaries only and applies the AI-chosen candidate", async () => {
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, t3]));
    apiMocks.requestFillPlanPick.mockResolvedValue({ choice: "regular-3", reason: "更舒展" });
    const rendered = { used: 2800 as number | null };
    const { ref } = feasiblePreview(rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2400),
    });

    const checkbox = await screen.findByText(t("workbench.smartLayout.aiPick"));
    fireEvent.click(checkbox);
    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 })),
    ).toBeInTheDocument();
    expect(apiMocks.requestFillPlanPick).toHaveBeenCalledTimes(1);
    const [, pickBody] = apiMocks.requestFillPlanPick.mock.calls[0] as [
      number,
      ResumeFillPickRequest,
    ];
    expect(pickBody.candidates.length).toBeGreaterThanOrEqual(2);
    expect(pickBody.candidates.length).toBeLessThanOrEqual(3);
    for (const item of pickBody.candidates) {
      expect(Object.keys(item).sort()).toEqual(
        [
          "changes",
          "direction",
          "key",
          "label",
          "last_fill",
          "pages_needed",
          "readability",
          "tier",
        ].sort(),
      );
      expect(item.pages_needed).toBe(1);
    }
    expect(JSON.stringify(pickBody)).not.toContain("photo_scale");
    expect(JSON.stringify(pickBody)).not.toContain("张三");
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy.mock.calls[0][0].format_config).toMatchObject({ section_gap: 1.1 });
  });

  it("falls back to the rule pick when AI returns an unknown key", async () => {
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, t3]));
    apiMocks.requestFillPlanPick.mockResolvedValue({ choice: "not-in-pool", reason: "乱选" });
    const rendered = { used: 2800 as number | null };
    const { ref } = feasiblePreview(rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2500),
    });

    fireEvent.click(await screen.findByText(t("workbench.smartLayout.aiPick")));
    fireEvent.click(runButton());

    expect(await screen.findByText(t("workbench.smartLayout.aiFallback"))).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    // 规则选择：带内末页最饱满的是 regular-1（2500/2600≈96% → 健康带边界内）。
    expect(onChangeSpy.mock.calls[0][0].format_config).toMatchObject({ section_gap: 1.3 });
  });

  it("falls back quietly when the pick request fails", async () => {
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, t3]));
    apiMocks.requestFillPlanPick.mockRejectedValue(new Error("超时"));
    const rendered = { used: 2800 as number | null };
    const { ref } = feasiblePreview(rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2500),
    });

    fireEvent.click(await screen.findByText(t("workbench.smartLayout.aiPick")));
    fireEvent.click(runButton());

    expect(await screen.findByText(t("workbench.smartLayout.aiFallback"))).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
  });

  it("does not call pick when the user leaves the AI switch off", async () => {
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, t3]));
    const rendered = { used: 2800 as number | null };
    const { ref } = feasiblePreview(rendered);
    renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2500),
    });
    await screen.findByText(t("workbench.smartLayout.aiPick"));
    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 96 })),
    ).toBeInTheDocument();
    expect(apiMocks.requestFillPlanPick).not.toHaveBeenCalled();
  });

  it("does not call pick when only one feasible candidate exists", async () => {
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    const plan: ResumeFillPlan = planOf([t1]);
    apiMocks.requestFillPlan.mockResolvedValue(plan);
    apiMocks.requestFillPlanPick.mockResolvedValue({ choice: "regular-1", reason: "唯一" });
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2500 }, rendered);
    renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2500),
    });

    fireEvent.click(await screen.findByText(t("workbench.smartLayout.aiPick")));
    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 96 })),
    ).toBeInTheDocument();
    expect(apiMocks.requestFillPlanPick).not.toHaveBeenCalled();
  });
});
