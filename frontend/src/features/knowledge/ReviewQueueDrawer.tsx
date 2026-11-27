// SPDX-License-Identifier: Apache-2.0
/**
 * #47 复习队列抽屉：取到期未复习（NULL 或超过间隔）的条目，逐条确认。
 *
 * - 「还记得」调后端重置计时，本条离开队列；
 * - 「需要重写」不改时间，交回主页转去编辑；
 * - 「跳过」不调接口，仅本地收起本条。
 */
import { useState } from "react";
import { App, Button, Drawer, Space, Tag, Typography } from "antd";
import { getKnowledgeReviewQueue, reviewKnowledgeEntry } from "../../api/knowledge";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { KnowledgeSummary } from "../../types";

interface Props {
  open: boolean;
  onClose: () => void;
  /** 需要重写：交回主页打开编辑表单（抽屉先关）。 */
  onRewrite: (entry: KnowledgeSummary) => void;
}

export default function ReviewQueueDrawer({ open, onClose, onRewrite }: Props) {
  useLocale();
  const { message } = App.useApp();
  const { data, loading, error, reload } = useApi(() => getKnowledgeReviewQueue(20), [open], {
    enabled: open,
  });
  // 本轮抽屉内跳过 / 已确认的条目本地收起；后端计时由接口侧负责。
  const [dismissedIds, setDismissedIds] = useState<Set<number>>(new Set());
  const [actingId, setActingId] = useState<number | null>(null);

  const items = (data?.items ?? []).filter((item) => !dismissedIds.has(item.id));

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
        <Space orientation="vertical" style={{ width: "100%" }} size={16}>
          {items.map((entry) => (
            <div
              key={entry.id}
              style={{ borderBottom: "1px solid var(--rf-border, #eee)", paddingBottom: 12 }}
            >
              <Typography.Title level={5} style={{ margin: "0 0 4px" }}>
                {entry.title}
              </Typography.Title>
              {entry.company ? (
                <Tag>{t("knowledgePage.card.company", { company: entry.company })}</Tag>
              ) : null}
              {entry.summary ? (
                <Typography.Paragraph type="secondary" style={{ margin: "4px 0 8px" }}>
                  {entry.summary}
                </Typography.Paragraph>
              ) : null}
              <Space wrap>
                <Button
                  type="primary"
                  loading={actingId === entry.id}
                  onClick={() => void markRemembered(entry)}
                >
                  {t("knowledgePage.reviewQueue.remember")}
                </Button>
                <Button onClick={() => onRewrite(entry)}>
                  {t("knowledgePage.reviewQueue.rewrite")}
                </Button>
                <Button onClick={() => setDismissedIds((prev) => new Set(prev).add(entry.id))}>
                  {t("knowledgePage.reviewQueue.skip")}
                </Button>
              </Space>
            </div>
          ))}
        </Space>
      )}
    </Drawer>
  );
}
