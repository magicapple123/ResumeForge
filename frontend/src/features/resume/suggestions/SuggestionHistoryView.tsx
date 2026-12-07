// SPDX-License-Identifier: Apache-2.0
/**
 * 建议历史记录视图（Q14-C）：同一弹窗内的视图切换，不嵌套第二个 Modal。
 *
 * 左侧历史条目列表 + 右侧选中条目的只读建议（master-detail）。历史只在进入本视图时拉取；
 * 生成完成后若本视图开着，由父组件抬高 `refreshToken` 再刷一次。旧建议基于当时正文生成，
 * 只读展示，不提供「采纳并修改」「重新生成」。
 */
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button, Space, Typography, theme } from "antd";
import { useEffect, useState } from "react";
import {
  getResumeSuggestionHistory,
  type ResumeSuggestionHistoryItem,
} from "../../../api/resumeSuggestionHistory";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import type { ResumeSuggestions } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../../utils/format";
import SuggestionList from "../preview/SuggestionList";

interface SuggestionHistoryViewProps {
  resumeId: number;
  /** 父组件在生成完成后抬高它，触发一次静默刷新。 */
  refreshToken: number;
  onBack: () => void;
}

/** 历史条目适配成 SuggestionList 的数据形状（只读，采纳相关字段仅兜底）。 */
function toSuggestionsData(item: ResumeSuggestionHistoryItem): ResumeSuggestions {
  return {
    job_id: item.job_id ?? 0,
    job_title: item.job_title,
    company: item.company ?? "",
    suggestions: item.suggestions,
    chars: item.chars,
    limit: item.limit,
    can_adopt: item.can_adopt ?? true,
    top_section: item.top_section ?? "",
  };
}

export default function SuggestionHistoryView({
  resumeId,
  refreshToken,
  onBack,
}: SuggestionHistoryViewProps) {
  useLocale();
  const { token } = theme.useToken();
  const [items, setItems] = useState<ResumeSuggestionHistoryItem[] | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** 手动重试计数：失败态的「重试」抬高它重新拉取。 */
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // 首次进入才整屏 LoadingBlock；刷新时保留旧列表，不把已有内容闪掉。
    getResumeSuggestionHistory(resumeId)
      .then((next) => {
        if (cancelled) return;
        setItems(next.items);
        setError("");
        // 选中项消失（被 20 条上限挤掉）时回落到最新一条；一条都没有则不选。
        setSelectedId((prev) =>
          prev != null && next.items.some((entry) => entry.id === prev)
            ? prev
            : (next.items[0]?.id ?? null),
        );
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setItems(null);
        setError(
          caught instanceof Error ? caught.message : t("resumeSuggestions.history.loadFailed"),
        );
      });
    return () => {
      cancelled = true;
    };
    // reloadToken 只服务手动重试；refreshToken 服务生成完成后的静默刷新。
  }, [resumeId, refreshToken, reloadToken]);

  const loading = items === null && error === "";
  const selected = items?.find((entry) => entry.id === selectedId) ?? null;

  return (
    <Space orientation="vertical" style={{ width: "100%" }} size="middle">
      <Space wrap align="center">
        <Button size="small" icon={<ArrowLeftOutlined />} onClick={onBack}>
          {t("resumeSuggestions.history.back")}
        </Button>
        <Typography.Text strong>{t("resumeSuggestions.history.title")}</Typography.Text>
      </Space>

      {loading ? (
        <LoadingBlock tip={t("resumeSuggestions.history.title")} />
      ) : error ? (
        <ErrorState
          description={error}
          onRetry={() => setReloadToken((value) => value + 1)}
          retryLabel={t("common.retry")}
        />
      ) : items === null || items.length === 0 ? (
        <EmptyState description={t("resumeSuggestions.history.empty")} />
      ) : (
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <div
            style={{
              width: 280,
              flexShrink: 0,
              maxHeight: "var(--rf-modal-body-max-h)",
              overflowY: "auto",
              borderRight: `1px solid ${token.colorBorderSecondary}`,
              paddingRight: 12,
            }}
          >
            {items.map((entry) => {
              const active = entry.id === selectedId;
              return (
                <div
                  key={entry.id}
                  role="button"
                  tabIndex={0}
                  aria-label={entry.job_title}
                  onClick={() => setSelectedId(entry.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedId(entry.id);
                    }
                  }}
                  style={{
                    cursor: "pointer",
                    padding: "8px 10px",
                    borderRadius: token.borderRadius,
                    background: active ? token.colorFillAlter : undefined,
                  }}
                >
                  <Space orientation="vertical" size={2} style={{ width: "100%" }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {formatDateTime(entry.created_at)}
                    </Typography.Text>
                    <Typography.Text strong>{entry.job_title || "—"}</Typography.Text>
                    <Space size={4} wrap>
                      {entry.company && (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {entry.company}
                        </Typography.Text>
                      )}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t("resumeSuggestions.history.suggestionCount", {
                          count: entry.suggestions.length,
                        })}
                      </Typography.Text>
                    </Space>
                  </Space>
                </div>
              );
            })}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            {selected ? (
              <Space orientation="vertical" size={6} style={{ width: "100%" }}>
                <Typography.Text type="secondary">
                  {t("resumeSuggestions.history.generatedAt", {
                    time: formatDateTime(selected.created_at),
                  })}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t("resumeSuggestions.history.readOnly")}
                </Typography.Text>
                <SuggestionList readOnly data={toSuggestionsData(selected)} token={token} />
              </Space>
            ) : (
              <EmptyState inline description={t("resumeSuggestions.history.selectPrompt")} />
            )}
          </div>
        </div>
      )}
    </Space>
  );
}
