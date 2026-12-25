// SPDX-License-Identifier: Apache-2.0
/**
 * 「常用表达」面板（W17 / D16）：筛选条 + 卡片列表 + 四态（加载 / 错误 / 空 / 有数据）。
 *
 * 纯展示组件：插入、删除、复制、新建都由宿主处理；筛选只留搜索 + 岗位标签。
 */
import { PlusOutlined, StarOutlined } from "@ant-design/icons";
import { Button, Tooltip } from "antd";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import PhraseCard from "./PhraseCard";
import PhraseFilters from "./PhraseFilters";
import "./assets.css";
import { at } from "./i18n";
import {
  DEFAULT_PHRASE_FILTER,
  activeFilterCount,
  collectTags,
  normalizeFilter,
  visiblePhrases,
} from "./filters";
import type { PhraseFilterState, ResumePhrase } from "./types";
import { useLocale } from "../../../i18n/i18nContext";

export interface PhraseLibraryPanelProps {
  phrases: ResumePhrase[];
  loading?: boolean;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  insertEnabled?: boolean;
  onInsert?: (phrase: ResumePhrase) => void;
  onRequestDelete?: (phrase: ResumePhrase) => void;
  onCopy?: (phrase: ResumePhrase) => void;
  onEdit?: (phrase: ResumePhrase) => void;
  onCollectCurrent?: () => void;
  collectEnabled?: boolean;
  collectDisabledReason?: string;
  insertDisabledReason?: string;
  /** 有未保存修改时，顶部常驻黄字提示并在插入/收藏按钮上说明原因。 */
  hasUnsavedChanges?: boolean;
  onCreate?: () => void;
  /** 「插入到」目标选择器（由容器提供，位于筛选条与列表之间）。 */
  targetToolbar?: ReactNode;
  initialFilter?: Partial<PhraseFilterState>;
  className?: string;
}

export default function PhraseLibraryPanel({
  phrases,
  loading = false,
  error = null,
  retrying = false,
  onRetry,
  insertEnabled = false,
  onInsert,
  onRequestDelete,
  onCopy,
  onEdit,
  onCollectCurrent,
  collectEnabled = true,
  collectDisabledReason,
  insertDisabledReason,
  hasUnsavedChanges = false,
  onCreate,
  targetToolbar,
  initialFilter,
  className,
}: PhraseLibraryPanelProps) {
  useLocale();
  const [filter, setFilter] = useState<PhraseFilterState>(() =>
    normalizeFilter({ ...DEFAULT_PHRASE_FILTER, ...(initialFilter ?? {}) }),
  );
  const tags = useMemo(() => collectTags(phrases), [phrases]);
  const visible = useMemo(() => visiblePhrases(phrases, filter), [phrases, filter]);
  const filtered = activeFilterCount(filter) > 0;
  const countText = filtered
    ? at("assets.list.filteredCount", { visible: visible.length, total: phrases.length })
    : at("assets.list.count", { count: phrases.length });

  return (
    <div
      className={["resume-assets-panel", className].filter(Boolean).join(" ")}
      data-resume-assets="library"
    >
      {hasUnsavedChanges ? (
        <div className="resume-assets-dirty-hint" role="status">
          {at("assets.dirty.hint")}
        </div>
      ) : null}
      <div className="resume-assets-head">
        <span className="resume-assets-head-count">{countText}</span>
        <div className="resume-assets-head-actions">
          {onCollectCurrent ? (
            <Tooltip title={collectEnabled ? at("assets.action.collect") : collectDisabledReason}>
              <span className="resume-assets-head-action-wrap">
                <Button
                  size="small"
                  className="resume-assets-head-action"
                  icon={<StarOutlined />}
                  disabled={!collectEnabled || undefined}
                  aria-label={at("assets.action.collectAria")}
                  onClick={onCollectCurrent}
                >
                  {at("assets.action.collect")}
                </Button>
              </span>
            </Tooltip>
          ) : null}
          {onCreate && phrases.length > 0 && !loading && !error ? (
            <Button
              size="small"
              type="primary"
              className="resume-assets-head-action"
              icon={<PlusOutlined />}
              aria-label={at("assets.action.create")}
              onClick={onCreate}
            >
              {at("assets.action.create")}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <ErrorState
          description={error}
          onRetry={onRetry}
          retrying={retrying}
          retryLabel={at("assets.error.retry")}
        />
      ) : loading ? (
        <LoadingBlock tip={at("assets.panel.title")} />
      ) : phrases.length === 0 ? (
        <EmptyState
          description={
            <span>
              {at("assets.empty")}
              <br />
              <span className="resume-assets-empty-hint">{at("assets.empty.hint")}</span>
            </span>
          }
          actionLabel={onCreate ? at("assets.action.create") : undefined}
          onAction={onCreate}
        />
      ) : (
        <>
          <PhraseFilters value={filter} onChange={setFilter} tags={tags} />
          {targetToolbar}
          {visible.length === 0 ? (
            <EmptyState
              inline
              description={at("assets.empty.filtered")}
              actionLabel={at("assets.filter.reset")}
              onAction={() => setFilter(normalizeFilter(null))}
            />
          ) : (
            <div className="resume-assets-list">
              {visible.map((phrase, index) => (
                <PhraseCard
                  key={phrase.id}
                  phrase={phrase}
                  index={index + 1}
                  insertEnabled={insertEnabled}
                  insertDisabledReason={insertDisabledReason}
                  onInsert={onInsert}
                  onRequestDelete={onRequestDelete}
                  onCopy={onCopy}
                  onEdit={onEdit}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
