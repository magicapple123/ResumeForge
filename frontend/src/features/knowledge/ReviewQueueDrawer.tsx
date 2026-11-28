// SPDX-License-Identifier: Apache-2.0
/**
 * #47 复习队列抽屉：取到期未复习（NULL 或超过间隔）的条目，逐条确认。
 *
 * - 「还记得」调后端重置计时，本条离开队列；
 * - 「需要重写」不改时间，交回主页转去编辑；
 * - 「跳过」不调接口，仅本次抽屉打开内收起本条（关掉重开后回来）。
 */
import { useEffect, useRef, useState } from "react";
import { App, Button, Drawer } from "antd";
import { getKnowledgeReviewQueue, reviewKnowledgeEntry } from "../../api/knowledge";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { knowledgeCategoryLabel } from "../../i18n/enum/knowledge";
import { formatDateTime } from "../../utils/format";
import type { KnowledgeSummary } from "../../types";
import "./reviewQueue.css";

interface Props {
  open: boolean;
  onClose: () => void;
  /** 需要重写：交回主页打开编辑表单（抽屉先关）。 */
  onRewrite: (entry: KnowledgeSummary) => void;
}

interface CardProps {
  entry: KnowledgeSummary;
  acting: boolean;
  onRemember: () => void;
  onRewrite: () => void;
  onSkip: () => void;
}

function ReviewQueueCard({ entry, acting, onRemember, onRewrite, onSkip }: CardProps) {
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // 渲染后实测溢出（scrollHeight > clientHeight + 1）才挂「展开」；jsdom 无布局，测试桩模拟。
  useEffect(() => {
    const el = summaryRef.current;
    if (!el) return;
    setOverflow(el.scrollHeight > el.clientHeight + 1);
  }, [entry.summary]);

  const timeText = entry.last_reviewed_at
    ? t("knowledgePage.reviewQueue.reviewedAt", { time: formatDateTime(entry.last_reviewed_at) })
    : t("knowledgePage.reviewQueue.neverReviewed");

  return (
    <article className="rf-review-card">
      <div className="rf-review-card-head">
        <div className="rf-review-card-title">{entry.title}</div>
        {entry.category ? (
          <span className="rf-review-card-category">{knowledgeCategoryLabel(entry.category)}</span>
        ) : null}
      </div>
      <div className="rf-review-card-meta">
        {entry.company ? (
          <span className="rf-review-chip">
            {t("knowledgePage.card.company", { company: entry.company })}
          </span>
        ) : null}
        <span className="rf-review-card-time">{timeText}</span>
      </div>
      {entry.summary ? (
        <div className="rf-review-card-summary-wrap">
          <p
            ref={summaryRef}
            className={expanded ? "rf-review-card-summary is-expanded" : "rf-review-card-summary"}
          >
            {entry.summary}
          </p>
          {overflow ? (
            <Button
              type="link"
              className="rf-review-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded
                ? t("knowledgePage.reviewQueue.collapse")
                : t("knowledgePage.reviewQueue.expand")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="rf-review-card-actions">
        <Button type="text" onClick={onSkip}>
          {t("knowledgePage.reviewQueue.skip")}
        </Button>
        <Button type="text" className="rf-review-rewrite" onClick={onRewrite}>
          {t("knowledgePage.reviewQueue.rewrite")}
        </Button>
        <Button type="primary" loading={acting} onClick={onRemember}>
          {t("knowledgePage.reviewQueue.remember")}
        </Button>
      </div>
    </article>
  );
}

export default function ReviewQueueDrawer({ open, onClose, onRewrite }: Props) {
  useLocale();
  const { message } = App.useApp();
  const { data, loading, error, reload } = useApi(() => getKnowledgeReviewQueue(20), [open], {
    enabled: open,
  });
  // 本次抽屉打开内跳过 / 已确认的条目本地收起；后端计时由接口侧负责。
  const [dismissedIds, setDismissedIds] = useState<Set<number>>(new Set());
  const [actingId, setActingId] = useState<number | null>(null);

  // 每次抽屉打开（false→true）清空本地收起集合：跳过的条目关掉重开后回来。
  const [prevOpen, setPrevOpen] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) setDismissedIds(new Set());
  }

  const allItems = data?.items ?? [];
  const items = allItems.filter((item) => !dismissedIds.has(item.id));
  const total = data?.count ?? allItems.length;
  const done = Math.max(0, total - items.length);
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;

  const markRemembered = async (entry: KnowledgeSummary) => {
    if (actingId !== null) return;
    setActingId(entry.id);
    try {
      await reviewKnowledgeEntry(entry.id, true);
      message.success(t("knowledgePage.toast.remembered"));
      setDismissedIds((prev) => new Set(prev).add(entry.id));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : t("knowledgePage.error.saveFailed"));
    } finally {
      setActingId(null);
    }
  };

  return (
    <Drawer
      open={open}
      title={t("knowledgePage.reviewQueue.title")}
      size="min(520px, 100vw)"
      footer={null}
      onClose={onClose}
      classNames={{ root: "rf-review-queue", body: "rf-review-queue-body" }}
    >
      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorState
          description={t("knowledgePage.error.loadFailed", { error })}
          onRetry={() => void reload()}
        />
      ) : items.length === 0 ? (
        <EmptyState inline description={t("knowledgePage.reviewQueue.empty")} />
      ) : (
        <div>
          <div className="rf-review-queue-head">
            <span className="rf-review-queue-count">
              {t("knowledgePage.reviewQueue.pending", { count: items.length })}
            </span>
            <span className="rf-review-queue-processed">
              {t("knowledgePage.reviewQueue.processed", { done, total })}
            </span>
          </div>
          <div
            className="rf-review-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            <div className="rf-review-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="rf-review-card-list">
            {items.map((entry) => (
              <ReviewQueueCard
                key={entry.id}
                entry={entry}
                acting={actingId === entry.id}
                onRemember={() => void markRemembered(entry)}
                onRewrite={() => onRewrite(entry)}
                onSkip={() => setDismissedIds((prev) => new Set(prev).add(entry.id))}
              />
            ))}
          </div>
        </div>
      )}
    </Drawer>
  );
}
