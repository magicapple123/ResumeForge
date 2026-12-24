// SPDX-License-Identifier: Apache-2.0
/**
 * 进度详情抽屉（015-05）：`GET /tracker/{id}` 单条全字段 + 状态/编辑出口。
 *
 * 对齐定稿原型：公司标题 + 无边框状态菜单（阶段色圆点）、岗位链接 + 查看关联岗位、
 * 「下一步」强调块（可就地快捷编辑）、关键日期轴、阶段说明（可快捷编辑）、使用的简历/
 * 最近跟进/关联链接、备注、依据。宿主注入的编辑/状态回调仍走既有成熟实现；快捷编辑
 * 复用行内 `TrackQuickEditTrigger`，保存后重拉本抽屉数据。
 */
import { CheckOutlined, DownOutlined, EditOutlined, LinkOutlined } from "@ant-design/icons";
import { Button, Drawer, Dropdown, Typography } from "antd";
import type { MenuProps } from "antd";
import { useMemo, useState } from "react";
import { getTrack } from "../../api/tracker";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { useApi } from "../../hooks/useApi";
import type { Track, TrackStatus } from "../../types";
import { FUNNEL_STATUSES } from "../../types";
import { safeExternalUrl } from "../../utils/externalUrl";
import { formatServerTime } from "../../utils/serverTime";
import { daysOverdue, todayStamp } from "./trackDates";
import { diffDays, formatShort } from "./trackTimeline";
import { TrackQuickEditTrigger } from "./TrackQuickEditCard";
import type { QuickEditBinding, QuickFocusField } from "./TrackQuickEditCard";
import type { QuickSaveResult, TrackQuickFields } from "./useTrackQuickEdit";

/**
 * 简历名（与 `TrackCard` 同一口径）：`resume_title` 优先，外部/历史标注按关联字段判，
 * 不按标题猜。
 */
function resumeLabel(track: Track): string {
  const title = track.resume_title || `#${track.resume_id ?? track.external_resume_id ?? ""}`;
  const kind = track.external_resume_id != null ? t("trackerUi.card.resumeExternal") : "";
  const linked = Boolean(track.resume_id || track.external_resume_id);
  const historical = linked ? "" : t("trackerUi.card.resumeHistorical");
  return `${title}${kind}${historical}`;
}

function nextDateLabel(stamp: string): { text: string; cls: string } {
  const diff = diffDays(stamp, todayStamp());
  if (diff === null) return { text: stamp, cls: "" };
  if (diff === 0) return { text: t("trackerPage.row.today"), cls: " is-due" };
  if (diff === 1) return { text: t("trackerPage.row.tomorrow"), cls: "" };
  if (diff === -1) return { text: t("trackerPage.row.yesterday"), cls: " is-overdue" };
  return { text: formatShort(stamp), cls: diff < 0 ? " is-overdue" : "" };
}

interface TrackerDetailDrawerProps {
  /** 打开哪一条；`null` = 抽屉关闭。 */
  trackId: number | null;
  onClose: () => void;
  /** 转整份编辑：宿主先关抽屉再开表单。 */
  onEdit: (track: Track) => void;
  /** 跳关联岗位（`/jobs?job_id=N`）。 */
  onOpenJob: (jobId: number) => void;
  /** 就地改状态；不传则状态只展示。 */
  onStatusChange?: (track: Track, next: TrackStatus) => void | Promise<void>;
  /** 状态提交中：下拉项置灰。 */
  statusPending?: boolean;
  /** 记录不在当前日程中（`?track=N` 外部深链）：提示条如实说明。 */
  linkedOutside?: boolean;
  /** 快捷编辑保存（下一步 / 截止日期 / 阶段说明）；不传则抽屉内只读。 */
  onQuickEditSave?: (track: Track, fields: TrackQuickFields) => Promise<QuickSaveResult>;
  /** 正在快捷编辑保存的行 id。 */
  quickSavingId?: number | null;
}

