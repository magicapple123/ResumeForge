// SPDX-License-Identifier: Apache-2.0
/** Reminders tab: summary, in-app-only hint, state filter, empty states and cards. */
import { PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Segmented } from "antd";
import type { ReactNode } from "react";
import EmptyState from "../../../components/common/EmptyState";
import { useI18n } from "../../../i18n/i18nContext";
import ReminderCard from "./ReminderCard";
import TrackerStats from "./TrackerStats";
import type { ReminderRow } from "./reminderRepository";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import { summarizeReminders, type ReminderFilter } from "./trackerUtils";

interface Props {
  allReminders: ReminderRow[];
  visibleReminders: ReminderRow[];
  now: Date;
  filter: ReminderFilter;
  tracksById: ReadonlyMap<number, TrackRow>;
  jobsById: ReadonlyMap<number, JobOption>;
  resumesById: ReadonlyMap<number, ResumeOption>;
  busyId: number | null;
  onFilterChange: (filter: ReminderFilter) => void;
  onAdd: () => void;
  onEdit: (reminder: ReminderRow) => void;
  onDelete: (reminder: ReminderRow) => void;
  onComplete: (reminder: ReminderRow) => void;
  onReopen: (reminder: ReminderRow) => void;
}

export default function TrackerRemindersPane({
  allReminders,
  visibleReminders,
  now,
  filter,
  tracksById,
  jobsById,
  resumesById,
  busyId,
  onFilterChange,
  onAdd,
  onEdit,
  onDelete,
  onComplete,
  onReopen,
}: Props) {
  const { t } = useI18n();
  const summary = summarizeReminders(allReminders, now);
  const filterOptions: { value: ReminderFilter; label: ReactNode }[] = [
    {
      value: "all",
      label: (
        <span data-testid="reminder-filter-all">{t("browserTracker.reminders.filter.all")}</span>
      ),
    },
    {
      value: "active",
      label: (
        <span data-testid="reminder-filter-active">
          {t("browserTracker.reminders.filter.active")}
        </span>
      ),
    },
    {
      value: "completed",
      label: (
        <span data-testid="reminder-filter-completed">
          {t("browserTracker.reminders.filter.completed")}
        </span>
      ),
    },
  ];

  return (
    <section className="bp-tracker-pane" aria-label={t("browserTracker.page.tabReminders")}>
      <TrackerStats
        testId="tracker-summary-reminders"
        ariaLabel={t("browserTracker.summary.remindersAria")}
        items={[
          {
            key: "open",
            label: t("browserTracker.summary.remindersOpen"),
            value: summary.open,
            testId: "tracker-stat-reminders-open",
          },
          {
            key: "overdue",
            label: t("browserTracker.summary.overdue"),
            value: summary.overdue,
            tone: summary.overdue > 0 ? "danger" : undefined,
            testId: "tracker-stat-overdue",
          },
          {
            key: "soon",
            label: t("browserTracker.summary.soon"),
            value: summary.soon,
            testId: "tracker-stat-soon",
          },
          {
            key: "completed",
            label: t("browserTracker.summary.completed"),
            value: summary.completed,
            tone: "success",
            testId: "tracker-stat-completed",
          },
        ]}
      />

      <div className="bp-tracker-alerts">
        <Alert
          type="info"
          showIcon
          title={t("browserTracker.reminders.inAppHint")}
          data-testid="tracker-reminder-hint"
        />
        {summary.overdue > 0 ? (
          <div data-testid="tracker-overdue-notice">
            <Alert
              type="warning"
              showIcon
              title={t("browserTracker.reminders.overdueNotice", { count: summary.overdue })}
            />
          </div>
        ) : null}
      </div>

      <div className="bp-tracker-toolbar">
        <div role="group" aria-label={t("browserTracker.reminders.filterAria")}>
          <Segmented
            size="large"
            value={filter}
            options={filterOptions}
            onChange={(value) => onFilterChange(value as ReminderFilter)}
          />
        </div>
        <span className="bp-muted bp-tracker-count" data-testid="tracker-reminder-count">
          {t("browserTracker.reminders.count", { count: visibleReminders.length })}
        </span>
        <span className="bp-toolbar-spacer" />
        <Button
          type="primary"
          size="large"
          className="bp-touch-target"
          icon={<PlusOutlined />}
          onClick={onAdd}
          data-testid="reminder-add-button"
        >
          {t("browserTracker.action.addReminder")}
        </Button>
      </div>

      {visibleReminders.length === 0 ? (
        allReminders.length === 0 ? (
          <EmptyState description={t("browserTracker.empty.reminders")}>
            <Button
              type="primary"
              className="bp-touch-target"
              onClick={onAdd}
              data-testid="reminder-empty-add"
            >
              {t("browserTracker.action.addReminder")}
            </Button>
          </EmptyState>
        ) : (
          <EmptyState description={t("browserTracker.empty.remindersFiltered")}>
            <Button
              className="bp-touch-target"
              onClick={() => onFilterChange("all")}
              data-testid="reminder-empty-reset-filter"
            >
              {t("browserTracker.reminders.showAll")}
            </Button>
          </EmptyState>
        )
      ) : (
        <div
          className="bp-tracker-list"
          role="list"
          aria-label={t("browserTracker.list.remindersAria")}
          data-testid="tracker-reminder-list"
        >
          {visibleReminders.map((reminder) => (
            <ReminderCard
              key={reminder.id}
              reminder={reminder}
              now={now}
              track={reminder.track_id !== null ? tracksById.get(reminder.track_id) : undefined}
              job={reminder.job_id !== null ? jobsById.get(reminder.job_id) : undefined}
              resume={reminder.resume_id !== null ? resumesById.get(reminder.resume_id) : undefined}
              busy={busyId === reminder.id}
              onEdit={onEdit}
              onDelete={onDelete}
              onComplete={onComplete}
              onReopen={onReopen}
            />
          ))}
        </div>
      )}
    </section>
  );
}
