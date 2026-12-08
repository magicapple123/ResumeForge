// SPDX-License-Identifier: Apache-2.0
/**
 * 工具卡展开后的明细（#13C 参数 / #13D 写操作 diff + 撤销 / Q14 去空卡 / Q15 技术细节抽屉）。
 *
 * 参数只渲染后端投影过的 args_preview（白名单键及 *_id 带值、值已截 120 字），绝不直接铺
 * arguments——那会把用户资料原样带进界面与导出。没有有值的参数且没有可展示返回时，
 * 不再渲染「无公开参数」空卡。
 *
 * 参数与完整返回收进默认收起的「技术细节」抽屉；完整返回默认由列表/详情接口剥离并只给
 * `has_result_text: true`，首次展开抽屉时按 `conversationId` 拉取 `?with_tool_results=1`
 * 并按数据集和 `messageId` 缓存，避免重复请求。完整返回仍不解析 Markdown/HTML；只有在
 * 参数里认得出源码文件扩展名、且行数不超过 `TOKENIZE_LINE_LIMIT` 时才做 Prism 语法高亮
 * （条目 23），其余情况严格纯文本展示（`<pre>`），防止把 MCP 外部文本当 Markdown/HTML 执行。
 *
 * 撤销语义必须说清：它恢复的是**整份简历**到写前留档的命名版本，不是只撤这个字段。
 * 所以二次确认文案显式写「整份简历恢复到版本 X」。只覆盖简历文档类写工具；其他
 * 写工具（profile/claims 等）只提示「该操作暂不支持撤销」。
 */
import { CheckOutlined, CopyOutlined, DownOutlined } from "@ant-design/icons";
import { App, Button, Descriptions, Typography } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { getAssistantConversation } from "../../../api/assistant";
import { currentDatasetScope } from "../../../api/datasetScope";
import {
  extensionToLanguage,
  renderToken,
  tokenizeCode,
} from "../../../components/common/codeHighlight";
import type {
  AssistantSurface,
  AssistantToolArgPreview,
  AssistantToolCall,
  AssistantToolWritePreview,
} from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { copyText } from "../../../utils/clipboard";
import ResumeUndoButton from "./ResumeUndoButton";

interface Props {
  call: AssistantToolCall;
  callIndex?: number;
  conversationId?: number;
  messageId?: number;
}

// 独立的数据集可使用相同的消息 ID。
const toolResultCache = new Map<string, (string | undefined)[]>();
// 同一会话的并发展开共用一次 ?with_tool_results=1 请求，避免连点或同消息多步重复发请求。
const pendingConversationFetches = new Map<string, Promise<void>>();

function messageResultKey(datasetScope: string | null, messageId: number): string {
  return `${datasetScope ?? ""}:${messageId}`;
}

async function fetchConversationToolResults(
  conversationId: number,
  surface: AssistantSurface,
  datasetScope: string | null,
): Promise<void> {
  const key = `${datasetScope ?? ""}:${surface}:${conversationId}`;
  const existing = pendingConversationFetches.get(key);
  if (existing) {
    await existing;
    return;
  }
  const requestPromise = getAssistantConversation(conversationId, surface, {
    with_tool_results: true,
  })
    .then((detail) => {
      for (const msg of detail.messages ?? []) {
        const msgCalls = msg.context?.tool_calls;
        if (Array.isArray(msgCalls)) {
          toolResultCache.set(
            messageResultKey(datasetScope, msg.id),
            msgCalls.map((item) => item.result_text),
          );
        }
      }
    })
    .finally(() => {
      pendingConversationFetches.delete(key);
    });
  pendingConversationFetches.set(key, requestPromise);
  await requestPromise;
}

