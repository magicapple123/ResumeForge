// SPDX-License-Identifier: Apache-2.0
/**
 * T09.1：厂商预设增补与「各服务商协议支持」矩阵的守卫。
 *
 * 两件事：① 预设数据与任务书 §4 T09.1 的修正/新增口径一致（模型名、域名、
 * supports_responses 声明）；② 矩阵是 23+1 行静态表，带核对日期与表尾说明。
 */
import { App as AntdApp, ConfigProvider } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LLM_PRESETS, presetAnthropicBaseUrl, presetResponsesBaseUrl } from "../../config";
import { t } from "../../i18n";
import LLMProtocolSupportMatrix from "./LLMProtocolSupportMatrix";
import { matchingPreset } from "./SettingsConfig";

afterEach(() => {
  cleanup();
});

const presetOf = (provider: string) => {
  const preset = LLM_PRESETS.find((item) => item.provider === provider);
  if (!preset) throw new Error("missing preset: " + provider);
  return preset;
};

/**
 * 热门度顺序的唯一期望值（2026-11-09 逐家核对后重排）。
 *
 * 矩阵比它多一行 Azure OpenAI（v1 接口，本批不内置），固定落在 LM Studio 之后，
 * 所以矩阵用例从本数组推导期望顺序，不另抄一份 23 项的名单。
 */
const POPULARITY_ORDER = [
  "deepseek",
  "qwen",
  "doubao",
  "zhipu",
  "siliconflow",
  "kimi",
  "hunyuan",
  "openai",
  "anthropic",
  "gemini",
  "qianfan",
  "spark",
  "minimax",
  "openrouter",
  "stepfun",
  "ollama",
  "xai",
  "mistral",
  "lmstudio",
  "groq",
  "together",
  "perplexity",
  "aiapi",
];

/** 矩阵里 Azure 那一行的插入位置（第 20 行，紧跟 LM Studio）。 */
const AZURE_ROW_INDEX = 19;

