// SPDX-License-Identifier: Apache-2.0
/** Job context column (prototype `.context-pane`): linked job, recognition, resume, timeline. */

/** Stage colour per recognized category (prototype `.tag-*` / `.flow-new` mapping). */
const FLOW_CLASS: Record<MailCategory, string> = {
  interview: "rf-mail-flow-new rf-mail-flow-interview",
  assessment: "rf-mail-flow-new rf-mail-flow-assessment",
  offer: "rf-mail-flow-new rf-mail-flow-offer",
  rejection: "rf-mail-flow-new rf-mail-flow-rejected",
  application_receipt: "rf-mail-flow-new rf-mail-flow-screening",
  hr_reply: "rf-mail-flow-new rf-mail-flow-screening",
  job_related: "rf-mail-flow-new rf-mail-flow-screening",
  other: "rf-mail-flow-new rf-mail-flow-screening",
};

import {
  ClockCircleOutlined,
  EyeOutlined,
  FileTextOutlined,
  LinkOutlined,
  RightOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Button, Tooltip } from "antd";
import EmptyState, { EmptyWatermark } from "../../components/common/EmptyState";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_SOURCE_KEYS, formatMailDateTime } from "./mailLabels";
import type { MailCategory, MailJobView, MailMessageDetail } from "./types";

interface Props {
  detail: MailMessageDetail | undefined;
  jobView: MailJobView;
  /** True inside the narrow-screen Drawer (the Drawer already shows the title). */
  hideHeading?: boolean;
  onLinkJob: () => void;
  onConfirmRecognition: () => void;
  onOpenClassifier: () => void;
  onJobView: (action: "include" | "exclude" | "reset") => void;
  onOpenAssistant: () => void;
  onNavigateJob: (jobId: number) => void;
  onNavigateTracker: (trackId: number) => void;
  onNavigateResume: (kind: "internal" | "external", id: number) => void;
}

