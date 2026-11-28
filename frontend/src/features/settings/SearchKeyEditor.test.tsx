// SPDX-License-Identifier: Apache-2.0
/**
 * 搜索 Key 摘要行 + 配置弹层（条目 02）。
 *
 * 断言的是一条完整路径：摘要 → 打开弹层 → 输入 / 测试 → 上报。
 * 重点是「未勾选时压根不渲染输入」「掩码不被当成 Key 发出去」「失败原因要点名」。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SearchKeyEditor from "./SearchKeyEditor";
import { t } from "../../i18n";
import type { SearchConfig } from "../../types";

const apiMocks = vi.hoisted(() => ({ testSearchKey: vi.fn() }));
vi.mock("../../api/settings", () => apiMocks);

const baseConfig: SearchConfig = {
  sources: ["deepseek"],
  searxng_url: "",
  depth: "standard",
  max_results: 8,
  deepseek_api_key: "",
  tavily_api_key: "",
  jina_api_key: "",
  custom_template: "moonshot",
  custom_name: "",
  custom_base_url: "",
  custom_search_path: "",
  custom_fetch_path: "",
  custom_results_field: "",
  custom_include_content: true,
  custom_api_key: "",
};

function renderEditor(source: "deepseek" | "tavily" | "jina", config: Partial<SearchConfig>) {
  const onChange = vi.fn();
  render(
    <AntdApp>
      <SearchKeyEditor source={source} config={{ ...baseConfig, ...config }} onChange={onChange} />
    </AntdApp>,
  );
  return onChange;
}

beforeEach(() => {
  apiMocks.testSearchKey.mockResolvedValue({ ok: true, latency_ms: 42 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SearchKeyEditor", () => {
  it("shows a summary first and only renders the input inside the popover", async () => {
    const onChange = renderEditor("deepseek", { deepseek_api_key: "" });

    expect(screen.getByText(t("searchCard.key.notConfigured"))).toBeInTheDocument();
    expect(screen.queryByLabelText(t("searchCard.deepseek.keyAria"))).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("searchCard.key.configure") }));
    const field = await screen.findByLabelText(t("searchCard.deepseek.keyAria"));
    expect(field).toHaveValue("");

    fireEvent.change(field, { target: { value: "sk-new" } });
    expect(onChange).toHaveBeenCalledWith({ deepseek_api_key: "sk-new" });
  });

  it("marks a stored key as configured and keeps the mask out of the request", async () => {
    renderEditor("deepseek", { deepseek_api_key: "********" });

    expect(screen.getByText(t("searchCard.key.configured"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("searchCard.key.change") }));
    expect(await screen.findByLabelText(t("searchCard.deepseek.keyAria"))).toHaveValue("********");

    fireEvent.click(screen.getByRole("button", { name: t("searchCard.key.test") }));
    await waitFor(() => expect(apiMocks.testSearchKey).toHaveBeenCalledWith(""));
    expect(
      await screen.findByText(t("searchCard.deepseek.testOk", { ms: 42 })),
    ).toBeInTheDocument();
  });

  it("names the failing key and maps a stable reason to a field-level hint", async () => {
    apiMocks.testSearchKey.mockResolvedValue({
      ok: false,
      reason: "unauthorized",
      message: "raw-backend-message",
    });
    renderEditor("deepseek", { deepseek_api_key: "sk-bad" });

    fireEvent.click(screen.getByRole("button", { name: t("searchCard.key.test") }));
    expect(
      await screen.findByText(
        t("searchCard.deepseek.testFailed", {
          name: t("searchCard.source.deepseek"),
          reason: t("searchCard.deepseek.fail.unauthorized"),
        }),
      ),
    ).toBeInTheDocument();
  });

  it("offers the test action only for DeepSeek, which has a zero-cost key probe", async () => {
    renderEditor("tavily", { tavily_api_key: "tvly-live" });

    expect(screen.getByText(t("searchCard.key.configured"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("searchCard.key.test") })).toBeNull();
  });

  it("shows the empty-key rule and mask behaviour in the popover, not on the card", async () => {
    renderEditor("jina", { jina_api_key: "" });

    expect(screen.queryByText(t("searchCard.jina.keyRule"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("searchCard.key.configure") }));
    const popover = await screen.findByRole("tooltip");
    expect(popover).toHaveTextContent(t("searchCard.jina.keyRule"));
    expect(popover).toHaveTextContent(t("searchCard.key.mask"));
  });
});
