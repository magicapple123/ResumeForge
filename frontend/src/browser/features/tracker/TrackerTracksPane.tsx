// SPDX-License-Identifier: Apache-2.0
/** Applications tab: summary, search/status filters, empty states and the card list. */
import { FunnelPlotOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Input, Select, Tag } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { useI18n } from "../../../i18n/i18nContext";
import { TRACK_STATUSES, type TrackStatus } from "../../../types/tracker";
import TrackCard from "./TrackCard";
import TrackerStats from "./TrackerStats";
import { TRACK_STATUS_LABEL_KEYS } from "./trackerCopy";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import { summarizeTracks } from "./trackerUtils";

interface Props {
  allTracks: TrackRow[];
  visibleTracks: TrackRow[];
  now: Date;
  query: string;
  statusFilter: TrackStatus | "all";
  jobFilterId: number | null;
  jobFilterLabel: string | null;
  jobsById: ReadonlyMap<number, JobOption>;
  resumesById: ReadonlyMap<number, ResumeOption>;
  statusBusyId: number | null;
  onQueryChange: (value: string) => void;
  onStatusChange: (value: TrackStatus | "all") => void;
  onClearFilters: () => void;
  onClearJobFilter: () => void;
  onAdd: () => void;
  onEdit: (track: TrackRow) => void;
  onDelete: (track: TrackRow) => void;
  onHistory: (track: TrackRow) => void;
  onQuickStatus: (track: TrackRow, next: TrackStatus) => void;
}

export default function TrackerTracksPane({
  allTracks,
  visibleTracks,
  now,
  query,
  statusFilter,
  jobFilterId,
  jobFilterLabel,
  jobsById,
  resumesById,
  statusBusyId,
  onQueryChange,
  onStatusChange,
  onClearFilters,
  onClearJobFilter,
  onAdd,
  onEdit,
  onDelete,
  onHistory,
  onQuickStatus,
}: Props) {
  const { t } = useI18n();
  const summary = summarizeTracks(allTracks, now);
  const hasFilters = query.trim() !== "" || statusFilter !== "all" || jobFilterId !== null;
  const statusOptions = TRACK_STATUSES.map((status) => ({
    value: status,
    label: t(TRACK_STATUS_LABEL_KEYS[status]),
  }));
  const jobChipText =
    jobFilterId === null
      ? ""
      : t("browserTracker.page.jobFilterChip", {
          job: jobFilterLabel ?? t("browserTracker.option.jobFallback", { id: jobFilterId }),
        });

  return (
    <section className="bp-tracker-pane" aria-label={t("browserTracker.page.tabTracks")}>
      <TrackerStats
        testId="tracker-summary-tracks"
        ariaLabel={t("browserTracker.summary.tracksAria")}
        items={[
          {
            key: "total",
            label: t("browserTracker.summary.total"),
            value: summary.total,
            testId: "tracker-stat-total",
          },
          {
            key: "active",
            label: t("browserTracker.summary.active"),
            value: summary.active,
            testId: "tracker-stat-active",
          },
          {
            key: "month",
            label: t("browserTracker.summary.month"),
            value: summary.month,
            testId: "tracker-stat-month",
          },
          {
            key: "offer",
            label: t("browserTracker.summary.offer"),
            value: summary.offer,
            tone: "success",
            testId: "tracker-stat-offer",
          },
          {
            key: "closed",
            label: t("browserTracker.summary.closed"),
            value: summary.closed,
            tone: "danger",
            testId: "tracker-stat-closed",
          },
        ]}
      />

      <div className="bp-tracker-toolbar">
        <Select
          className="bp-tracker-filter-select"
          allowClear
          value={statusFilter === "all" ? undefined : statusFilter}
          options={statusOptions}
          placeholder={t("browserTracker.filter.allStatuses")}
          aria-label={t("browserTracker.filter.statusAria")}
          onChange={(value) => onStatusChange((value as TrackStatus | undefined) ?? "all")}
          data-testid="tracker-filter-status"
        />
        <Input
          className="bp-tracker-search"
          allowClear
          prefix={<SearchOutlined aria-hidden="true" />}
          placeholder={t("browserTracker.filter.searchPlaceholder")}
          aria-label={t("browserTracker.filter.searchAria")}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          data-testid="tracker-search"
        />
        {jobFilterId !== null ? (
          <span className="bp-tracker-job-filter">
            <Tag
              color="blue"
              icon={<FunnelPlotOutlined aria-hidden="true" />}
              className="bp-tracker-job-chip"
              data-testid="tracker-job-filter-chip"
            >
              {jobChipText}
            </Tag>
            <Button
              className="bp-touch-target"
              onClick={onClearJobFilter}
              data-testid="tracker-clear-job-filter"
            >
              {t("browserTracker.page.clearJobFilter")}
            </Button>
          </span>
        ) : null}
        {hasFilters ? (
          <Button
            className="bp-touch-target"
            onClick={onClearFilters}
            data-testid="tracker-clear-filters"
          >
            {t("browserTracker.action.clearFilters")}
          </Button>
        ) : null}
        <span className="bp-muted bp-tracker-count" data-testid="tracker-track-count">
          {t("browserTracker.filter.resultCount", { count: visibleTracks.length })}
        </span>
      </div>

      {visibleTracks.length === 0 ? (
        hasFilters ? (
          <EmptyState description={t("browserTracker.empty.tracksFiltered")}>
            <Button
              className="bp-touch-target"
              onClick={onClearFilters}
              data-testid="tracker-empty-clear-filters"
            >
              {t("browserTracker.action.clearFilters")}
            </Button>
          </EmptyState>
        ) : (
          <EmptyState description={t("browserTracker.empty.tracks")}>
            <Button
              type="primary"
              className="bp-touch-target"
              onClick={onAdd}
              data-testid="tracker-empty-add-track"
            >
              {t("browserTracker.action.addTrack")}
            </Button>
          </EmptyState>
        )
      ) : (
        <div
          className="bp-tracker-list"
          role="list"
          aria-label={t("browserTracker.list.tracksAria")}
          data-testid="tracker-track-list"
        >
          {visibleTracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              now={now}
              job={track.job_id !== null ? jobsById.get(track.job_id) : undefined}
              resume={track.resume_id !== null ? resumesById.get(track.resume_id) : undefined}
              statusBusy={statusBusyId === track.id}
              onEdit={onEdit}
              onDelete={onDelete}
              onHistory={onHistory}
              onQuickStatus={onQuickStatus}
            />
          ))}
        </div>
      )}
    </section>
  );
}
