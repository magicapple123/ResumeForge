// SPDX-License-Identifier: Apache-2.0
/**
 * #46 面试速览弹窗：按公司把公司调研 / 面经 / 问答卡 / 反问分桶汇总，每桶限 N 条，
 * 只展示摘要与要点（正文仍走详情），顶部「打印」交给浏览器打印成 PDF。
 *
 * 与题库网格不共入口：本弹窗是独立动作，打开时按当前公司筛选拉取，不带分页。
 */
import { PrinterOutlined } from "@ant-design/icons";
import { Button, Modal, Space, Tag, Typography } from "antd";
import { getKnowledgeInterviewOverview } from "../../api/knowledge";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { KnowledgeSummary } from "../../types";

/** 桶展示顺序：与后端 `_OVERVIEW_CATEGORY_BUCKETS` + followup 一致。 */
const BUCKET_ORDER = ["company_research", "interview_review", "quiz", "followup"] as const;

interface Props {
  open: boolean;
  /** 当前页面的公司筛选；空串 = 全库。 */
  company: string;
  onClose: () => void;
}

function OverviewItem({ item }: { item: KnowledgeSummary }) {
  const points = (item.key_points ?? []).filter(Boolean);
  return (
    <li style={{ marginBottom: 10 }}>
      <Typography.Text strong>{item.title}</Typography.Text>
      {item.summary ? (
        <Typography.Paragraph type="secondary" style={{ margin: "2px 0 0" }}>
          {item.summary}
        </Typography.Paragraph>
      ) : null}
      {points.length > 0 ? (
        <ul style={{ margin: "4px 0 0", paddingInlineStart: 20 }}>
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      ) : null}
      {item.company ? (
        <Tag style={{ marginTop: 4 }}>
          {t("knowledgePage.card.company", { company: item.company })}
        </Tag>
      ) : null}
    </li>
  );
}

export default function InterviewOverviewModal({ open, company, onClose }: Props) {
  useLocale();
  const { data, loading, error, reload } = useApi(
    () => getKnowledgeInterviewOverview({ company: company || undefined }),
    [company, open],
    { enabled: open },
  );

  const groups = (data?.groups ?? []).filter((group) => group.items.length > 0);

  return (
    <Modal
      open={open}
      title={t("knowledgePage.overview.title")}
      width={860}
      footer={null}
      onCancel={onClose}
    >
      <Space style={{ justifyContent: "space-between", width: "100%", marginBottom: 12 }}>
        <Typography.Text type="secondary">{t("knowledgePage.overview.subtitle")}</Typography.Text>
        <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
          {t("knowledgePage.overview.print")}
        </Button>
      </Space>
      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorState
          description={t("knowledgePage.error.loadFailed", { error })}
          onRetry={() => void reload()}
        />
      ) : groups.length === 0 ? (
        <EmptyState inline description={t("knowledgePage.overview.empty")} />
      ) : (
        <div>
          {BUCKET_ORDER.map((key) => {
            const group = groups.find((candidate) => candidate.key === key);
            if (!group || group.items.length === 0) return null;
            return (
              <section key={key} style={{ marginBottom: 16 }}>
                <Typography.Title level={5} style={{ margin: "0 0 8px" }}>
                  {t(`knowledgePage.overview.bucket.${key}`)}
                </Typography.Title>
                <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: "none" }}>
                  {group.items.map((item) => (
                    <OverviewItem key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