export default function MailContextPane({
  detail,
  jobView,
  hideHeading = false,
  onLinkJob,
  onConfirmRecognition,
  onOpenClassifier,
  onJobView,
  onOpenAssistant,
  onNavigateJob,
  onNavigateTracker,
  onNavigateResume,
}: Props) {
  useLocale();
  if (!detail) {
    return (
      <aside className="rf-mail-context-pane" aria-label={t("mail.a11y.context")}>
        {hideHeading ? null : (
          <div className="rf-mail-context-heading">
            <LinkOutlined aria-hidden="true" />
            <span>{t("mail.context.title")}</span>
          </div>
        )}
        <div className="rf-mail-context-scroll is-empty">
          <EmptyState inline description={t("mail.empty.context")} />
        </div>
      </aside>
    );
  }

  const { context, recognition } = detail;
  const job = context.job;
  const track = context.track;
  // "Job view matched but no linked job/progress" is the same actionable state as
  // "no linked job yet": show the link/join actions instead of an empty job card.
  const showJobSection = Boolean(job || track);
  const pending =
    Boolean(recognition.suggested_status) && track?.status !== recognition.suggested_status;
  const flowClass = FLOW_CLASS[recognition.category] || FLOW_CLASS.other;
  // Pending shows the stage-tinted pending pill; the flow arrow uses the same stage tone.
  const pendingTagClass = "rf-mail-context-tag rf-mail-context-tag-interview";
  const jobViewLabel =
    jobView === "include"
      ? t("mail.context.jobViewInclude")
      : jobView === "exclude"
        ? t("mail.context.jobViewExclude")
        : t("mail.context.jobViewAuto");

  return (
    <aside className="rf-mail-context-pane" aria-label={t("mail.a11y.context")}>
      {hideHeading ? null : (
        <div className="rf-mail-context-heading">
          <LinkOutlined aria-hidden="true" />
          <span>{t("mail.context.title")}</span>
        </div>
      )}
      <div className="rf-mail-context-scroll">
        {!showJobSection ? (
          <section className="rf-mail-context-card rf-mail-context-empty-card">
            <span className="rf-mail-context-empty-watermark" aria-hidden="true">
              <EmptyWatermark size={64} />
            </span>
            <strong className="rf-mail-context-empty-title">{t("mail.context.noJob")}</strong>
            <p className="rf-mail-context-note">{t("mail.context.plain")}</p>
            <p className="rf-mail-context-note">{t("mail.context.plainHint")}</p>
            {detail.job_related ? null : (
              <p className="rf-mail-context-note">{t("mail.context.markJobHint")}</p>
            )}
            <div className="rf-mail-context-empty-actions">
              <Button type="primary" block onClick={onLinkJob}>
                {t("mail.context.linkJob")}
              </Button>
              {detail.job_related ? null : (
                <Tooltip title={t("mail.context.markJobHint")}>
                  <Button block onClick={() => onJobView("include")}>
                    {t("mail.context.markJob")}
                  </Button>
                </Tooltip>
              )}
            </div>
          </section>
        ) : (
          <>
            <section className="rf-mail-context-card">
              <div className="rf-mail-context-card-title">
                <SearchOutlined aria-hidden="true" />
                <span>{t("mail.context.job")}</span>
                <span className="rf-mail-context-spacer" />
                <Button type="link" size="small" onClick={onLinkJob}>
                  {t("mail.context.changeJob")}
                </Button>
              </div>
              {job ? (
                <>
                  <div className="rf-mail-context-company">{job.company}</div>
                  <div className="rf-mail-context-job">{job.title}</div>
                </>
              ) : null}
              <div className="rf-mail-context-chips">
                <span className="rf-mail-context-tag rf-mail-context-tag-neutral">
                  {t("mail.context.status", {
                    status: track?.status_label || t("mail.context.stageNotRecorded"),
                  })}
                </span>
                <span className="rf-mail-context-tag rf-mail-context-tag-neutral">
                  {jobViewLabel}
                </span>
              </div>
              <div className="rf-mail-context-actions">
                {job ? (
                  <Button size="small" onClick={() => onNavigateJob(job.id)}>
                    {t("mail.context.viewJob")}
                  </Button>
                ) : null}
                {track ? (
                  <Button size="small" onClick={() => onNavigateTracker(track.id)}>
                    {t("mail.context.openTracker")}
                  </Button>
                ) : null}
              </div>
            </section>

            <section
              className={
                pending ? "rf-mail-context-card rf-mail-context-highlight" : "rf-mail-context-card"
              }
            >
              <div className="rf-mail-context-card-title">
                <ThunderboltOutlined aria-hidden="true" />
                <span>
                  {pending ? t("mail.context.recognitionChange") : t("mail.context.recognition")}
                </span>
                <span className="rf-mail-context-spacer" />
                {pending ? (
                  <span className={pendingTagClass}>{t("mail.context.pending")}</span>
                ) : (
                  <span className="rf-mail-context-tag rf-mail-context-tag-neutral">
                    {t("mail.context.noUpdate")}
                  </span>
                )}
              </div>
              <div className="rf-mail-recognition-flow">
                <span className="rf-mail-flow-old">
                  {track?.status_label || t("mail.context.stageNotRecorded")}
                </span>
                <RightOutlined className="rf-mail-flow-arrow" aria-hidden="true" />
                <span className={flowClass}>
                  {recognition.suggested_status_label || t("mail.context.noChange")}
                </span>
              </div>
              {recognition.evidence ? (
                <div className="rf-mail-evidence">“{recognition.evidence}”</div>
              ) : null}
              <p className="rf-mail-context-note rf-mail-context-meta">
                <span className="rf-mail-context-source">
                  {t("mail.context.recognitionSource", {
                    source: t(MAIL_SOURCE_KEYS[recognition.source]),
                  })}
                </span>
                <span className="rf-mail-context-link-group">
                  <span className="rf-mail-context-link-sep">·</span>
                  <Button
                    className="rf-mail-context-link"
                    type="link"
                    size="small"
                    onClick={onOpenClassifier}
                  >
                    {t("mail.context.ruleInfo")}
                  </Button>
                </span>
                <span className="rf-mail-context-link-group">
                  <span className="rf-mail-context-link-sep">·</span>
                  {jobView === "exclude" ? (
                    <Button
                      className="rf-mail-context-link"
                      type="link"
                      size="small"
                      onClick={() => onJobView("reset")}
                    >
                      {t("mail.context.reset")}
                    </Button>
                  ) : (
                    <Button
                      className="rf-mail-context-link"
                      type="link"
                      size="small"
                      onClick={() => onJobView("exclude")}
                    >
                      {t("mail.context.exclude")}
                    </Button>
                  )}
                </span>
              </p>
              {pending ? (
                <p className="rf-mail-context-note">{t("mail.context.pendingReminder")}</p>
              ) : recognition.suggested_status ? (
                <p className="rf-mail-context-note">{t("mail.context.noChange")}</p>
              ) : (
                <p className="rf-mail-context-note">{t("mail.recognition.noSuggestion")}</p>
              )}
              {recognition.suggested_status ? (
                <Button type="primary" block icon={<EyeOutlined />} onClick={onConfirmRecognition}>
                  {t("mail.context.confirm")}
                </Button>
              ) : jobView === "include" ? (
                <Button block onClick={() => onJobView("reset")}>
                  {t("mail.context.reset")}
                </Button>
              ) : (
                <Button block onClick={() => onJobView("include")}>
                  {t("mail.context.include")}
                </Button>
              )}
            </section>

            {context.resume ? (
              <section className="rf-mail-context-card">
                <div className="rf-mail-context-card-title">
                  <FileTextOutlined aria-hidden="true" />
                  <span>{t("mail.context.resume")}</span>
                </div>
                <div className="rf-mail-resume-mini">
                  <FileTextOutlined className="rf-mail-resume-mini-icon" aria-hidden="true" />
                  <span className="rf-mail-resume-mini-copy">
                    <span className="rf-mail-resume-mini-name">{context.resume.title}</span>
                    <span className="rf-mail-resume-mini-meta">
                      {context.delivery && context.delivery.filename !== context.resume.title
                        ? `${t("mail.context.resumeVersion")} · ${context.delivery.filename}`
                        : t("mail.context.resumeVersion")}
                    </span>
                  </span>
                </div>
                <div className="rf-mail-context-actions">
                  <Button
                    size="small"
                    onClick={() => onNavigateResume(context.resume!.kind, context.resume!.id)}
                  >
                    {t("mail.context.viewResume")}
                  </Button>
                </div>
              </section>
            ) : null}

            {context.timeline.length > 0 ? (
              <section className="rf-mail-context-card">
                <div className="rf-mail-context-card-title">
                  <ClockCircleOutlined aria-hidden="true" />
                  <span>{t("mail.context.timeline")}</span>
                </div>
                <ul className="rf-mail-timeline">
                  {context.timeline.map((item, index) => (
                    <li key={`${item.at}-${index}`} className="rf-mail-timeline-item">
                      <span className="rf-mail-timeline-dot" aria-hidden="true" />
                      <span className="rf-mail-timeline-copy">
                        <span className="rf-mail-timeline-title">{item.title}</span>
                        <span className="rf-mail-timeline-time">{formatMailDateTime(item.at)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="rf-mail-context-note">{t("mail.context.aiHint")}</p>
                <Button size="small" block icon={<ThunderboltOutlined />} onClick={onOpenAssistant}>
                  {t("mail.context.askAssistant")}
                </Button>
              </section>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
