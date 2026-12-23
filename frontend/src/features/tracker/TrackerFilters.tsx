// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度筛选条（015-05）：状态下拉、搜索、岗位筛选标签、采集开关、排序。
 *
 * 纯展示 + 回调：筛选状态在页面层（与 URL / filterKey / 分页共用），本组件只负责把
 * 控件摆出来并把变更交回宿主。排序下拉复用既有 `TrackerSortMenu`。
 */
import { CloseOutlined, FunnelPlotOutlined } from "@ant-design/icons";
import { Button, Checkbox, Input, Select, Space, Tag } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { TRACK_STATUSES } from "../../types";
import type { TrackSortState } from "./trackSort";
import TrackerSortMenu from "./TrackerSortMenu";

interface TrackerFiltersProps {
  status: string;
  onStatusChange: (next: string) => void;
  /** 搜索框受控镜像（URL 恢复的关键词回填输入框）。 */
  searchText: string;
  onSearchTextChange: (text: string) => void;
  onSearch: (text: string) => void;
  /** 岗位筛选标签文案；`null` = 没有岗位筛选。 */
  jobLabel: string | null;
  onClearJob: () => void;
  /** 隐藏投递台采集的岗位（ISSUE-001）。 */
  hideCollectedJobs: boolean;
  onHideCollectedJobsChange: (next: boolean) => void;
  sortState: TrackSortState;
  onSortChange: (next: TrackSortState) => void;
}

export default function TrackerFilters({
  status,
  onStatusChange,
  searchText,
  onSearchTextChange,
  onSearch,
  jobLabel,
  onClearJob,
  hideCollectedJobs,
  onHideCollectedJobsChange,
  sortState,
  onSortChange,
}: TrackerFiltersProps) {
  useLocale();
  return (
    <Space size={16} wrap className="tracker-filters rf-filter-bar">
      <Select
        aria-label={t("trackerPage.filter.statusAria")}
        value={status}
        onChange={onStatusChange}
        style={{ width: 160 }}
        options={[
          { value: "", label: t("trackerPage.filter.allStatuses") },
          ...TRACK_STATUSES.map((value) => ({
            value,
            label: t(TRACK_STATUS_LABEL_KEYS[value]),
          })),
        ]}
      />
      <Input.Search
        allowClear
        placeholder={t("trackerPage.filter.searchPlaceholder")}
        style={{ width: 280 }}
        value={searchText}
        onChange={(event) => {
          const value = event.target.value;
          onSearchTextChange(value);
          if (value === "" && searchText !== "") onSearch("");
        }}
        onSearch={onSearch}
      />
      {jobLabel !== null && (
        <Tag
          color="blue"
          icon={<FunnelPlotOutlined />}
          style={{ marginInlineEnd: 0 }}
          className="tracker-job-filter-tag"
        >
          {t("trackerPage.linkedJob.prefix", { label: jobLabel ?? "…" })}
          <Button
            type="text"
            size="small"
            aria-label={t("trackerPage.action.clearJobFilter")}
            icon={<CloseOutlined />}
            onClick={onClearJob}
          />
        </Tag>
      )}
      <Checkbox
        checked={hideCollectedJobs}
        onChange={(event) => onHideCollectedJobsChange(event.target.checked)}
      >
        {t("trackerPage.filter.hideCollectedJobs")}
      </Checkbox>
      {/* 排序贴右端（R13）：状态筛选不动，排序是**新增**的一格。 */}
      <TrackerSortMenu value={sortState} onChange={onSortChange} />
    </Space>
  );
}