describe("T09.1 厂商预设增补", () => {
  it("has 23 presets covering the 16 existing plus the 7 new vendors", () => {
    expect(LLM_PRESETS).toHaveLength(23);
    for (const provider of [
      "hunyuan",
      "qianfan",
      "spark",
      "stepfun",
      "together",
      "perplexity",
      "aiapi",
    ]) {
      expect(LLM_PRESETS.some((preset) => preset.provider === provider)).toBe(true);
    }
  });

  it("never makes Responses the default protocol (D13/D14)", () => {
    for (const preset of LLM_PRESETS) {
      // 协议字段只允许 openai / anthropic：写 responses 等于新配置默认 Responses。
      expect(["openai", "anthropic"]).toContain(preset.api_style ?? "openai");
    }
  });

  it("fixes the six stale presets from the plan", () => {
    // MiniMax：官方文档域名 api.minimax.io（旧 .chat 不在文档里；国内平台 api.minimaxi.com
    // 是 Key 绑定的另一域名，见 config.ts 注释）+ 新旗舰模型。
    expect(presetOf("minimax").base_url).toBe("https://api.minimax.io/v1");
    expect(presetOf("minimax").model).toBe("MiniMax-M3.1-Flash");
    // Gemini / xAI：模型代际更新（3.8 已降为上一代 Flash，当前是 Gemini 4 系列）。
    expect(presetOf("gemini").model).toBe("gemini-4-hydrogen");
    expect(presetOf("xai").model).toBe("grok-4.7");
    // 豆包：官方文档写法是连字符 + 日期（点号只是别名），已按文档改正。
    expect(presetOf("doubao").model).toBe("doubao-seed-2-1-pro-260915");
    // 星火：整体迁到新 MaaS 平台（旧的 spark-api-open 是上一代）。
    expect(presetOf("spark").base_url).toBe("https://maas-api.cn-huabei-1.xf-yun.com/v2");
    expect(presetOf("spark").model).toBe("spark-x2.6");
    // Groq：llama-3.3-70b-versatile 已于 2026-08-16 对 free/developer 层关停，改用官方推荐模型。
    expect(presetOf("groq").model).toBe("openai/gpt-oss-120b");
    // Perplexity：Agent API 官方模型表只有 perplexity/sonar（旧 sonar-pro 对应 preset/effort=low）。
    expect(presetOf("perplexity").model).toBe("perplexity/sonar");
  });

  it("orders presets by popularity (hot first)", () => {
    // 断言完整顺序而不是首尾几项：只比较头尾的话，中间 17 项被随意打乱也照样通过，
    // 而"按热门度排序"恰恰体现在中段（国内厂商在前、聚合/本地/小众在后）。
    expect(LLM_PRESETS.map((preset) => preset.provider)).toEqual(POPULARITY_ORDER);
  });

  it("declares Responses support without rewriting default protocol", () => {
    // 明确不支持的三家：不声明 supports_responses。
    for (const provider of ["anthropic", "gemini", "siliconflow"]) {
      expect(presetOf(provider).supports_responses).toBeUndefined();
      expect(presetResponsesBaseUrl(presetOf(provider))).toBeNull();
    }
    // MiniMax / 千帆 / 星火 / 阶跃 / Together：官方已支持 POST /v1/responses（2026-11-09 核对）。
    for (const provider of ["minimax", "qianfan", "spark", "stepfun", "together"]) {
      expect(presetOf(provider).supports_responses).toBe(true);
    }
    // 追加 /responses 的服务商。
    expect(presetResponsesBaseUrl(presetOf("deepseek"))).toBe("https://api.deepseek.com/responses");
    expect(presetResponsesBaseUrl(presetOf("hunyuan"))).toBe(
      "https://tokenhub.tencentmaas.com/v1/responses",
    );
    // 智谱的地址与 chat 不同：换成 /api/v1（不是 paas/v4 后追加）。
    expect(presetOf("zhipu").responses_base_url).toBe("https://open.bigmodel.cn/api/v1");
    expect(presetResponsesBaseUrl(presetOf("zhipu"))).toBe("https://open.bigmodel.cn/api/v1");
  });

  it("declares where each Anthropic entry lives", () => {
    // 入口与 chat 不同址：必须显式给地址（provider 拼 {base_url}/messages）。
    expect(presetOf("deepseek").supports_anthropic).toBe(true);
    expect(presetAnthropicBaseUrl(presetOf("deepseek"))).toBe(
      "https://api.deepseek.com/anthropic/v1",
    );
    expect(presetAnthropicBaseUrl(presetOf("zhipu"))).toBe(
      "https://open.bigmodel.cn/api/anthropic/v1",
    );
    expect(presetAnthropicBaseUrl(presetOf("qianfan"))).toBe(
      "https://qianfan.baidubce.com/anthropic/v1",
    );
    // MiniMax：Anthropic 入口与 chat 同域名，路径在 /anthropic 下（官方文档写法）。
    expect(presetAnthropicBaseUrl(presetOf("minimax"))).toBe("https://api.minimax.io/anthropic/v1");
    // 同址的厂商不填专用地址：在 chat 地址后追加 /messages。
    expect(presetAnthropicBaseUrl(presetOf("siliconflow"))).toBe(
      "https://api.siliconflow.cn/v1/messages",
    );
    expect(presetAnthropicBaseUrl(presetOf("hunyuan"))).toBe(
      "https://tokenhub.tencentmaas.com/v1/messages",
    );
    // 豆包：2026-11-23 官方已提供 Messages 入口，且与 Chat/Responses 的 /api/v3 不同址。
    expect(presetOf("doubao").supports_anthropic).toBe(true);
    expect(presetAnthropicBaseUrl(presetOf("doubao"))).toBe(
      "https://ark.cn-beijing.volces.com/api/compatible/v1",
    );
    // 没有 Anthropic 入口的一律返回 null（切协议时地址一个字都不动）。
    // xAI：官方已废弃该入口（矩阵同步标「不支持」）。
    for (const provider of ["openai", "gemini", "groq", "mistral", "perplexity", "xai"]) {
      expect(presetOf(provider).supports_anthropic).toBeUndefined();
      expect(presetAnthropicBaseUrl(presetOf(provider))).toBeNull();
    }
    // AI API：三种协议同址，默认走 Chat Completions。
    expect(presetOf("aiapi").base_url).toBe("https://api.aiapi.network/v1");
    expect(presetResponsesBaseUrl(presetOf("aiapi"))).toBe(
      "https://api.aiapi.network/v1/responses",
    );
    expect(presetAnthropicBaseUrl(presetOf("aiapi"))).toBe("https://api.aiapi.network/v1/messages");
    // chat 地址本身不受影响（Anthropic 地址是另一条，不覆盖默认值）。
    expect(presetOf("deepseek").base_url).toBe("https://api.deepseek.com");
  });

  it("matches a preset even when the record already uses a protocol-specific address", () => {
    // 切过协议的记录再打开时，机构名不能回落成「自定义」——否则没有改写目标，
    // 用户切不回 chat 地址（见 SettingsConfig.matchingPreset）。
    expect(
      matchingPreset({ provider: "deepseek", base_url: "https://api.deepseek.com/anthropic/v1" })
        ?.provider,
    ).toBe("deepseek");
    expect(
      matchingPreset({ provider: "zhipu", base_url: "https://open.bigmodel.cn/api/v1" })?.provider,
    ).toBe("zhipu");
    // provider 相同但三条地址都不等：仍然不命中（不放宽成"只看 provider"）。
    expect(
      matchingPreset({ provider: "deepseek", base_url: "https://api.deepseek.com/custom-route" }),
    ).toBeUndefined();
  });
});