function ArgsTable({ args }: { args: AssistantToolArgPreview[] }) {
  return (
    <Descriptions
      size="small"
      column={1}
      className="assistant-tool-call-args"
      items={args.map((item) => ({
        key: item.key,
        label: item.key,
        children: item.value ? (
          // 后端已截到 120 字；title 给出这份截断后的完整值提示（不是原始全文）。
          <span className="assistant-tool-call-arg-value" title={item.value}>
            {item.value}
          </span>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
      }))}
    />
  );
}

/** 「完整返回」里可能指向源码文件的参数名；按顺序取第一个有值的。 */
const RESULT_PATH_ARG_KEYS = ["path", "file_path", "filename", "file"] as const;

/**
 * 从参数里找源码文件路径（条目 23）：值优先取 `args_preview`，缺值回退 `arguments`。
 *
 * 为什么两处都看：后端的 `build_args_preview` 只给白名单键带值，`path` 只剩名字；
 * 而受控的 `arguments` 本来就随 SSE / 历史记录下发。这里**只读不展示**，仅用于按扩展名
 * 判语言——即使认错，最坏也只是高亮颜色不对，不会把内部定位信息带到界面上。
 */
function findSourceFilePath(
  args: AssistantToolArgPreview[],
  toolArguments: Record<string, unknown> | undefined,
): string {
  for (const key of RESULT_PATH_ARG_KEYS) {
    const previewValue = args.find((item) => item.key === key)?.value?.trim();
    if (previewValue) return previewValue;
    const rawValue = toolArguments?.[key];
    if (typeof rawValue === "string" && rawValue.trim()) return rawValue.trim();
  }
  return "";
}

function WriteDiff({ preview }: { preview: AssistantToolWritePreview }) {
  useLocale();
  const before = preview.before ?? t("assistantUi.toolCalls.diffAdded");
  const after = preview.after ?? t("assistantUi.toolCalls.diffAdded");

  return (
    <div className="assistant-tool-call-write">
      <div className="assistant-tool-call-diff">
        <span className="assistant-tool-call-diff-label">
          {t("assistantUi.toolCalls.diffBefore")}
        </span>
        <span className="assistant-tool-call-diff-value" title={before}>
          {before}
        </span>
        <span className="assistant-tool-call-diff-arrow" aria-hidden="true">
          →
        </span>
        <span className="assistant-tool-call-diff-label">
          {t("assistantUi.toolCalls.diffAfter")}
        </span>
        <span className="assistant-tool-call-diff-value" title={after}>
          {after}
        </span>
        <ResumeUndoButton
          resumeId={preview.resume_id}
          versionId={preview.version_id}
          revision={preview.revision}
        />
      </div>
    </div>
  );
}

export default function MessageToolCallDetails({
  call,
  callIndex = 0,
  conversationId,
  messageId,
}: Props) {
  useLocale();
  const { message } = App.useApp();
  const [techOpen, setTechOpen] = useState(false);
  const [loadedResult, setLoadedResult] = useState<string>();
  const [loadingResult, setLoadingResult] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const args = call.args_preview ?? [];
  const resolvedResult = call.result_text !== undefined ? call.result_text : loadedResult;
  // 条目 23：只有「参数里认得出源码扩展名」才高亮；行数上限交给 `tokenizeCode` 判
  // （超 200 行返回 null），命令输出、搜索结果、JSON 等认不出的一律保持纯文本。
  const resultFilePath = resolvedResult ? findSourceFilePath(args, call.arguments) : "";
  const resultLanguage = resultFilePath ? extensionToLanguage(resultFilePath) : null;
  const resultTokens = useMemo(
    () => (resolvedResult && resultLanguage ? tokenizeCode(resolvedResult, resultLanguage) : null),
    [resolvedResult, resultLanguage],
  );
  const hasPublicArgs = args.some((item) => Boolean(item.value));
  const hasResultText = Boolean(resolvedResult);
  const showTechEntry = hasPublicArgs || hasResultText || call.has_result_text === true;
  const showUnsupported = !call.preview && call.changed === true;

  if (!call.preview && !showUnsupported && !showTechEntry) {
    return null;
  }

  const handleToggleTech = async (event: MouseEvent<HTMLButtonElement>) => {
    const nextOpen = !techOpen;
    setTechOpen(nextOpen);
    if (!nextOpen) return;
    if (call.result_text !== undefined || !call.has_result_text) return;
    if (conversationId === undefined || messageId === undefined) return;

    const datasetScope = currentDatasetScope();
    const cacheKey = messageResultKey(datasetScope, messageId);
    const cached = toolResultCache.get(cacheKey)?.[callIndex];
    if (cached !== undefined) {
      setLoadedResult(cached);
      setLoadError(false);
      return;
    }

    const surface: AssistantSurface = event.currentTarget.closest(".assistant-page--floating")
      ? "floating"
      : "page";
    setLoadingResult(true);
    setLoadError(false);
    try {
      await fetchConversationToolResults(conversationId, surface, datasetScope);
      const result = toolResultCache.get(cacheKey)?.[callIndex];
      setLoadedResult(result);
      setLoadError(result === undefined);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingResult(false);
    }
  };

  const handleCopyResult = async () => {
    if (!resolvedResult) return;
    if (!(await copyText(resolvedResult))) {
      setCopied(false);
      void message.error(t("assistantUi.messageList.toast.copyFailed"));
      return;
    }
    setCopied(true);
    if (copyTimerRef.current !== undefined) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const showResultSection = loadingResult || loadError || hasResultText;

  return (
    <div className="assistant-tool-call-details">
      {call.preview ? (
        <div className="assistant-tool-call-section">
          <WriteDiff preview={call.preview} />
        </div>
      ) : null}
      {showUnsupported ? (
        <Typography.Text type="secondary" className="assistant-tool-call-unsupported">
          {t("assistantUi.toolCalls.undoUnsupported")}
        </Typography.Text>
      ) : null}
      {showTechEntry ? (
        <div className="assistant-tool-call-tech">
          <Button
            type="text"
            size="small"
            className="assistant-tool-call-tech-toggle"
            aria-expanded={techOpen}
            data-testid={`tool-call-tech-toggle-${callIndex}`}
            onClick={handleToggleTech}
          >
            <span>{t("assistantUi.toolCalls.techDetails")}</span>
            <DownOutlined
              aria-hidden="true"
              className={`assistant-process-chevron${techOpen ? " is-open" : ""}`}
            />
          </Button>
          {techOpen && (
            <div className="assistant-tool-call-tech-body">
              {hasPublicArgs ? (
                <div className="assistant-tool-call-tech-section assistant-tool-call-args-section">
                  <Typography.Text strong className="assistant-tool-call-section-title">
                    {t("assistantUi.toolCalls.args")}
                  </Typography.Text>
                  <ArgsTable args={args} />
                </div>
              ) : null}
              {showResultSection ? (
                <div className="assistant-tool-call-tech-section assistant-tool-call-result">
                  <div className="assistant-tool-call-result-head">
                    <Typography.Text strong className="assistant-tool-call-section-title">
                      {t("assistantUi.toolCalls.fullResult")}
                    </Typography.Text>
                    {hasResultText ? (
                      <Button
                        type="text"
                        size="small"
                        className="assistant-tool-call-copy-btn"
                        icon={
                          copied ? (
                            <CheckOutlined aria-hidden="true" />
                          ) : (
                            <CopyOutlined aria-hidden="true" />
                          )
                        }
                        onClick={handleCopyResult}
                      >
                        {copied
                          ? t("assistantUi.toolCalls.copiedResult")
                          : t("assistantUi.toolCalls.copyResult")}
                      </Button>
                    ) : null}
                  </div>
                  {loadingResult ? (
                    <Typography.Text type="secondary" className="assistant-tool-call-result-status">
                      {t("assistantUi.toolCalls.loadingResult")}
                    </Typography.Text>
                  ) : loadError ? (
                    <Typography.Text type="danger" className="assistant-tool-call-result-status">
                      {t("assistantUi.toolCalls.loadResultFailed")}
                    </Typography.Text>
                  ) : (
                    // tabIndex：长返回要能不用鼠标就滚动/选中（#02 长内容独立滚动）。
                    // 条目 23：命中源码扩展名时渲染 Prism token；不套 `CodeBlock` 外壳，
                    // 因此这里仍只有一个复制按钮，滚动/折行样式也仍是本类原有的。
                    <pre
                      className={`assistant-tool-call-result-pre${
                        resultTokens ? " assistant-code-tokens" : ""
                      }`}
                      tabIndex={0}
                    >
                      {resultTokens
                        ? resultTokens.map((token, index) => renderToken(token, index))
                        : resolvedResult}
                    </pre>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
