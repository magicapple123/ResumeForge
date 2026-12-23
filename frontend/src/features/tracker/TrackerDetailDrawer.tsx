// SPDX-License-Identifier: Apache-2.0
/**
 * 进度详情抽屉（015-05）：`GET /tracker/{id}` 单条全字段 + 状态/编辑出口。
 *
 * 承载旧列表里压进行内的低频信息：使用的简历、最近跟进、关联链接、备注、依据、关键日期。
 * 只读字段直接渲染；编辑/改状态/快捷编辑由宿主注入回调，抽屉不自己写库。
 *
 * 关闭口径：只读抽屉，Esc 与蒙层点击都可关（antd Drawer 默认）；关闭由宿主清掉 `detail`。
 */
import { CheckOutlined, EditOutlined, LinkOutlined } from "@ant-design/icons";
import { Alert, Button, Descriptions, Drawer, Dropdown, Space, Typography } from "antd";
import { useMemo } from "react";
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

/** 主线 5 格 + 已结束 / 待确认，顺序与行内状态胶囊一致。 */
const STATUS_TARGETS: TrackStatus[] = [...FUNNEL_STATUSES, "rejected", "unknown"];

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

interface TrackerDetailDrawerProps {
  /** 打开哪一条；`null` = 抽屉关闭。 */
  trackId: number | null;
  onClose: () => void;
  /** 转整份编辑：宿主先关抽屉再开表单。 */
  onEdit: (track: Track) => void;
  /** 跳关联岗位（`/jobs?job_id=N`）。 */
  onOpenJob: (jobId: number) => void;
  /** 就地改状态；不传则状态只展示。 */
  onStatusChange?: (track: Track, next: TrackStatus) => void;
  /** 状态提交中：下拉项置灰。 */
  statusPending?: boolean;
  /** 记录不在当前日程中（`?track=N` 外部深链）：提示条如实说明。 */
  linkedOutside?: boolean;
}

export default function TrackerDetailDrawer({
  trackId,
  onClose,
  onEdit,
  onOpenJob,
  onStatusChange,
  statusPending = false,
  linkedOutside = false,
}: TrackerDetailDrawerProps) {
  useLocale();
  const { data, loading, error, reload } = useApi(
    () => (trackId === null ? Promise.reject(new Error()) : getTrack(trackId)),
    [trackId],
    { enabled: trackId !== null },
  );

  const track = data;

  const statusMenuItems = useMemo(() => {
    if (!track || !onStatusChange) return [];
    const currentIndex = FUNNEL_STATUSES.indexOf(track.status);
    const next: TrackStatus | null =
      currentIndex >= 0 ? (FUNNEL_STATUSES[currentIndex + 1] ?? null) : null;
    return [
      ...(next
        ? [
            {
              key: "advance",
              label: t("trackerUi.card.advanceTo", {
                stage: t(TRACK_STATUS_LABEL_KEYS[next]),
              }),
              onClick: () => onStatusChange(track, next),
            },
          ]
        : []),
      ...STATUS_TARGETS.map((value) => ({
        key: value,
        disabled: value === track.status || statusPending,
        icon: value === track.status ? <CheckOutlined aria-hidden="true" /> : undefined,
        label: t(TRACK_STATUS_LABEL_KEYS[value]),
        onClick: () => onStatusChange(track, value),
      })),
    ];
  }, [track, onStatusChange, statusPending]);

  const link = track?.link ? safeExternalUrl(track.link) : null;
  const followUpDate = track?.latest_followup
    ? formatServerTime(track.latest_followup, { dateOnly: true })
    : "";
  const jobIdValue = track?.job_link_id ?? null;

  return (
    <Drawer
      title={t("trackerPage.detail.title")}
      placement="right"
      size={480}
      open={trackId !== null}
      onClose={onClose}
      destroyOnHidden
      extra={
        track && (
          <Button type="primary" size="small" icon={<EditOutlined />} onClick={() => onEdit(track)}>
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
        <Space orientation="vertical" size="middle" style={{ width: "100%" }}>
          {linkedOutside && (
            <Alert type="info" showIcon title={t("trackerPage.detail.linkedOutside")} />
          )}

          <Space orientation="vertical" size={4}>
            <Typography.Title level={5} style={{ margin: 0 }}>
              {track.company || t("trackerUi.card.emptyCompany")}
            </Typography.Title>
            <Space size={8} wrap>
              {jobIdValue !== null ? (
                <CtrlClickJobLink jobId={jobIdValue} onOpen={onOpenJob}>
                  {track.title || t("trackerUi.card.emptyTitle")}
                </CtrlClickJobLink>
              ) : (
                <Typography.Text type="secondary">
                  {track.title || t("trackerUi.card.emptyTitle")}
                </Typography.Text>
              )}
              {onStatusChange && statusMenuItems.length > 0 ? (
                <Dropdown trigger={["click"]} menu={{ items: statusMenuItems }}>
                  <Button size="small">{t(TRACK_STATUS_LABEL_KEYS[track.status])}</Button>
                </Dropdown>
              ) : (
                <Typography.Text>{t(TRACK_STATUS_LABEL_KEYS[track.status])}</Typography.Text>
              )}
            </Space>
          </Space>

          {track.next_action && (
            <div>
              <Typography.Text type="secondary">
                {t("trackerPage.detail.nextAction")}
              </Typography.Text>
              <div>{track.next_action}</div>
            </div>
          )}

          <Descriptions column={1} size="small" title={t("trackerPage.detail.datesTitle")}>
            <Descriptions.Item label={t("trackerPage.detail.dateApplied")}>
              {track.applied_at || t("trackerPage.detail.dateEmpty")}
            </Descriptions.Item>
            <Descriptions.Item label={t("trackerPage.detail.dateStatus")}>
              {track.status_date || t("trackerPage.detail.dateEmpty")}
            </Descriptions.Item>
            <Descriptions.Item label={t("trackerPage.detail.dateNextAction")}>
              {track.next_action_date || t("trackerPage.detail.dateEmpty")}
            </Descriptions.Item>
          </Descriptions>

          <Descriptions column={1} size="small">
            {(track.resume_id || track.external_resume_id || track.resume_title) && (
              <Descriptions.Item label={t("trackerPage.detail.resume")}>
                {resumeLabel(track)}
              </Descriptions.Item>
            )}
            <Descriptions.Item label={t("trackerPage.detail.followup")}>
              {followUpDate || t("trackerPage.detail.dateEmpty")}
            </Descriptions.Item>
            {link && (
              <Descriptions.Item label={t("trackerPage.detail.link")}>
                <a href={link} target="_blank" rel="noopener noreferrer" title={link}>
                  <LinkOutlined aria-hidden="true" /> {link}
                </a>
              </Descriptions.Item>
            )}
          </Descriptions>

          {track.stage_note && (
            <div>
              <Typography.Text type="secondary">
                {t("trackerUi.quick.field.stageNote")}
              </Typography.Text>
              <div>{track.stage_note}</div>
            </div>
          )}

          {track.note && (
            <div>
              <Typography.Text type="secondary">{t("trackerPage.detail.note")}</Typography.Text>
              <Typography.Paragraph>{track.note}</Typography.Paragraph>
            </div>
          )}

          {track.evidence && (
            <div>
              <Typography.Text type="secondary">{t("trackerPage.detail.evidence")}</Typography.Text>
              <div>{track.evidence}</div>
            </div>
          )}
        </Space>
      )}
    </Drawer>
  );
}
