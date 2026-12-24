// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页（ISSUE-015 · 015-05 编排壳）。
 *
 * 本页只持有：筛选状态、页码、概览/日程两份数据、详情抽屉 / 今日抽屉 / 表单 / 提醒面板的
 * 打开状态，以及状态/快捷编辑/删除撤销 hooks。展示与行内交互全部下沉到 features/tracker/
 * 下的组件（TrackerSummary + TrackerRouteMap / TrackerFilters / TrackerAgenda /
 * TrackerScheduleRow / TrackerDetailDrawer / TrackerTodayDrawer）。
 *
 * 两种范围口径：概览（基础范围：keyword + job_id + hide_collected_jobs，不带 status）；
 * 日程（基础范围 + status + 排序 + 分页）。详见总文档 §2「数据契约及统计口径」。
 */
import { BellOutlined, DownloadOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Dropdown, Modal, Pagination, Space, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getJob } from "../api/jobs";
import { deleteTrack, exportTracks, getTrackOverview, listTracksPage } from "../api/tracker";
import ErrorState from "../components/common/ErrorState";
import PageSkeleton from "../components/common/PageSkeleton";
import TrackerAgenda from "../features/tracker/TrackerAgenda";
import type { ScheduleRowActions } from "../features/tracker/TrackerScheduleRow";
import TrackerDetailDrawer from "../features/tracker/TrackerDetailDrawer";
import TrackerFilters from "../features/tracker/TrackerFilters";
import TrackerRouteMap from "../features/tracker/TrackerRouteMap";
import TrackerSummary from "../features/tracker/TrackerSummary";
import TrackerTodayDrawer from "../features/tracker/TrackerTodayDrawer";
import TrackFormModal from "../features/tracker/TrackFormModal";
import ReminderDeepLinkDetail from "../features/tracker/ReminderDeepLinkDetail";
import ReminderPanel from "../features/tracker/ReminderPanel";
import { useDeleteUndo } from "../features/trash/useDeleteUndo";
import { useApi } from "../hooks/useApi";
import { useToast } from "../hooks/useToast";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import { TRACK_STATUS_LABEL_KEYS } from "../i18n/enum/tracker";
import { parseTrackSort, trackSortParams } from "../features/tracker/trackSort";
import { useTrackQuickEdit } from "../features/tracker/useTrackQuickEdit";
import { useTrackerDeepLink } from "../features/tracker/useTrackerDeepLink";
import { useTrackerTrackFocus } from "../features/tracker/useTrackerTrackFocus";
import { useTrackStatusChange } from "../features/tracker/useTrackStatusChange";
import type { Track, TrackStatus } from "../types";
import { downloadBlob } from "../utils/download";

/** 每页条数：与后端分页端点默认值一致（page_size 1–100）。 */
const TRACK_PAGE_SIZE = 20;