describe("T09.1 各服务商协议支持矩阵", () => {
  function renderMatrix() {
    render(
      <AntdApp>
        <ConfigProvider>
          <LLMProtocolSupportMatrix />
        </ConfigProvider>
      </AntdApp>,
    );
  }

  it("expands into a 24-row static table with a verification date", () => {
    renderMatrix();

    fireEvent.click(screen.getByText(t("llmProtocol.matrix.toggle")));

    const rows = document.querySelectorAll("tbody tr.ant-table-row");
    expect(rows).toHaveLength(24);
    // 新增的 6 家 + Azure 单列都在表里（文案从语言包取，避免测试里新增中文字面量）。
    for (const key of [
      "llmProtocol.preset.hunyuan",
      "llmProtocol.preset.qianfan",
      "llmProtocol.preset.spark",
      "llmProtocol.preset.stepfun",
      "llmProtocol.preset.together",
      "llmProtocol.preset.perplexity",
      "llmProtocol.matrix.azure",
    ] as const) {
      expect(screen.getByText(t(key))).toBeInTheDocument();
    }
    // 表尾与列里都有核对日期（2026-12-03 复核：只改这一处字面量，不等于把日期写死进组件）。
    expect(screen.getAllByText(/2026-12-03/).length).toBeGreaterThan(0);
    expect(screen.getByText(t("llmProtocol.matrix.footnote"))).toBeInTheDocument();
  });

  /** 按服务商取该行的单元格文本（第 0 列是服务商名）。 */
  function rowTextCells(providerLabel: string): string[] {
    const row = Array.from(document.querySelectorAll("tbody tr.ant-table-row")).find(
      (candidate) => candidate.querySelector("td")?.textContent === providerLabel,
    );
    expect(row).toBeTruthy();
    return Array.from(row!.querySelectorAll("td")).map((cell) => cell.textContent ?? "");
  }

  it("corrects the audited protocol cells (doubao / xAI Anthropic)", () => {
    renderMatrix();

    fireEvent.click(screen.getByText(t("llmProtocol.matrix.toggle")));

    // 2026-11-23 复核：豆包官方已提供 Anthropic Messages 入口，标「支持」；
    // xAI 官方已废弃该入口，标「不支持」。这两格写反等于让用户选到一个必然失败的协议。
    expect(rowTextCells(t("appConfig.preset.doubao"))[3]).toBe(t("llmProtocol.matrix.yes"));
    expect(rowTextCells(t("appConfig.preset.xai"))[3]).toBe(t("llmProtocol.matrix.no"));
    // 修正不能把真正有入口的厂商一起改掉。
    for (const key of [
      "appConfig.preset.deepseek",
      "appConfig.preset.zhipu",
      "llmProtocol.preset.spark",
      "appConfig.preset.minimax",
    ] as const) {
      expect(rowTextCells(t(key))[3]).toBe(t("llmProtocol.matrix.yes"));
    }
  });

  it("keeps the 2026-12-03 downgrades (Groq / Together Responses, xAI deprecated)", () => {
    renderMatrix();

    fireEvent.click(screen.getByText(t("llmProtocol.matrix.toggle")));

    // 2026-12-03 复核：Groq 的 Responses 官方仍标 Beta（缺 7 项字段、内置工具只限
    // gpt-oss 两款），Together 的 Responses 与 Messages 是同一套 4 款模型白名单 ——
    // 两格若退回「支持」，用户会以为能直接跑有状态 Responses。
    expect(rowTextCells(t("appConfig.preset.groq"))[2]).toBe(t("llmProtocol.matrix.partial"));
    expect(rowTextCells(t("llmProtocol.preset.together"))[2]).toBe(t("llmProtocol.matrix.partial"));
    // 纯无状态本身不降档：这 4 家的 Responses 仍是「支持」。
    for (const key of [
      "appConfig.preset.deepseek",
      "appConfig.preset.ollama",
      "appConfig.preset.mistral",
      "appConfig.preset.openrouter",
    ] as const) {
      expect(rowTextCells(t(key))[2]).toBe(t("llmProtocol.matrix.yes"));
    }
    // xAI 的 Messages 仍是「不支持」，但提示里必须把「已弃用」放在最前面。
    expect(rowTextCells(t("appConfig.preset.xai"))[3]).toBe(t("llmProtocol.matrix.no"));
    expect(t("llmProtocol.matrix.xaiAnthropicNote")).toMatch(/^已弃用/);
  });

  it("points the footnote at the thinking switch and the forced-thinking models", () => {
    renderMatrix();

    fireEvent.click(screen.getByText(t("llmProtocol.matrix.toggle")));

    const footnote = t("llmProtocol.matrix.footnote");
    expect(screen.getByText(footnote)).toBeInTheDocument();
    // 名单的**唯一事实**在后端 FORCED_THINKING_MODELS；型号是否真的被拦由
    // backend/tests/test_llm_thinking_disable.py 的跨文件守卫逐条比对。
    for (const name of [
      "GPT-6.2 Astra",
      "GPT-6.2 Sol",
      "GLM-5.3",
      "Kimi K3 / K3.1 Pro",
      "MiniMax M3.1-Flash",
    ]) {
      expect(footnote).toContain(name);
    }
  });

  it("keeps the matrix row order aligned with the preset popularity order", () => {
    renderMatrix();

    fireEvent.click(screen.getByText(t("llmProtocol.matrix.toggle")));

    const rendered = Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map(
      (row) => row.querySelector("td")?.textContent ?? "",
    );

    // 期望顺序从预设数组推导，不另抄一份 23 项名单：矩阵 = 预设的热门度顺序 +
    // Azure OpenAI 插在第 20 行（紧跟 LM Studio）。
    const expected = LLM_PRESETS.map((preset) => t(preset.labelKey));
    expected.splice(AZURE_ROW_INDEX, 0, t("llmProtocol.matrix.azure"));

    expect(rendered).toEqual(expected);
  });
});
