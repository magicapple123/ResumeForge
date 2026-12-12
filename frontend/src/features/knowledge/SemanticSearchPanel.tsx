// SPDX-License-Identifier: Apache-2.0
/**
 * 语义检索结果面板（#29A / Q-27）。
 *
 * 开关在筛选条上；本面板只在「开了语义检索且有关键词」时渲染。命中优先显示后端给的
 * summary 片段（snippet），点结果由页面取详情后打开原文。三条状态一个不少：
 * loading（LoadingBlock）/ error（ErrorState + 重试）/ empty（EmptyState inline）。
 * 向量路不可用时后端在 fallback_reason 里说明，这里如实展示而不是假装语义命中。
 *
 * Q-27 展示口径：RRF 只是名次融合分、不是相关度，界面不展示具体分值；
 * matched_heading 恒为第一条 chunk 的标题（误导），不再渲染；低相关条目由后端阈值
 * 过滤，底部如实告知隐藏条数，不静默丢弃。
 */
import { Alert, Button, Tag, Typography } from "antd";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { searchKnowledge } from "../../api/knowledge";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import "./semanticSearch.css";

interface Props {
  query: string;
  company: string;
  onOpen: (id: number) => void;
}

export default function SemanticSearchPanel({ query, company, onOpen }: Props) {
  useLocale();
  // useApi 的三态（loading/error/data）+ enabled：没有关键词就不发请求，也不挂骨架。
  const { data, loading, error, reload } = useApi(
    () => searchKnowledge({ q: query.trim(), company: company || undefined, limit: 20 }),
    [query, company],
    { enabled: query.trim().length > 0 },
  );

  if (loading) {
    return <LoadingBlock />;
  }
  if (error) {
    return (
      <ErrorState
        description={t("knowledgePage.semantic.error", { error })}
        onRetry={() => void reload()}
      />
    );
  }
  const items = data?.items ?? [];
  const hiddenCount = data?.hidden_count ?? 0;
  return (
    <div className="rf-semantic-panel">
      <Typography.Text strong>{t("knowledgePage.semantic.title")}</Typography.Text>
      <Typography.Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
        {t("knowledgePage.semantic.hint")}
      </Typography.Text>
      {data?.fallback_reason ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          title={t("knowledgePage.semantic.fallback", { reason: data.fallback_reason })}
        />
      ) : null}
      {items.length === 0 ? (
        <EmptyState inline description={t("knowledgePage.semantic.empty")} />
      ) : (
        <>
          <div className="rf-semantic-list">
            {items.map((hit) => (
              <div className="rf-semantic-card" key={hit.id}>
                <Button
                  type="link"
                  className="rf-semantic-card-title"
                  onClick={() => onOpen(hit.id)}
                >
                  <Typography.Text strong>{hit.title}</Typography.Text>
                </Button>
                {hit.snippet ? (
                  <Typography.Paragraph
                    type="secondary"
                    ellipsis={{ rows: 2 }}
                    className="rf-semantic-snippet"
                  >
                    {hit.snippet}
                  </Typography.Paragraph>
                ) : null}
                <div className="rf-semantic-meta">
                  <Tag color={hit.used_vector ? "blue" : "default"}>
                    {hit.used_vector
                      ? t("knowledgePage.semantic.vectorTag")
                      : t("knowledgePage.semantic.keywordTag")}
                  </Tag>
                </div>
              </div>
            ))}
          </div>
          {hiddenCount > 0 ? (
            <Typography.Text type="secondary" className="rf-semantic-hidden">
              {t("knowledgePage.semantic.hidden", { count: hiddenCount })}
            </Typography.Text>
          ) : null}
        </>
      )}
    </div>
  );
}
