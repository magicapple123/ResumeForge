// SPDX-License-Identifier: Apache-2.0
/**
 * 011 二次返工批 4：P2-N3 signal 透传与超时/取消真 abort HTTP，以及 P2-N2/PM 文案检查。
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  CAND_CONFIG_1,
  Harness,
  cand,
  makePreview,
  planOf,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";
import { requestFillPlan, requestFillPlanPick } from "../../../../api/resumeLayout";
import { withAbortTimeout } from "./smartLayoutRunner";

const apiClientMock = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../../api/client", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, request: apiClientMock.request };
});

const apiMocks = vi.hoisted(() => ({ requestFillPlan: vi.fn(), requestFillPlanPick: vi.fn() }));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);

describe("P2-N3 API signal 透传与超时/取消真 abort", () => {
  beforeEach(() => {
    apiClientMock.request.mockReset().mockResolvedValue({});
    apiMocks.requestFillPlan.mockReset();
    apiMocks.requestFillPlanPick.mockReset();
    llmMocks.getLLMConfig.mockReset();
    llmMocks.getLLMConfig.mockResolvedValue({
      base_url: "http://x",
      model: "m",
      api_key: "sk-***",
    });
    seedMeasure(2800);
  });
  afterEach(() => {
    cleanup();
    resetWorkbenchLayout();
  });

  it("requestFillPlan 与 requestFillPlanPick 把 signal 原样传给底层 request options", async () => {
    const controller = new AbortController();
    await requestFillPlan(7, { page_limit: 1 }, controller.signal);
    await requestFillPlanPick(7, { candidates: [] as never }, controller.signal);
    expect(apiClientMock.request).toHaveBeenCalledTimes(2);
    expect(apiClientMock.request.mock.calls[0][1].signal).toBe(controller.signal);
    expect(apiClientMock.request.mock.calls[1][1].signal).toBe(controller.signal);
  });

  it("withAbortTimeout 超时即 abort 内层 signal，外部 signal abort 也级联中止", async () => {
    let innerSignal: AbortSignal | null = null;
    const p = withAbortTimeout((sig) => {
      innerSignal = sig;
      return new Promise(() => {});
    }, 30);
    await expect(p).rejects.toBeDefined();
    expect(innerSignal).not.toBeNull();
    expect((innerSignal as unknown as AbortSignal).aborted).toBe(true);

    const outer = new AbortController();
    let inner2: AbortSignal | null = null;
    const p2 = withAbortTimeout(
      (sig) => {
        inner2 = sig;
        return new Promise(() => {});
      },
      60_000,
      outer.signal,
    );
    outer.abort();
    await expect(p2).rejects.toBeDefined();
    expect((inner2 as unknown as AbortSignal).aborted).toBe(true);
  });

  it("AI 挑选挂起时外部改动取消 run：传给 requestFillPlanPick 的 signal 变 aborted 且无结果写入", async () => {
    const t1 = cand("regular-1", { config: { ...CAND_CONFIG_1, section_gap: 1.3 } });
    const t2 = cand("regular-2", { config: { ...CAND_CONFIG_1, section_gap: 1.2 } });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2]));
    apiMocks.requestFillPlanPick.mockImplementation(
      (_id: number, _body: unknown, signal?: AbortSignal) =>
        new Promise((resolve) => {
          signal?.addEventListener("abort", () => {
            void signal.aborted;
          });
          void resolve;
        }),
    );
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2420, [t2.css]: 2400 }, rendered);
    const view = renderControl({ previewRef: ref });
    // 等 AI 开关出现并勾选
    const aiLabel = await screen.findByText(t("workbench.smartLayout.aiPick"));
    fireEvent.click(aiLabel);
    fireEvent.click(runButton());
    await waitFor(() => expect(apiMocks.requestFillPlanPick).toHaveBeenCalledTimes(1));
    const pickSignal = apiMocks.requestFillPlanPick.mock.calls[0][2] as AbortSignal;
    expect(pickSignal).toBeInstanceOf(AbortSignal);
    expect(pickSignal.aborted).toBe(false);

    view.view.rerender(
      <Harness
        previewRef={ref}
        overrideLayout={{
          template: "elegant",
          format_name: "compact",
          page_limit: 2,
          font_scale: "large",
          language: "zh-CN",
          format_config: {},
        }}
      />,
    );
    await waitFor(() => expect(pickSignal.aborted).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("status")).toBeNull();
    expect(runButton()).toBeEnabled();
  });
});

describe("P2-N2 / PM 文案定稿", () => {
  it("新 key 与润色后的确认文案符合预算长度且不含旧「慎印」", () => {
    const zhHint = t("workbench.smartLayout.hint");
    expect(zhHint).toContain("模板");
    expect(Array.from(zhHint).length).toBeLessThanOrEqual(80);
    const zhConfirm = t("workbench.smartLayout.extremeConfirmBody", {
      pages: 1,
      fontPx: 5,
      lineHeight: 0.9,
      gap: 0.3,
      padding: 0,
    });
    expect(zhConfirm).toContain("常规收紧后仍差");
    expect(zhConfirm).not.toContain("慎印");
  });
});
