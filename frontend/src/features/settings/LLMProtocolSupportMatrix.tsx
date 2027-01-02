// SPDX-License-Identifier: Apache-2.0
/** 各服务商对三种接口协议的支持情况（设置页「模型配置」区的可展开说明）。
 *
 * 数据是**前端静态核对表**，不做实时探测：每次进设置页都发请求既慢又会被服务商限流。
 * 核对日期：2026-11-23（与 config.ts 的预设注释、i18n 表尾同一口径）；表尾与"核对日期"
 * 列都写明，避免用户把这张表当成永久承诺。
 *
 * 行序按热门度排列（热门服务商在前），不是按字母序：这张表是"我该选谁"的查阅入口，
 * 用户最可能找的那几家应当先看到。
 *
 * 列：服务商 / Chat Completions / Responses / Anthropic Messages / 核对日期。
 * 状态三档：支持 / 不支持 / 部分支持（另有入口或版本前置条件，Tooltip 里说明）。
 *
 * **这张表是"用户该选哪个协议"的唯一出处**：协议下拉的说明不再枚举"谁不支持"，
 * 因为那种枚举总是漏（2026-11-07 那版就把 DeepSeek / MiniMax / 千帆 / 星火 全写错了）。
 *
 * **2026-11-23 复核**：火山方舟已提供 Anthropic Messages 入口
 * （`https://ark.cn-beijing.volces.com/api/compatible/v1/messages`），矩阵与预设同步改为
 * 「支持」；Together 的 Messages / Responses 覆盖范围按官方 2026-11-03 更新；Perplexity
 * 的 Anthropic 入口在 Orchestrator 的 `/orchestrator/v1` 下，不在预设的 `/v1` 下，仍标
 * 「部分支持」。其余厂商逐家对照官方文档，状态未变。
 *
 * **2026-12-03 复核**（23 家 × 3 协议逐格对照官方文档，69 格中 66 格不变）：
 * Groq 的 Responses 从「支持」降为「部分支持」（仍标 Beta、缺 7 项核心字段、内置工具
 * 只限 gpt-oss 两款）；Together 的 Responses 降为「部分支持」（与 Messages 同一套 4 款
 * 模型白名单、纯无状态、管理端点 404）；xAI 的 Messages 仍是「不支持」，但把「已弃用」
 * 提到提示开头（官方已移入 Legacy & Deprecated）；Perplexity 的对话补全说明改为指向
 * Orchestrator（不带联网），联网问答指向 Agent API。**降档判据只看官方可证实的模型/
 * 稳定性/能力限制，不能因为「无状态」单独降档**（7 家无状态 Responses 仍是「支持」）。
 *
 * 强制思考型号清单的唯一事实在 ``backend/app/services/llm/thinking_vendors.py``
 * 的 ``FORCED_THINKING_MODELS``，后端守卫会读本目录的语言包比对（两边必须逐字一致）。
 */
import { Collapse, Table, Tag, Tooltip, Typography } from "antd";
import type { TableColumnsType } from "antd";
import type { MessageKey } from "../../i18n";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

type Support = "yes" | "no" | "partial";

interface MatrixRow {
  /** 服务商显示名（语言包 key：沿用预设名，Azure 单列一条）。 */
  labelKey: MessageKey;
  chat: Support;
  responses: Support;
  anthropic: Support;
  /** 单元格补充说明（版本前置条件 / 另有入口），有值才渲染 Tooltip。 */
  chatNoteKey?: MessageKey;
  responsesNoteKey?: MessageKey;
  anthropicNoteKey?: MessageKey;
}

/** 核对日期：改表时同步改这里与 i18n 表尾。 */
const VERIFIED_AT = "2026-12-03";