export default function TrackerDetailDrawer({
  trackId,
  onClose,
  onEdit,
  onOpenJob,
  onStatusChange,
  statusPending = false,
  linkedOutside = false,
  onQuickEditSave,
  quickSavingId = null,
}: TrackerDetailDrawerProps) {
  useLocale();
  const [quickFocus, setQuickFocus] = useState<QuickFocusField | null>(null);
  const { data, loading, error, reload } = useApi(
    () => (trackId === null ? Promise.reject(new Error()) : getTrack(trackId)),
    [trackId],
    { enabled: trackId !== null },
  );

  const track = data;
  const displayName = track?.company || track?.title || t("trackerUi.card.fallbackName");

  const quick: QuickEditBinding = {
    enabled: Boolean(onQuickEditSave),
    focus: quickFocus,
    setFocus: setQuickFocus,
    saving: Boolean(track && quickSavingId === track.id),
    save: onQuickEditSave
      ? async (current, fields) => {
          const result = await onQuickEditSave(current, fields);
          if (result.ok) await reload();
          return result;
        }
      : undefined,
  };

  const statusMenuItems = useMemo<MenuProps["items"]>(() => {
    if (!track || !onStatusChange) return [];
    const currentIndex = FUNNEL_STATUSES.indexOf(track.status);
    const next: TrackStatus | null =
      currentIndex >= 0 ? (FUNNEL_STATUSES[currentIndex + 1] ?? null) : null;
    const option = (value: TrackStatus) => ({
      key: value,
      disabled: value === track.status || statusPending,
      label: (
        <span className="track-status-option">
          <span className="track-status-option-label" data-hi-stage={value}>
            <span className="track-status-option-dot" aria-hidden="true" />
            {t(TRACK_STATUS_LABEL_KEYS[value])}
          </span>
          {value === track.status && (
            <CheckOutlined className="track-status-option-check" aria-hidden="true" />
          )}
        </span>
      ),
      onClick: () => {
        void Promise.resolve(onStatusChange(track, value)).then(() => reload());
      },
    });
    return [
      ...(next
        ? [
            {
              key: "advance",
              label: t("trackerUi.card.advanceTo", {
                stage: t(TRACK_STATUS_LABEL_KEYS[next]),
              }),
              onClick: () => {
                void Promise.resolve(onStatusChange(track, next)).then(() => reload());
              },
            },
            { key: "advance-divider", type: "divider" as const },
          ]
        : []),
      ...FUNNEL_STATUSES.map(option),
      { key: "terminal-divider", type: "divider" as const },
      option("rejected"),
      option("unknown"),
    ];
  }, [track, onStatusChange, statusPending, reload]);

  const link = track?.link ? safeExternalUrl(track.link) : null;
  const followUpDate = track?.latest_followup
    ? formatServerTime(track.latest_followup, { dateOnly: true })
    : "";
  const jobIdValue = track?.job_link_id ?? null;
  const statusLabel = track ? t(TRACK_STATUS_LABEL_KEYS[track.status]) : "";
  const displayResume = track
    ? Boolean(track.resume_id || track.external_resume_id || track.resume_title)
    : false;
  const nextDate = track?.next_action_date ? nextDateLabel(track.next_action_date) : null;
  const nextOverdueDays = track?.next_action_date ? daysOverdue(track.next_action_date) : 0;
  const hasDates = Boolean(track?.applied_at || track?.status_date || track?.next_action_date);

  return (
    <Drawer
      title={t("trackerPage.detail.title")}
      placement="right"
      size="min(450px, 100vw)"
      open={trackId !== null}
      onClose={onClose}
      destroyOnHidden
      extra={
        track && (
          <Button icon={<EditOutlined />} onClick={() => onEdit(track)}>
            {t("trackerPage.detail.edit")}
          </Button>
        )
      }
    >
      {error ? (
        <ErrorState description={t("trackerPage.detail.error")} onRetry={() => void reload()} />
      ) : loading || !track ? (
        <LoadingBlock tip={t("trackerPage.detail.loading")} />
      ) : (
        <div className="tracker-detail">
          {linkedOutside && (
            <div className="tracker-detail-scope">{t("trackerPage.detail.linkedOutside")}</div>
          )}

          <div className="tracker-detail-head">
            <Typography.Title level={4} className="tracker-detail-company">
              {track.company || t("trackerUi.card.emptyCompany")}
            </Typography.Title>
            {onStatusChange && (statusMenuItems?.length ?? 0) > 0 ? (
              <Dropdown trigger={["click"]} menu={{ items: statusMenuItems }}>
                <Button
                  type="text"
                  size="small"
                  className="tracker-detail-status"
                  data-hi-stage={track.status}
                  aria-haspopup="menu"
                  aria-label={t("trackerUi.card.aria.statusMenu", {
                    name: displayName,
                    status: statusLabel,
                  })}
                >
                  <span className="tracker-detail-status-dot" aria-hidden="true" />
                  {statusLabel}
                  <DownOutlined className="tracker-detail-status-caret" aria-hidden="true" />
                </Button>
              </Dropdown>
            ) : (
              <span className="tracker-detail-status-static" data-hi-stage={track.status}>
                <span className="tracker-detail-status-dot" aria-hidden="true" />
                {statusLabel}
              </span>
            )}
          </div>

          <div className="tracker-detail-title">
            {jobIdValue !== null ? (
              <CtrlClickJobLink jobId={jobIdValue} onOpen={onOpenJob}>
                {track.title || t("trackerUi.card.emptyTitle")}
              </CtrlClickJobLink>
            ) : (
              <Typography.Text type="secondary">
                {track.title || t("trackerUi.card.emptyTitle")}
              </Typography.Text>
            )}
            {jobIdValue !== null && (
              <Button
                type="link"
                size="small"
                className="tracker-detail-job-link"
                onClick={() => onOpenJob(jobIdValue)}
              >
                {t("trackerPage.action.viewJob")}
              </Button>
            )}
          </div>

          <div className="tracker-detail-nextbox">
            <strong>{t("trackerPage.detail.nextAction")}</strong>
            <div className="tracker-detail-next">
              {onQuickEditSave ? (
                <TrackQuickEditTrigger
                  quick={quick}
                  track={track}
                  variant={track.next_action ? "next" : "nextEmpty"}
                  name={displayName}
                >
                  {track.next_action ||
                    (track.next_action_date
                      ? t("trackerUi.card.emptyNextAction")
                      : t("trackerPage.row.addAction"))}
                </TrackQuickEditTrigger>
              ) : (
                <span>
                  {track.next_action ||
                    (track.next_action_date
                      ? t("trackerUi.card.emptyNextAction")
                      : t("trackerPage.row.addAction"))}
                </span>
              )}
              {track.next_action_date && nextDate && (
                <span className={`tracker-detail-next-date${nextDate.cls}`}>
                  {onQuickEditSave ? (
                    <TrackQuickEditTrigger
                      quick={quick}
                      track={track}
                      variant="chip"
                      name={displayName}
                    >
                      {nextDate.text}
                    </TrackQuickEditTrigger>
                  ) : (
                    nextDate.text
                  )}
                  {nextOverdueDays > 0 && (
                    <small className="tracker-detail-next-overdue">
                      {t("trackerUi.card.overdueDays", { days: nextOverdueDays })}
                    </small>
                  )}
                </span>
              )}
            </div>
          </div>

          <strong className="tracker-detail-section">{t("trackerPage.detail.datesTitle")}</strong>
          <div className="tracker-detail-dates">
            {track.applied_at && (
              <div>
                <i className="tracker-detail-date-icon is-origin" aria-hidden="true" />
                <span>{track.applied_at}</span>
                <b>{t("trackerPage.detail.dateAppliedShort")}</b>
              </div>
            )}
            {track.status_date && (
              <div>
                <i className="tracker-detail-date-icon is-current" aria-hidden="true" />
                <span>{track.status_date}</span>
                <b>{t("trackerPage.detail.statusUpdated", { status: statusLabel })}</b>
              </div>
            )}
            {track.next_action_date && (
              <div>
                <i className="tracker-detail-date-icon is-follow" aria-hidden="true" />
                <span>{track.next_action_date}</span>
                <b>{track.next_action || t("trackerPage.detail.nextFallback")}</b>
              </div>
            )}
            {!hasDates && (
              <Typography.Text type="secondary">
                {t("trackerPage.detail.dateEmpty")}
              </Typography.Text>
            )}
          </div>

          <div className="tracker-detail-stage">
            <strong>{t("trackerUi.quick.field.stageNote")}</strong>
            <div className="tracker-detail-stage-note">
              {onQuickEditSave ? (
                <TrackQuickEditTrigger
                  quick={quick}
                  track={track}
                  variant={track.stage_note ? "stage" : "stageEmpty"}
                  name={displayName}
                >
                  {track.stage_note || t("trackerUi.quick.addStageNote")}
                </TrackQuickEditTrigger>
              ) : (
                <span className="tracker-detail-stage-empty">
                  {track.stage_note || t("trackerUi.card.emptyNextAction")}
                </span>
              )}
            </div>
          </div>

          {(displayResume || followUpDate || link) && (
            <dl className="tracker-detail-facts">
              {displayResume && (
                <>
                  <dt>{t("trackerPage.detail.resume")}</dt>
                  <dd>{resumeLabel(track)}</dd>
                </>
              )}
              {followUpDate && (
                <>
                  <dt>{t("trackerPage.detail.followup")}</dt>
                  <dd>{t("trackerUi.card.followup", { date: followUpDate })}</dd>
                </>
              )}
              {link && (
                <>
                  <dt>{t("trackerPage.detail.link")}</dt>
                  <dd>
                    <a href={link} target="_blank" rel="noopener noreferrer" title={link}>
                      <LinkOutlined aria-hidden="true" /> {link}
                    </a>
                  </dd>
                </>
              )}
            </dl>
          )}

          {track.note && (
            <div className="tracker-detail-note">
              <strong>{t("trackerPage.detail.note")}</strong>
              <p>{track.note}</p>
            </div>
          )}

          {track.evidence && (
            <div className="tracker-detail-note">
              <strong>{t("trackerPage.detail.evidence")}</strong>
              <p>{track.evidence}</p>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
