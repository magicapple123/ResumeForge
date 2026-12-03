// SPDX-License-Identifier: Apache-2.0
/**
 * 联网简报（T07 · B 路产出）：Markdown 精简渲染 + 编号引用。
 *
 * 为什么自己渲染而不引 Markdown 库：简报只有三种块（标题 / 段落 / 无序列表），
 * 而**编号引用必须是站内链接**——通用 Markdown 渲染会把 `[1]` 当成链接语法或纯文本，
 * 用户点了不会有任何反应。这里把 `[n]` 单独切出来，映射到后端给的同号来源。
 *
 * 安全口径：正文来自模型，只当**纯文本**渲染（不注入 HTML），所以不存在 XSS 通道；
 * 链接都是后端过滤过 scheme 的 http(s) 地址。
 *
 * 布局（09）：宽屏把「结论 / 正文 / 目录 / 来源」拆成三段——
 * 结论带横跨整宽，其下左栏是正文（**占满第一列的可用宽度**，见 research.css 的 08 说明），
 * 右栏是**由正文标题生成的章节目录**加**真实引用来源**。窄屏没有右栏可放，退回单列：
 * 正文在前、来源在后、目录收起（正文就在下面，目录只是重复），此时正文按 46em 守行长。
 * 断点走容器宽度而不是视口宽度，因为同一个组件既在调研页的大卡片里，也在历史抽屉里。
 */
import { Alert, Button, Typography } from "antd";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ResearchBrief, ResearchSource } from "../../api/research";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { splitCitations } from "./citations";

/** 来源的域名（列表里显示 `[n] 标题 — 域名`，用户不点开也能判断出处）。 */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

function sourceIndex(sources: ResearchSource[]): Map<number, ResearchSource> {
  const map = new Map<number, ResearchSource>();
  for (const source of sources) map.set(source.number, source);
  return map;
}

/** 一条目录项。`lineIndex` 是它在正文里的行号，渲染时按它把 id 挂回标题。 */
interface BriefHeading {
  /** DOM 锚点：带 `rf-brief-` 前缀，避免和页面里其它 id 撞。 */
  id: string;
  /** 目录里显示的文字（已去掉 `[n]` 引用编号）。 */
  label: string;
  lineIndex: number;
}

/** 标题行判据：`#`–`###` 之后必须跟空白，免得把 `#话题` 当成标题。 */
function isHeadingLine(line: string): boolean {
  return /^#{1,3}\s+/u.test(line);
}

