// SPDX-License-Identifier: Apache-2.0
/**
 * 今日待办抽屉（015-05）：`/tracker/today` 分页（12 条/页）。
 *
 * 口径与概览一致（基础范围：keyword + job_id + hide_collected_jobs，忽略当前 status 筛选）。
 * 点一条 → 宿主打开对应进度详情；抽屉本身不做编辑。
 */
import { useEffect, useState } from "react";
import { Drawer, List, Pagination, Typography } from "antd";
import { listTodayTracks } from "../../api/tracker";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { useApi } from "../../hooks/useApi";
import type { TrackSampleOut } from "../../types";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";

/** 每页条数：与后端 `/today` 默认页大小一致（1–100）。 */
const TODAY_PAGE_SIZE = 12;

interface TodayFilters {
  keyword?: string;
  jobId?: number | null;
  hideCollectedJobs?: boolean;
}

interface TrackerTodayDrawerProps {
  open: boolean;
  onClose: () => void;
  /** 基础范围筛选（与页面共用）。 */
  filters: TodayFilters;
  /** 点一条：宿主打开该进度的详情。 */
  onOpenTrack: (id: number) => void;
}

/** 元信息只留「月-日」：`2026-10-15` → `10-15`。 */
function shortDate(dateText: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(dateText) ? dateText.slice(5) : dateText;
}

export default function TrackerTodayDrawer({
  open,
  onClose,
  filters,
  onOpenTrack,
}: TrackerTodayDrawerProps) {
  useLocale();
  const [page, setPage] = useState(1);
  const { keyword, jobId, hideCollectedJobs } = filters;

  // 基础范围变化时回到第 1 页（与日程分页同一口径）；已是 1 时函数式更新不产生新状态。
  useEffect(() => {
    setPage((current) => (current === 1 ? current : 1));
  }, [keyword, jobId, hideCollectedJobs]);

  const { data, loading, error, reload } = useApi(
    () => listTodayTracks({ keyword, jobId, hideCollectedJobs }, page, TODAY_PAGE_SIZE),
    [keyword, jobId, hideCollectedJobs, page],
    { enabled: open },
  );

  const items: TrackSampleOut[] = data?.items ?? [];
  const total = data?.total ?? 0;

  return (
    <Drawer
      title={t("trackerPage.today.title")}
      placement="right"
      size={420}
      open={open}
      onClose={onClose}
      destroyOnHidden
    >
      {error ? (
        <ErrorState description={error} onRetry={() => void reload()} />
      ) : !loading && items.length === 0 ? (
        <EmptyState inline description={t("trackerPage.today.empty")} />
      ) : (
        <>
          <List
            loading={loading}
            dataSource={items}
            className="tracker-today-list"
            renderItem={(item: TrackSampleOut) => (
              <List.Item
                key={item.id}
                className="tracker-today-item"
                role="button"
                tabIndex={0}
                onClick={() => onOpenTrack(item.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpenTrack(item.id);
                  }
                }}
              >
                <List.Item.Meta
                  title={
                    <Typography.Text strong>
                      {item.company || item.title || t("trackerUi.card.fallbackName")}
                    </Typography.Text>
                  }
                  description={
                    item.title || item.next_action ? (
                      [item.title, item.next_action].filter(Boolean).join(" · ")
                    ) : (
                      <Typography.Text type="secondary">
                        {t("trackerUi.card.emptyNextAction")}
                      </Typography.Text>
                    )
                  }
                />
                {item.next_action_date && (
                  <Typography.Text type="secondary">
                    {shortDate(item.next_action_date)}
                  </Typography.Text>
                )}
              </List.Item>
            )}
          />
          {total > TODAY_PAGE_SIZE && (
            <Pagination
              current={page}
              pageSize={TODAY_PAGE_SIZE}
              total={total}
              onChange={setPage}
              hideOnSinglePage
              showSizeChanger={false}
              showTotal={(count) => t("trackerPage.today.count", { count })}
            />
          )}
        </>
      )}
    </Drawer>
  );
}
