// SPDX-License-Identifier: Apache-2.0
/** 助手消息的安全 Markdown 子集、附件和来源展示。 */

import {
  DownOutlined,
  ExportOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FileWordOutlined,
  GlobalOutlined,
} from "@ant-design/icons";
import { Collapse, Image, Tag, Tooltip, Typography } from "antd";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { MouseEventHandler } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import type { AssistantAttachment, AssistantSource, AssistantSourceNumber } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { MarkdownBlock } from "../../../components/common/MarkdownBlock";
import MessageProcess from "./MessageProcess";
import { MessageToolCalls } from "./MessageToolCalls";

import { canPreviewImage } from "../assistantUtils";

/** 文档按扩展名区分图标：pdf 和 docx 混在一串标签里时，图标比文件名更好认。 */
function attachmentIcon(name: string, kind: string) {
  if (kind !== "document") return <FileTextOutlined />;
  return name.toLowerCase().endsWith(".pdf") ? <FilePdfOutlined /> : <FileWordOutlined />;
}

function AssistantMessageContentWithRouter({
  content,
  sourceMap,
}: {
  content: string;
  sourceMap?: AssistantSourceNumber[];
}) {
  const navigate = useNavigate();
  const handleClick = useCallback<MouseEventHandler<HTMLDivElement>>(
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const element =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      const anchor = element?.closest("a[data-rf-ref]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      event.preventDefault();
      navigate(href);
    },
    [navigate],
  );
  return <MarkdownBlock content={content} sourceMap={sourceMap} onClick={handleClick} />;
}

/**
 * 助手消息正文：块级解析已移到 `components/common/MarkdownBlock`（面试页共用同一份）。
 * 这里只保留 memo、`sourceMap` 透传，以及 Router 环境下的实体引用应用内路由拦截。
 */
function AssistantMessageContentBase({
  content,
  sourceMap,
}: {
  content: string;
  /** [来源N] 的「编号 → url」映射；缺省时正文里的 [来源N] 保持纯文本。 */
  sourceMap?: AssistantSourceNumber[];
}) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return <AssistantMessageContentWithRouter content={content} sourceMap={sourceMap} />;
  }
  return <MarkdownBlock content={content} sourceMap={sourceMap} />;
}

/**
 * 流式期间每个 delta 都会让页面级 state（streamingText）更新、整棵助手页重渲染；
 * 历史气泡的 props（content 字符串 + sourceMap 数组引用）不变，包一层 memo 把它们挡在
 * 渲染之外——否则长对话下每次 delta 都要对全部历史消息重新 split 全文 + 逐行解析。
 */
export const AssistantMessageContent = memo(AssistantMessageContentBase);

export function StreamingStatus({ message }: { message: string }) {
  return (
    <div className="assistant-streaming-status" role="status">
      <span className="assistant-streaming-dot" aria-hidden="true" />
      <span>{message}</span>
      <span className="assistant-streaming-ellipsis" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

export function ConversationTitle({ title, onSelect }: { title: string; onSelect: () => void }) {
  const titleRef = useRef<HTMLSpanElement>(null);
  const [overflowDistance, setOverflowDistance] = useState(0);

  useEffect(() => {
    const element = titleRef.current;
    if (!element) return;

    const updateOverflowDistance = () => {
      const nextDistance = Math.max(0, element.scrollWidth - element.clientWidth);
      setOverflowDistance((current) => (current === nextDistance ? current : nextDistance));
    };
    updateOverflowDistance();

    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(updateOverflowDistance);
    observer?.observe(element);
    window.addEventListener("resize", updateOverflowDistance);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateOverflowDistance);
    };
  }, [title]);

  return (
    <button
      type="button"
      className="assistant-conversation-button"
      aria-label={title}
      onClick={onSelect}
    >
      <span
        ref={titleRef}
        className={
          overflowDistance > 0
            ? "assistant-conversation-title is-overflowing"
            : "assistant-conversation-title"
        }
      >
        <span>{title}</span>
      </span>
    </button>
  );
}