/** 去掉行首的 `#` 与它后面的空白，拿到标题正文。 */
function headingText(line: string): string {
  return line.replace(/^#{1,3}\s+/u, "").trim();
}

/** 目录标签：把 `[n]` 去掉——标题里带的引用编号放到目录里只是噪声。 */
function tocLabel(raw: string): string {
  return raw
    .replace(/\[\d+\]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * 锚点：NFKC 归一 → 小写 → 非字母数字压成 `-`。
 *
 * 汉字会被 `\p{Letter}` 保留（浏览器允许中文 id，复制出来也还能读）；
 * 全是标点的标题会退化成 `section`，至少不产生空锚点。
 */
function headingSlug(raw: string): string {
  const slug = tocLabel(raw)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return slug || "section";
}

/**
 * 从正文里抽章节目录。
 *
 * 同名标题必须拿到**不同**的锚点（`-2`、`-3`…），否则第二个同名小节点不动。
 * 目录只收录真实存在的标题，不做任何猜测式补全。
 */
function collectHeadings(lines: string[]): BriefHeading[] {
  const used = new Map<string, number>();
  const headings: BriefHeading[] = [];
  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trim();
    if (!isHeadingLine(line)) return;
    const base = `rf-brief-${headingSlug(headingText(line))}`;
    const duplicate = used.get(base) ?? 0;
    used.set(base, duplicate + 1);
    headings.push({
      id: duplicate === 0 ? base : `${base}-${duplicate + 1}`,
      label: tocLabel(headingText(line)),
      lineIndex,
    });
  });
  return headings;
}

/**
 * 滚到某个章节。
 *
 * 不用 `href="#id"` 的默认跳转：data router（`createBrowserRouter`）下改 hash 会被当成
 * 一次导航，且会把 hash 留在地址栏里。链接本身仍保留 `href`——可复制、读屏能报出
 * 「跳到某节」，但滚动由这里负责。`scrollIntoView` 在 jsdom 里不存在，所以要判存在性。
 */
function scrollToHeading(id: string): void {
  const target = document.getElementById(id);
  if (!target || typeof target.scrollIntoView !== "function") return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderLine(
  line: string,
  sources: Map<number, ResearchSource>,
  lineIndex: number,
  citationLabel: (number: number) => string,
): ReactNode[] {
  return splitCitations(line).map((token, index) => {
    if (typeof token === "string") return token;
    const source = sources.get(token.citation);
    // Key 只用数字拼：这个函数的入参会经过一道"是否属于界面文案"的静态检查，
    // 带字母的前缀会被当成文案，而 React key 不是文案。
    const key = `${lineIndex}-${index}`;
    if (!source) {
      // 编号指向不存在的来源：原样显示，不编一个链接出来。
      return <span key={key}>[{token.citation}]</span>;
    }
    return (
      <a
        key={key}
        href={source.url}
        target="_blank"
        rel="noreferrer"
        className="rf-research-citation"
        aria-label={citationLabel(token.citation)}
        title={source.title}
      >
        [{token.citation}]
      </a>
    );
  });
}

/** 极简 Markdown：`##` 标题、`-` 列表、其余按段落。标题带上目录里的锚点。 */
function renderMarkdown(
  lines: string[],
  sources: Map<number, ResearchSource>,
  citationLabel: (number: number) => string,
  headingIds: Map<number, string>,
): ReactNode[] {
  const blocks: ReactNode[] = [];
  let listItems: ReactNode[][] = [];

  const flushList = () => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    blocks.push(
      <ul key={`list-${blocks.length}`} className="rf-research-brief-list">
        {items.map((nodes, index) => (
          <li key={index}>{nodes}</li>
        ))}
      </ul>,
    );
  };

  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      return;
    }
    if (isHeadingLine(line)) {
      flushList();
      blocks.push(
        <Typography.Title
          key={String(lineIndex)}
          level={5}
          id={headingIds.get(lineIndex)}
          className="rf-research-brief-heading"
        >
          {renderLine(headingText(line), sources, lineIndex, citationLabel)}
        </Typography.Title>,
      );
      return;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(renderLine(line.slice(2), sources, lineIndex, citationLabel));
      return;
    }
    flushList();
    blocks.push(
      <Typography.Paragraph key={String(lineIndex)} className="rf-research-brief-paragraph">
        {renderLine(line, sources, lineIndex, citationLabel)}
      </Typography.Paragraph>,
    );
  });
  flushList();
  return blocks;
}

