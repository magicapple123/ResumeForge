// SPDX-License-Identifier: Apache-2.0
/** Browser tracker page: applications + reminders, deep links and modal orchestration. */
import { BellOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Tabs } from "antd";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import ConfirmDeleteModal from "./ConfirmDeleteModal";
import ReminderFormModal from "./ReminderFormModal";
import TrackFormModal from "./TrackFormModal";
import TrackHistoryDrawer from "./TrackHistoryDrawer";
import TrackerRemindersPane from "./TrackerRemindersPane";
import TrackerTracksPane from "./TrackerTracksPane";
import { useTrackerController } from "./useTrackerController";
import "./tracker.css";

export default function TrackerPage() {
  const { t } = useI18n();
  const c = useTrackerController();

  return (
    <div className="bp-page bp-tracker-page" data-testid="tracker-page">
      <PageHeader
        title={t("browserTracker.page.title")}
        description={t("browserTracker.page.description")}
        extra={
          <>
            <Button
              type="primary"
              size="large"
              className="bp-touch-target"
              icon={<PlusOutlined />}
              onClick={c.openCreateTrack}
              disabled={c.loadState !== "ready" || undefined}
              data-testid="tracker-add-track"
            >
              {t("browserTracker.action.addTrack")}
            </Button>
            <Button
              size="large"
              className="bp-touch-target"
              icon={<BellOutlined />}
              onClick={c.openCreateReminder}
              disabled={c.loadState !== "ready" || undefined}
              data-testid="tracker-add-reminder"
            >
              {t("browserTracker.action.addReminder")}
            </Button>
          </>
        }
      />

      {c.notice ? (
        <div data-testid="tracker-notice">
          <Alert
            type="warning"
            showIcon
            title={t(c.notice.key)}
            closable={{ onClose: c.dismissNotice }}
          />
        </div>
      ) : null}

      {c.refreshError ? (
        <div data-testid="tracker-refresh-error">
          <Alert
            type="error"
            showIcon
            title={errorText(t, c.refreshError)}
            action={
              <Button
                size="small"
                className="bp-touch-target"
                onClick={() => void c.refresh()}
                data-testid="tracker-refresh-retry"
              >
                {t("browserCommon.common.retry")}
              </Button>
            }
          />
        </div>
      ) : null}

      {c.loadState === "loading" ? (
        <LoadingBlock tip={t("browserCommon.common.loading")} minHeight={240} />
      ) : null}

      {c.loadState === "error" ? (
        <div data-testid="tracker-error">
          <ErrorState
            description={
              <>
                <span>{t("browserTracker.error.load")}</span>
                <br />
                <span>{errorText(t, c.loadError)}</span>
              </>
            }
            onRetry={c.retry}
            retryLabel={t("browserCommon.common.retry")}
          />
        </div>
      ) : null}

      {c.loadState === "ready" && c.data ? (
        <section aria-label={t("browserTracker.page.tabsAria")}>
          <Tabs
            className="bp-tracker-tabs"
            activeKey={c.activeTab}
            onChange={c.handleTabChange}
            items={[
              {
                key: "tracks",
                label: (
                  <span data-testid="tracker-tab-tracks">{t("browserTracker.page.tabTracks")}</span>
                ),
                children: (
                  <TrackerTracksPane
                    allTracks={c.data.tracks}
                    visibleTracks={c.filteredTracks}
                    now={c.now}
                    query={c.query}
                    statusFilter={c.statusFilter}
                    jobFilterId={c.jobFilterId}
                    jobFilterLabel={c.jobFilterLabel}
                    jobsById={c.jobsById}
                    resumesById={c.resumesById}
                    statusBusyId={c.statusBusyId}
                    onQueryChange={c.handleQueryChange}
                    onStatusChange={c.handleStatusChange}
                    onClearFilters={c.handleClearFilters}
                    onClearJobFilter={c.handleClearJobFilter}
                    onAdd={c.openCreateTrack}
                    onEdit={c.openEditTrack}
                    onDelete={c.requestDeleteTrack}
                    onHistory={c.openHistory}
                    onQuickStatus={(track, next) => void c.handleQuickStatus(track, next)}
                  />
                ),
              },
              {
                key: "reminders",
                label: (
                  <span data-testid="tracker-tab-reminders">
                    {t("browserTracker.page.tabReminders")}
                  </span>
                ),
                children: (
                  <TrackerRemindersPane
                    allReminders={c.data.reminders}
                    visibleReminders={c.visibleReminders}
                    now={c.now}
                    filter={c.reminderFilter}
                    tracksById={c.tracksById}
                    jobsById={c.jobsById}
                    resumesById={c.resumesById}
                    busyId={c.reminderBusyId}
                    onFilterChange={c.setReminderFilter}
                    onAdd={c.openCreateReminder}
                    onEdit={c.openEditReminder}
                    onDelete={c.requestDeleteReminder}
                    onComplete={(reminder) => void c.handleCompleteReminder(reminder)}
                    onReopen={(reminder) => void c.handleReopenReminder(reminder)}
                  />
                ),
              },
            ]}
          />
        </section>
      ) : null}

      {c.trackModal ? (
        <TrackFormModal
          key={c.trackModal.mode === "edit" ? `edit-${c.trackModal.track.id}` : "create"}
          track={c.trackModal.mode === "edit" ? c.trackModal.track : null}
          jobs={c.data?.jobs ?? []}
          resumes={c.data?.resumes ?? []}
          onClose={c.closeTrackModal}
          onSave={c.handleSaveTrack}
          onEditExisting={c.editExistingTrack}
        />
      ) : null}

      {c.reminderModal ? (
        <ReminderFormModal
          key={c.reminderModal.mode === "edit" ? `edit-${c.reminderModal.reminder.id}` : "create"}
          reminder={c.reminderModal.mode === "edit" ? c.reminderModal.reminder : null}
          tracks={c.data?.tracks ?? []}
          jobs={c.data?.jobs ?? []}
          resumes={c.data?.resumes ?? []}
          onClose={c.closeReminderModal}
          onSave={c.handleSaveReminder}
        />
      ) : null}

      <TrackHistoryDrawer
        open={c.historyTrack !== null}
        track={c.historyTrack}
        jobsById={c.jobsById}
        resumesById={c.resumesById}
        events={c.historyEvents}
        linkedReminders={c.historyLinkedReminders}
        loading={c.historyLoading}
        error={c.historyError}
        now={c.now}
        onRetry={c.retryHistory}
        onClose={c.closeHistory}
      />

      {c.deleteTarget ? (
        <ConfirmDeleteModal
          open
          title={
            c.reminderDelete
              ? t("browserTracker.confirm.deleteReminderTitle")
              : t("browserTracker.confirm.deleteTrackTitle")
          }
          body={
            c.reminderDelete
              ? t("browserTracker.confirm.deleteReminderBody")
              : t("browserTracker.confirm.deleteTrackBody")
          }
          details={
            c.linkedReminderCount > 0
              ? t("browserTracker.confirm.linkedReminders", { count: c.linkedReminderCount })
              : undefined
          }
          hint={t("browserTracker.confirm.deleteHint")}
          confirmLabel={
            c.reminderDelete
              ? t("browserTracker.action.deleteReminder")
              : t("browserTracker.action.deleteTrack")
          }
          cancelLabel={t("browserCommon.common.cancel")}
          deleting={c.deleting}
          errorMessage={c.deleteError ? errorText(t, c.deleteError) : null}
          contentTestId={
            c.reminderDelete ? "reminder-delete-confirm-modal" : "track-delete-confirm-modal"
          }
          confirmTestId={
            c.reminderDelete ? "reminder-delete-confirm-button" : "track-delete-confirm-button"
          }
          cancelTestId={
            c.reminderDelete ? "reminder-delete-cancel-button" : "track-delete-cancel-button"
          }
          onCancel={c.closeDeleteConfirm}
          onConfirm={() => void c.confirmDelete()}
        />
      ) : null}
    </div>
  );
}