/** 24 行，按热门度排序：23 个内置预设 + Azure OpenAI（单列、暂不内置）。 */
const ROWS: MatrixRow[] = [
  {
    labelKey: "appConfig.preset.deepseek",
    chat: "yes",
    responses: "yes",
    anthropic: "yes",
    anthropicNoteKey: "llmProtocol.matrix.deepseekAnthropicNote",
  },
  {
    labelKey: "appConfig.preset.qwen",
    chat: "yes",
    responses: "partial",
    anthropic: "yes",
    responsesNoteKey: "llmProtocol.matrix.qwenResponsesNote",
  },
  {
    labelKey: "appConfig.preset.doubao",
    chat: "yes",
    responses: "yes",
    // 2026-11-23 复核：火山方舟已提供 Anthropic Messages 入口
    // （POST /api/compatible/v1/messages），与 Chat/Responses 的 /api/v3 不同址。
    anthropic: "yes",
    anthropicNoteKey: "llmProtocol.matrix.doubaoAnthropicNote",
  },
  { labelKey: "appConfig.preset.zhipu", chat: "yes", responses: "yes", anthropic: "yes" },
  {
    labelKey: "appConfig.preset.siliconflow",
    chat: "yes",
    responses: "no",
    anthropic: "yes",
    responsesNoteKey: "llmProtocol.matrix.siliconflowResponsesNote",
    anthropicNoteKey: "llmProtocol.matrix.siliconflowAnthropicNote",
  },
  { labelKey: "appConfig.preset.kimi", chat: "yes", responses: "yes", anthropic: "yes" },
  { labelKey: "llmProtocol.preset.hunyuan", chat: "yes", responses: "yes", anthropic: "yes" },
  { labelKey: "appConfig.preset.openai", chat: "yes", responses: "yes", anthropic: "no" },
  {
    labelKey: "appConfig.preset.anthropic",
    chat: "partial",
    responses: "no",
    anthropic: "yes",
    chatNoteKey: "llmProtocol.matrix.claudeChatNote",
  },
  {
    labelKey: "appConfig.preset.gemini",
    chat: "yes",
    responses: "no",
    anthropic: "no",
    chatNoteKey: "llmProtocol.matrix.geminiChatNote",
  },
  { labelKey: "llmProtocol.preset.qianfan", chat: "yes", responses: "yes", anthropic: "yes" },
  {
    labelKey: "llmProtocol.preset.spark",
    chat: "yes",
    responses: "yes",
    anthropic: "yes",
    anthropicNoteKey: "llmProtocol.matrix.sparkAnthropicNote",
  },
  {
    labelKey: "appConfig.preset.minimax",
    chat: "yes",
    responses: "yes",
    anthropic: "yes",
    // 官方域名与预设保留旧域名的原因（§11.4 缺陷 7 的同一类：矩阵与预设不一致）。
    anthropicNoteKey: "llmProtocol.matrix.minimaxNote",
  },
  { labelKey: "appConfig.preset.openrouter", chat: "yes", responses: "yes", anthropic: "yes" },
  {
    labelKey: "llmProtocol.preset.stepfun",
    chat: "yes",
    responses: "partial",
    anthropic: "yes",
    responsesNoteKey: "llmProtocol.matrix.stepfunResponsesNote",
    anthropicNoteKey: "llmProtocol.matrix.stepfunNote",
  },
  {
    labelKey: "appConfig.preset.ollama",
    chat: "yes",
    responses: "yes",
    anthropic: "yes",
    responsesNoteKey: "llmProtocol.matrix.ollamaNote",
    anthropicNoteKey: "llmProtocol.matrix.ollamaAnthropicNote",
  },
  {
    labelKey: "appConfig.preset.xai",
    chat: "yes",
    responses: "yes",
    // 官方已废弃 Anthropic 兼容入口（§11.4 缺陷 7）：标「部分支持」等于让用户踩一个
    // 已下线的入口。迁移目标是 Responses。
    anthropic: "no",
    anthropicNoteKey: "llmProtocol.matrix.xaiAnthropicNote",
  },
  {
    labelKey: "appConfig.preset.mistral",
    chat: "yes",
    responses: "yes",
    anthropic: "no",
    responsesNoteKey: "llmProtocol.matrix.mistralResponsesNote",
  },
  {
    labelKey: "appConfig.preset.lmstudio",
    chat: "yes",
    responses: "yes",
    anthropic: "yes",
    responsesNoteKey: "llmProtocol.matrix.lmstudioNote",
    anthropicNoteKey: "llmProtocol.matrix.lmstudioAnthropicNote",
  },
  {
    labelKey: "llmProtocol.matrix.azure",
    chat: "yes",
    responses: "yes",
    anthropic: "no",
    anthropicNoteKey: "llmProtocol.matrix.azureAnthropicNote",
  },
  {
    labelKey: "appConfig.preset.groq",
    chat: "yes",
    // 2026-12-03 复核：官方仍标 Beta，且缺 7 项核心字段、内置工具只限 gpt-oss 两款 →
    // 与阶跃同档，「支持」会让人以为能直接跑有状态 Responses。
    responses: "partial",
    anthropic: "no",
    responsesNoteKey: "llmProtocol.matrix.groqResponsesNote",
  },
  {
    labelKey: "llmProtocol.preset.together",
    chat: "yes",
    // 2026-12-03 复核：与 Messages 同一套 4 款模型白名单 + 纯无状态、管理端点 404。
    responses: "partial",
    anthropic: "partial",
    responsesNoteKey: "llmProtocol.matrix.togetherResponsesNote",
    anthropicNoteKey: "llmProtocol.matrix.togetherAnthropicNote",
  },
  {
    labelKey: "llmProtocol.preset.perplexity",
    chat: "partial",
    responses: "yes",
    anthropic: "partial",
    chatNoteKey: "llmProtocol.matrix.perplexityNote",
    anthropicNoteKey: "llmProtocol.matrix.perplexityAnthropicNote",
  },
  { labelKey: "appConfig.preset.aiapi", chat: "yes", responses: "yes", anthropic: "yes" },
];