/** 章节目录。没有标题时整块不渲染，不留空壳。 */
function BriefToc({ headings }: { headings: BriefHeading[] }) {
  if (headings.length === 0) return null;
  const label = t("companyResearch.brief.toc");
  return (
    <nav className="rf-research-brief-toc" aria-label={label} data-testid="research-brief-toc">
      <Typography.Title level={5} className="rf-research-brief-side-title">
        {label}
      </Typography.Title>
      <ul className="rf-research-brief-toc-list">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              className="rf-research-brief-toc-link"
              href={`#${heading.id}`}
              onClick={(event: ReactMouseEvent<HTMLAnchorElement>) => {
                event.preventDefault();
                scrollToHeading(heading.id);
              }}
            >
              {heading.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * 真实引用来源。
 *
 * 链接沿用产品现有语义：新窗口打开后端给的 http(s) 原始地址（正文里的 `[n]` 也是这样）。
 * 没有来源时只说一句，不渲染空列表。
 */
function BriefSources({ sources }: { sources: ResearchSource[] }) {
  if (sources.length === 0) {
    return (
      <Typography.Text
        type="secondary"
        className="rf-research-brief-no-sources"
        data-testid="research-brief-no-sources"
      >
        {t("companyResearch.brief.noSources")}
      </Typography.Text>
    );
  }
  return (
    <div className="rf-research-brief-refs" data-testid="research-brief-sources">
      <Typography.Title level={5} className="rf-research-brief-side-title">
        {t("companyResearch.brief.sources")}
      </Typography.Title>
      <ol className="rf-research-brief-sources">
        {sources.map((source) => (
          <li key={source.number}>
            <Typography.Link href={source.url} target="_blank" rel="noreferrer">
              [{source.number}] {source.title}
              {hostOf(source.url) ? ` — ${hostOf(source.url)}` : ""}
            </Typography.Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 失败分类 → 可行动作。没有按钮的失败（upstream）只说明原因。 */
function failureAction(
  code: ResearchBrief["reason_code"],
): { label: string; to: string } | { label: string; retry: true } | null {
  if (code === "unauthorized") {
    return {
      label: t("companyResearch.brief.action.openSettings"),
      // 生效的是「联网搜索」那把 Key，它就在设置页的「助手行为」分组（CR-03 既定口径）。
      // 落到「外部连接」会让用户在六七行凭据里自己找。
      to: "/settings?tab=assistant-behavior",
    };
  }
  if (code === "insufficient_balance") {
    return { label: t("companyResearch.brief.action.checkBalance"), to: "/settings?tab=model" };
  }
  if (code === "rate_limited") {
    // 429 时整屏重跑没必要：卡片已经搜过了，只重跑简报即可（后端 parts 白名单）。
    return { label: t("companyResearch.brief.action.retryLater"), retry: true };
  }
  return null;
}

export default function ResearchBriefPanel({
  brief,
  onRetryBrief,
}: {
  brief: ResearchBrief;
  onRetryBrief?: () => void;
}) {
  useLocale();
  const citationLabel = (number: number) => t("companyResearch.brief.citationAria", { number });

  if (brief.status === "skipped") {
    return <Typography.Text type="secondary">{t("companyResearch.brief.skipped")}</Typography.Text>;
  }

  if (brief.status === "failed") {
    // 简报失败时卡片照常展示（A 路已经搜过了），这里只说明原因 + 给一个能点的下一步。
    const action = failureAction(brief.reason_code);
    return (
      <Alert
        type="warning"
        showIcon
        title={t("companyResearch.brief.failed")}
        description={brief.reason || t("companyResearch.error.request")}
        action={
          action && "to" in action ? (
            <Link to={action.to}>
              <Button size="small">{action.label}</Button>
            </Link>
          ) : action && onRetryBrief ? (
            <Button size="small" onClick={onRetryBrief}>
              {action.label}
            </Button>
          ) : undefined
        }
      />
    );
  }

  const sources = sourceIndex(brief.sources);
  // 一次切行，目录和正文共用同一份行号，标题的 id 与目录项才不会错位。
  const lines = brief.markdown.split("\n");
  const headings = collectHeadings(lines);
  const headingIds = new Map(headings.map((heading) => [heading.lineIndex, heading.id]));
  const meta = [
    brief.deep ? t("companyResearch.brief.meta.deep") : t("companyResearch.brief.meta.standard"),
    t("companyResearch.brief.meta.sources", { count: brief.sources.length }),
    brief.elapsed_ms
      ? t("companyResearch.brief.meta.elapsed", { seconds: (brief.elapsed_ms / 1000).toFixed(1) })
      : "",
  ].filter(Boolean);
  return (
    <div className="rf-research-brief">
      {/* 顶部元信息：深度/来源数/耗时。用户先知道"这份东西值不值得读"。 */}
      <div className="rf-research-brief-meta">{meta.join(" · ")}</div>
      {/* 结论带：v2 的「一句话结论」单独成块，横跨整宽。旧简报没有 lead 时不渲染空块。 */}
      {brief.lead ? <div className="rf-research-brief-lead">{brief.lead}</div> : null}
      {/* 宽屏两栏 / 窄屏单列的容器；栏宽与分栏断点都在 research.css 里。 */}
      <div className="rf-research-brief-content">
        <div className="rf-research-brief-main">
          {renderMarkdown(lines, sources, citationLabel, headingIds)}
        </div>
        <aside className="rf-research-brief-side">
          <BriefToc headings={headings} />
          <BriefSources sources={brief.sources} />
        </aside>
      </div>
    </div>
  );
}