export default function TrackerPage() {
  useLocale();
  const toast = useToast();
  const navigate = useNavigate();

  // 筛选状态：URL 读初值、改动后 replace 写回（模式同 WebFormPage / JobsPage）。
  const [searchParams, setSearchParams] = useSearchParams();
  const { links, clear: clearDeepLink, focusJob } = useTrackerDeepLink();
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [keyword, setKeyword] = useState(searchParams.get("keyword") ?? "");
  const [hideCollected, setHideCollected] = useState(
    searchParams.get("hide_collected_jobs") === "1",
  );
  const [sortState, setSortState] = useState(() =>
    parseTrackSort(searchParams.get("sort"), searchParams.get("order")),
  );
  // 搜索框受控镜像（URL 恢复的关键词回填输入框）。
  const [searchText, setSearchText] = useState(keyword);
  const [prevKeyword, setPrevKeyword] = useState(keyword);
  if (prevKeyword !== keyword) {
    setPrevKeyword(keyword);
    setSearchText(keyword);
  }

  // 弹窗/抽屉状态。
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Track | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderEditId, setReminderEditId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detailOutside, setDetailOutside] = useState(false);
  const [todayOpen, setTodayOpen] = useState(false);

  const jobId = links.jobId;
  const [linkedJobLabel, setLinkedJobLabel] = useState<string | null>(null);

  // 日程列表（服务端分页）。
  const [page, setPage] = useState(1);
  const sortParams = trackSortParams(sortState);
  const { data, loading, error, reload } = useApi(
    () =>
      listTracksPage(
        { status, keyword, jobId: jobId ?? undefined, hideCollectedJobs: hideCollected },
        page,
        TRACK_PAGE_SIZE,
        sortParams.sort,
        sortParams.order,
      ),
    [status, keyword, jobId, hideCollected, page, sortParams.sort, sortParams.order],
    { refetchOnFocus: {} },
  );

  // 顶部概览（基础范围，不带 status）。
  const {
    data: overview,
    loading: overviewLoading,
    error: overviewError,
    reload: reloadOverview,
  } = useApi(
    () =>
      getTrackOverview({
        keyword: keyword.trim() || undefined,
        jobId: jobId ?? undefined,
        hideCollectedJobs: hideCollected,
      }),
    [keyword, jobId, hideCollected],
  );

  // 一次 mutation 后日程与概览并发刷新。
  const reloadAll = useCallback(
    () => Promise.all([reload(), reloadOverview()]),
    [reload, reloadOverview],
  );

  // 筛选条件变化回第 1 页（渲染期守卫式调整）；深链 job_id、隐藏采集、排序都算筛选。
  const filterKey = `${status}|${keyword}|${jobId ?? ""}|${hideCollected}|${sortState.key}|${sortState.order}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  // 筛选/排序/隐藏采集写回 URL（replace）；深链键由 useTrackerDeepLink 管理，这里不碰。
  useEffect(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (status) next.set("status", status);
        else next.delete("status");
        if (keyword) next.set("keyword", keyword);
        else next.delete("keyword");
        if (hideCollected) next.set("hide_collected_jobs", "1");
        else next.delete("hide_collected_jobs");
        if (sortParams.sort) next.set("sort", sortParams.sort);
        else next.delete("sort");
        if (sortParams.order) next.set("order", sortParams.order);
        else next.delete("order");
        return next;
      },
      { replace: true },
    );
  }, [status, keyword, hideCollected, sortParams.sort, sortParams.order, setSearchParams]);

  // 岗位筛选标签名：单取一次；岗位已删除时给一句实话，标签仍可清除。
  useEffect(() => {
    if (jobId === null) {
      setLinkedJobLabel(null);
      return;
    }
    let cancelled = false;
    setLinkedJobLabel(null);
    void getJob(jobId)
      .then((job) => {
        if (cancelled) return;
        setLinkedJobLabel(
          job.title
            ? `${job.title}${job.company ? ` · ${job.company}` : ""}`
            : t("trackerPage.linkedJob.unknownName", { id: jobId }),
        );
      })
      .catch(() => {
        if (!cancelled) setLinkedJobLabel(t("trackerPage.linkedJob.deleted"));
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const totalCount = data?.total ?? 0;
  const itemIds = useMemo(() => items.map((row) => row.id), [items]);

  // 当前页超出总页数（删到空）时自动修正到最后一页。
  useEffect(() => {
    if (totalCount <= 0) return;
    const lastPage = Math.max(1, Math.ceil(totalCount / TRACK_PAGE_SIZE));
    if (page > lastPage) setPage(lastPage);
  }, [totalCount, page]);

  // 翻页后滚动到日程顶部。jsdom 没有 scrollIntoView，类型存在但运行时可能缺失，判一下再调。
  useEffect(() => {
    const node = document.querySelector<HTMLElement>(".agenda");
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "start" });
    }
  }, [page]);

  // `?track=N` 深链：解析 → 收窄岗位 → 到位高亮；不在当前加载集合则开详情 + 外部提示。
  const clearTrackLink = useCallback(() => clearDeepLink("track"), [clearDeepLink]);
  const { highlightedId } = useTrackerTrackFocus({
    trackId: links.trackId,
    loadedIds: itemIds,
    onFilterJob: focusJob,
    onMissing: clearTrackLink,
    onOutside: (track) => {
      setDetailId(track.id);
      setDetailOutside(true);
    },
  });

  const deleteUndo = useDeleteUndo();
  const statusChange = useTrackStatusChange({ onChanged: reloadAll });
  const quickEdit = useTrackQuickEdit({ onChanged: reloadAll });

  const openDetail = useCallback((track: Track) => {
    setDetailId(track.id);
    setDetailOutside(false);
  }, []);

  const openDetailById = useCallback((id: number) => {
    setDetailId(id);
    setDetailOutside(false);
  }, []);

  const closeDetail = useCallback(() => {
    setDetailId(null);
    if (detailOutside) clearDeepLink("track");
    setDetailOutside(false);
  }, [detailOutside, clearDeepLink]);

  const openFormForEdit = useCallback((track: Track) => {
    setDetailId(null);
    setDetailOutside(false);
    setEditing(track);
    setFormOpen(true);
  }, []);

  const remove = useCallback(
    async (track: Track) => {
      try {
        await deleteUndo.run({ type: "track", ids: [track.id] }, () => deleteTrack(track.id), {
          onRestored: () => void reloadAll(),
        });
        await reloadAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("trackerPage.error.deleteFailed"));
      }
    },
    [deleteUndo, reloadAll, toast],
  );

  const doExport = useCallback(
    async (format: "csv" | "json") => {
      try {
        const { blob, filename } = await exportTracks(format, {
          status,
          keyword,
          jobId: jobId ?? undefined,
          hideCollectedJobs: hideCollected,
        });
        downloadBlob(blob, filename);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("trackerPage.error.exportFailed"));
      }
    },
    [status, keyword, jobId, hideCollected, toast],
  );

  const openJob = useCallback(
    (jobIdValue: number) => {
      navigate(`/jobs?job_id=${jobIdValue}`);
    },
    [navigate],
  );

  const rowActions: ScheduleRowActions = {
    onOpenDetail: openDetail,
    onEdit: openFormForEdit,
    onDelete: remove,
    onOpenJob: openJob,
    onStatusChange: (track: Track, next: TrackStatus) => void statusChange.change(track, next),
    onQuickEditSave: quickEdit.save,
    statusPendingId: statusChange.pendingId,
    quickSavingId: quickEdit.savingId,
    highlightedId,
  };

  const scoped = Boolean(keyword.trim()) || jobId !== null || hideCollected;
  const reminderModalOpen = reminderOpen || links.panel || links.createReminder;
  const closeReminders = useCallback(() => {
    setReminderOpen(false);
    setReminderEditId(null);
    clearDeepLink("reminder", "reminders", "create_reminder");
  }, [clearDeepLink]);

  return (
    <div className="tracker-page">
      <div className="tracker-page-head">
        <Space orientation="vertical" size={0}>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t("trackerPage.title")}
          </Typography.Title>
          <Typography.Text type="secondary">{t("trackerPage.subtitle")}</Typography.Text>
        </Space>
        <Space>
          <Button icon={<BellOutlined />} onClick={() => setReminderOpen(true)}>
            {t("trackerPage.action.reminders")}
          </Button>
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "csv", label: t("trackerPage.export.csv") },
                { key: "json", label: t("trackerPage.export.json") },
              ],
              onClick: ({ key }) => void doExport(key as "csv" | "json"),
            }}
            disabled={totalCount === 0}
          >
            <Button icon={<DownloadOutlined />}>{t("trackerPage.action.export")}</Button>
          </Dropdown>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            {t("trackerPage.action.create")}
          </Button>
        </Space>
      </div>

      <TrackerSummary
        overview={overview}
        loading={overviewLoading}
        error={overviewError}
        route={
          <TrackerRouteMap
            overview={overview}
            status={status}
            scoped={scoped}
            onSelectStatus={(next) => setStatus(next)}
            onOpenDetail={(sample) => openDetailById(sample.id)}
            onOpenToday={() => setTodayOpen(true)}
            onShowAllToday={() => setTodayOpen(true)}
          />
        }
      />

      <TrackerFilters
        status={status}
        onStatusChange={setStatus}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        onSearch={(value) => {
          setSearchText(value);
          setKeyword(value);
        }}
        jobLabel={jobId !== null ? (linkedJobLabel ?? "…") : null}
        onClearJob={() => clearDeepLink("job_id")}
        hideCollectedJobs={hideCollected}
        onHideCollectedJobsChange={setHideCollected}
        sortState={sortState}
        onSortChange={setSortState}
      />

      {loading && <PageSkeleton rows={6} />}
      {error && <ErrorState description={error} onRetry={() => void reload()} />}

      {!error && (
        <>
          <TrackerAgenda
            items={items}
            totalCount={totalCount}
            statusFilter={status as TrackStatus | ""}
            statusFilterLabel={
              status ? t(TRACK_STATUS_LABEL_KEYS[status as TrackStatus]) : undefined
            }
            onClearStatus={() => setStatus("")}
            actions={rowActions}
          />

          <div className="tracker-pagination">
            <Pagination
              current={page}
              pageSize={TRACK_PAGE_SIZE}
              total={totalCount}
              onChange={setPage}
              hideOnSinglePage
              showSizeChanger={false}
              showTotal={(count) => t("trackerPage.pagination.total", { count })}
            />
          </div>
        </>
      )}

      <TrackFormModal
        open={formOpen}
        track={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={() => void reloadAll()}
      />

      <TrackerDetailDrawer
        trackId={detailId}
        onClose={closeDetail}
        onEdit={openFormForEdit}
        onOpenJob={openJob}
        onStatusChange={(track, next) => statusChange.change(track, next)}
        statusPending={statusChange.pendingId !== null}
        onQuickEditSave={quickEdit.save}
        quickSavingId={quickEdit.savingId}
        linkedOutside={detailOutside}
      />

      <TrackerTodayDrawer
        open={todayOpen}
        onClose={() => setTodayOpen(false)}
        filters={{ keyword: keyword.trim() || undefined, jobId, hideCollectedJobs: hideCollected }}
        onOpenTrack={openDetailById}
      />

      {/* 提醒面板（保留既有行为）：深链详情在页面级处理，面板只在主动打开时出现。 */}
      <Modal
        title={t("trackerPage.modal.reminderTitle")}
        open={reminderModalOpen}
        onCancel={closeReminders}
        footer={null}
        width={720}
      >
        <ReminderPanel
          initialEditId={reminderEditId}
          onInitialEditDone={() => setReminderEditId(null)}
          initialCreate={links.createReminder}
          onInitialCreateDone={() => {
            setReminderOpen(true);
            clearDeepLink("create_reminder");
          }}
        />
      </Modal>

      {links.reminderId !== null && (
        <ReminderDeepLinkDetail
          reminderId={links.reminderId}
          onClose={() => clearDeepLink("reminder")}
          onEdit={(id) => {
            clearDeepLink("reminder");
            setReminderEditId(id);
            setReminderOpen(true);
          }}
          onViewAll={() => {
            clearDeepLink("reminder");
            setReminderOpen(true);
          }}
        />
      )}
    </div>
  );
}