const STATUS_LABEL_KEYS: Record<Support, MessageKey> = {
  yes: "llmProtocol.matrix.yes",
  no: "llmProtocol.matrix.no",
  partial: "llmProtocol.matrix.partial",
};

const STATUS_COLORS: Record<Support, string> = {
  yes: "green",
  no: "default",
  partial: "gold",
};

export default function LLMProtocolSupportMatrix() {
  // 本组件用模块级 t()：订阅语言变化，切到英文后这一屏要跟着重渲染。
  useLocale();

  const renderSupport = (status: Support, noteKey?: MessageKey) => {
    const tag = <Tag color={STATUS_COLORS[status]}>{t(STATUS_LABEL_KEYS[status])}</Tag>;
    return noteKey ? <Tooltip title={t(noteKey)}>{tag}</Tooltip> : tag;
  };

  const columns: TableColumnsType<MatrixRow> = [
    {
      title: t("llmProtocol.matrix.provider"),
      dataIndex: "labelKey",
      render: (labelKey: MessageKey) => t(labelKey),
    },
    {
      title: t("llmProtocol.matrix.chat"),
      align: "center",
      // I-12：状态列定宽，auto 布局才不会转头去压「Anthropic Messages 协议」表头。
      width: 132,
      render: (_, row) => renderSupport(row.chat, row.chatNoteKey),
    },
    {
      title: t("llmProtocol.matrix.responses"),
      align: "center",
      // I-12：状态列定宽，auto 布局才不会转头去压「Anthropic Messages 协议」表头。
      width: 132,
      render: (_, row) => renderSupport(row.responses, row.responsesNoteKey),
    },
    {
      title: t("llmProtocol.matrix.anthropic"),
      align: "center",
      // I-12：状态列定宽，auto 布局才不会转头去压「Anthropic Messages 协议」表头。
      width: 132,
      render: (_, row) => renderSupport(row.anthropic, row.anthropicNoteKey),
    },
  ];

  return (
    <Collapse
      size="small"
      className="llm-protocol-matrix"
      items={[
        {
          key: "matrix",
          label: t("llmProtocol.matrix.toggle"),
          children: (
            <>
              {/* I-12：核对日期是**表级常量**，不再复制成 23 份行级数据；表尾 footnote 一个字不动。 */}
              <Typography.Paragraph
                type="secondary"
                style={{ textAlign: "right", fontSize: 12, marginBottom: 8 }}
              >
                {t("llmProtocol.matrix.verifiedAt", { date: VERIFIED_AT })}
              </Typography.Paragraph>
              <Table<MatrixRow>
                rowKey="labelKey"
                size="small"
                pagination={false}
                columns={columns}
                dataSource={ROWS}
                scroll={{ x: 560 }}
              />
              <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
                {t("llmProtocol.matrix.footnote")}
              </Typography.Paragraph>
            </>
          ),
        },
      ]}
    />
  );
}