export function MessageAttachments({
  attachments,
}: {
  attachments: Array<
    AssistantAttachment | { name: string; kind: "text" | "image" | "document"; data: string }
  >;
}) {
  useLocale();
  if (!attachments.length) return null;
  const notes = attachments.flatMap((attachment) =>
    "notes" in attachment ? attachment.notes : [],
  );
  return (
    <div className="assistant-message-attachments">
      {attachments.map((attachment, index) => {
        const dataUrl = "data_url" in attachment ? attachment.data_url : attachment.data;
        const mimeType = "mime_type" in attachment ? attachment.mime_type : "";
        if (attachment.kind === "image" && dataUrl && canPreviewImage(mimeType)) {
          return (
            <Image
              key={`${attachment.name}-${index}`}
              src={dataUrl}
              alt={attachment.name}
              className="assistant-message-image"
            />
          );
        }
        return (
          // 文件名是用户给的，长度没有上限；标签本身不换行，不截断就会顶出气泡。
          <Tooltip key={`${attachment.name}-${index}`} title={attachment.name}>
            <Tag
              className="assistant-attachment-tag"
              icon={attachmentIcon(attachment.name, attachment.kind)}
            >
              {attachment.name}
            </Tag>
          </Tooltip>
        );
      })}
      {notes.length > 0 && (
        <span className="assistant-attachment-notes">
          {notes.join(t("assistantUi.attachments.notesSeparator"))}
        </span>
      )}
    </div>
  );
}

/**
 * 模型的思考过程；开启思考强度后才有内容。
 *
 * #26 起不再单独用 antd Collapse：并入「执行过程」的同一个视觉体系（只有思考、
 * 没有工具时，它就是一块只剩「思考过程」标题的过程块）。**没有内容时整块不渲染**——
 * 不开思考、或更早存下的历史消息里没有 `reasoning` 字段时，界面与加这个功能之前完全一致。
 *
 * 无障碍：折叠头带固定 `aria-label`（「思考过程」）与 `data-testid`，不依赖会被 antd
 * 插空格的中文可见文本；测试按这两个名称取。
 */
export function MessageReasoning({
  reasoning,
  truncated = false,
  active = false,
}: {
  reasoning?: string;
  truncated?: boolean;
  /** 正在流式思考时为 true：标题旁亮脉冲点，思考结束后停（A2）。 */
  active?: boolean;
}) {
  return (
    <MessageProcess reasoning={reasoning} reasoningTruncated={truncated} reasoningActive={active} />
  );
}

export function MessageSources({
  sources,
  stale = false,
}: {
  sources: AssistantSource[];
  /**
   * 「上次检索到的来源」（#7）：这一轮搜索失败 / 流断了，但上一刻真的检索到过东西。
   * 来源照常列出来，只是必须标明它不是本轮结论的依据，免得读成"它就是答案的出处"。
   */
  stale?: boolean;
}) {
  useLocale();
  if (!sources.length) return null;
  return (
    <div className="assistant-sources-block">
      {stale ? (
        <Typography.Text type="secondary" className="assistant-sources-stale">
          {t("assistantUi.sources.stale")}
        </Typography.Text>
      ) : null}
      <Collapse
        className="assistant-sources"
        size="small"
        // 箭头放最右、展开时朝上：这是「一行可展开文字」的读法（模拟 `<details>`），
        // 箭头留在左边会让人先看到一个孤立的图标再读标题。
        expandIconPlacement="end"
        expandIcon={({ isActive }) => <DownOutlined rotate={isActive ? 180 : 0} />}
        items={[
          {
            key: "sources",
            label: (
              <span className="assistant-sources-heading">
                <GlobalOutlined aria-hidden className="assistant-sources-heading-icon" />
                <span>{t("assistantUi.sources.header", { count: sources.length })}</span>
              </span>
            ),
            children: (
              <ol>
                {sources.map((source, index) => (
                  <li key={source.url}>
                    {/* 序号并进链接内部，而不是交给 `<ol>` 的原生 marker：正文里的引用写的是
                        `[1]`，链接读成「1. 招聘官网」才和它一一对上（读屏也一样）；原生 marker
                        挂在列表外，既对不齐又不进无障碍名称。 */}
                    <Typography.Link
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="assistant-source-title"
                    >
                      <span className="assistant-source-index">{index + 1}.</span>
                      {source.title || source.url}
                      {/* 标题默认就是一段普通文字，用户不会想到能点。外链图标把"可跳转"摆在
                        明面上；aria-hidden 是因为图标自带 aria-label（"export"），不隐藏
                        会并进链接的无障碍名称，读屏时在"招聘官网"后面念一句"export"没意义。 */}
                      <ExportOutlined aria-hidden className="assistant-source-icon" />
                    </Typography.Link>
                    {source.snippet && (
                      <Typography.Text type="secondary">{source.snippet}</Typography.Text>
                    )}
                  </li>
                ))}
              </ol>
            ),
          },
        ]}
      />
    </div>
  );
}

// 兼容再导出：既有调用方从 AssistantMessageContent 拿 MessageToolCalls。
export { MessageToolCalls };
