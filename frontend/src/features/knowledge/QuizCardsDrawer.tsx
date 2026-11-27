// SPDX-License-Identifier: Apache-2.0
/**
 * #46 抽题自测抽屉：只取带题干的问答卡，正面遮答案、翻面看参考答案（复用正文 /
 * 摘要 / 要点）。与题库网格是两个独立入口：题库在主页卡片网格，自测从页头按钮进抽屉。
 */
import { useState } from "react";
import { Button, Drawer, Space, Tag, Typography } from "antd";
import { getKnowledgeQuizCards } from "../../api/knowledge";
import { AssistantMessageContent } from "../assistant/components/AssistantMessageContent";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

/** 题型协议值 → 语言包 key；未登记的值原样显示。 */
const TEMPLATE_LABEL_KEY: Record<string, MessageKey> = {
  behavioral: "knowledgeForm.template.behavioral",
  technical: "knowledgeForm.template.technical",
  project: "knowledgeForm.template.project",
  followup: "knowledgeForm.template.followup",
};

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function QuizCardsDrawer({ open, onClose }: Props) {
  useLocale();
  const { data, loading, error, reload } = useApi(() => getKnowledgeQuizCards(), [open], {
    enabled: open,
  });
  const cards = data?.items ?? [];
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  // 随 prop 变化的重置走渲染期守卫（与 KnowledgeFormModal 同一规范），不用 effect 里 setState。
  const [prevOpen, setPrevOpen] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setIndex(0);
      setFlipped(false);
    }
  }
  const safeIndex = Math.min(index, Math.max(0, cards.length - 1));
  const card = cards[safeIndex];

  const goTo = (next: number) => {
    setIndex(Math.max(0, Math.min(cards.length - 1, next)));
    setFlipped(false);
  };

  const templateLabel = card?.template ? TEMPLATE_LABEL_KEY[card.template] : undefined;
  const points = (card?.key_points ?? []).filter(Boolean);

  return (
    <Drawer
      open={open}
      title={t("knowledgePage.quiz.title")}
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
      ) : cards.length === 0 ? (
        <EmptyState inline description={t("knowledgePage.quiz.empty")} />
      ) : (
        <div>
          <Space style={{ justifyContent: "space-between", width: "100%", marginBottom: 12 }}>
            <Typography.Text type="secondary">
              {t("knowledgePage.quiz.progress", { current: safeIndex + 1, total: cards.length })}
            </Typography.Text>
            {card?.template ? (
              <Tag>
                {templateLabel
                  ? t(templateLabel)
                  : t("knowledgePage.quiz.template", { template: card.template })}
              </Tag>
            ) : null}
          </Space>

          {!flipped ? (
            <div style={{ minHeight: 240 }}>
              <Typography.Title level={4}>{card.question || card.title}</Typography.Title>
              <Button type="primary" onClick={() => setFlipped(true)}>
                {t("knowledgePage.quiz.flip")}
              </Button>
            </div>
          ) : (
            <div style={{ minHeight: 240 }}>
              <Typography.Text strong>{t("knowledgePage.quiz.answer")}</Typography.Text>
              {card.summary ? (
                <Typography.Paragraph style={{ marginTop: 8 }}>{card.summary}</Typography.Paragraph>
              ) : null}
              {points.length > 0 ? (
                <ul style={{ marginTop: 4 }}>
                  {points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              ) : null}
              {card.content ? (
                <div className="knowledge-card-content">
                  <AssistantMessageContent content={card.content} />
                </div>
              ) : null}
              <Button onClick={() => setFlipped(false)}>{t("knowledgePage.quiz.flip")}</Button>
            </div>
          )}

          <Space style={{ marginTop: 16, justifyContent: "space-between", width: "100%" }}>
            <Button disabled={safeIndex === 0} onClick={() => goTo(safeIndex - 1)}>
              {t("knowledgePage.quiz.prev")}
            </Button>
            <Button disabled={safeIndex === cards.length - 1} onClick={() => goTo(safeIndex + 1)}>
              {t("knowledgePage.quiz.next")}
            </Button>
          </Space>
        </div>
      )}
    </Drawer>
  );
}
