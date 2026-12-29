// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Create/edit modal for an application_track row (real SQLite persistence). */
import { Alert, Button, Input, Modal, Popconfirm, Select } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import {
  TRACK_CHANNELS,
  TRACK_STATUSES,
  type TrackChannel,
  type TrackStatus,
} from "../../../../types/tracker";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  TrackDuplicateError,
  TrackInputError,
  TrackNotFoundError,
  createTrack,
  deleteTrack,
  updateTrack,
  type JobOption,
  type ResumeOption,
  type TrackInput,
  type TrackRow,
} from "../../../features/tracker/repository";
import {
  todayLocalStamp,
  trackLinkErrorKey,
  MAX_TRACK_LINK_CHARS,
} from "../../../features/tracker/trackerUtils";
import { CHANNEL_LABELS, TRACK_STATUS_LABELS, jobLabel, resumeLabel } from "./trackerShared";

export interface TrackPrefill {
  title?: string;
  company?: string;
  jobId?: number | null;
}

interface Props {
  track: TrackRow | null;
  prefill: TrackPrefill | null;
  jobs: readonly JobOption[];
  resumes: readonly ResumeOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}

interface Values {
  company: string;
  title: string;
  status: TrackStatus;
  appliedAt: string;
  statusDate: string;
  nextAction: string;
  nextActionDate: string;
  stageNote: string;
  channel: TrackChannel;
  link: string;
  note: string;
  jobId: number | null;
  resumeId: number | null;
  resumeTitle: string;
}

function initialValues(track: TrackRow | null, prefill: TrackPrefill | null): Values {
  if (track) {
    return {
      company: track.company,
      title: track.title,
      status: TRACK_STATUSES.includes(track.status as TrackStatus)
        ? (track.status as TrackStatus)
        : "unknown",
      appliedAt: track.applied_at,
      statusDate: track.status_date,
      nextAction: track.next_action,
      nextActionDate: track.next_action_date,
      stageNote: track.stage_note,
      channel: (TRACK_CHANNELS as readonly string[]).includes(track.channel)
        ? (track.channel as TrackChannel)
        : "unknown",
      link: track.link,
      note: track.note,
      jobId: track.job_id,
      resumeId: track.resume_id,
      resumeTitle: track.resume_title,
    };
  }
  return {
    company: prefill?.company ?? "",
    title: prefill?.title ?? "",
    status: "applied",
    appliedAt: todayLocalStamp(),
    statusDate: "",
    nextAction: "",
    nextActionDate: "",
    stageNote: "",
    channel: "unknown",
    link: "",
    note: "",
    jobId: prefill?.jobId ?? null,
    resumeId: null,
    resumeTitle: "",
  };
}

export default function TrackFormDrawer({ track, prefill, jobs, resumes, onClose, onDone }: Props) {
  const db = useBrowserPlatform().db;
  const { t } = useI18n();
  const [v, setV] = useState<Values>(() => initialValues(track, prefill));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const editing = track !== null;

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
  };

  const linkMessage = (raw: string): string | null => {
    const key = trackLinkErrorKey(raw);
    if (key === "browserTracker.trackForm.linkTooLong") return V3.t_c31334cb(MAX_TRACK_LINK_CHARS);
    if (key) return V3.s_85948b7f;
    return null;
  };

  const submit = async () => {
    if (saving) return;
    const company = v.company.trim();
    const title = v.title.trim();
    if (!title) {
      setError(V3.s_9b994618);
      return;
    }
    if (!company) {
      setError(V3.s_d835073d);
      return;
    }
    const linkProblem = linkMessage(v.link);
    if (linkProblem) {
      setError(linkProblem);
      return;
    }
    const resumeTitle =
      v.resumeId === null
        ? ""
        : (resumes.find((item) => item.id === v.resumeId)?.title ?? v.resumeTitle);
    const input: TrackInput = {
      company,
      title,
      status: v.status,
      stage_note: v.stageNote.trim(),
      applied_at: v.appliedAt.trim(),
      status_date: v.statusDate.trim(),
      next_action: v.nextAction.trim(),
      next_action_date: v.nextActionDate.trim(),
      channel: v.channel,
      link: v.link.trim(),
      note: v.note.trim(),
      job_id: v.jobId,
      resume_id: v.resumeId,
      resume_title: resumeTitle,
    };
    setError("");
    setSaving(true);
    try {
      if (track) {
        await updateTrack(db, track.id, input);
        onDone(V3.s_509e1962);
      } else {
        await createTrack(db, input);
        onDone(V3.s_1990f415);
      }
    } catch (err) {
      if (err instanceof TrackDuplicateError) {
        setError(err.existingDeleted ? V3.s_5b84b160 : V3.s_ecc93a3b);
      } else if (err instanceof TrackInputError) {
        setError(V3.s_6f13eb53);
      } else if (err instanceof TrackNotFoundError) {
        setError(V3.s_38adf174);
      } else {
        setError(errorText(t, err));
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!track || deleting) return;
    setDeleting(true);
    try {
      const removed = await deleteTrack(db, track.id);
      if (!removed) {
        setError(V3.s_23c91ded);
        return;
      }
      onDone(V3.s_e2a720e0);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setDeleting(false);
    }
  };

  const statusOptions = TRACK_STATUSES.map((status) => ({
    value: status,
    label: TRACK_STATUS_LABELS[status],
  }));
  const channelOptions = TRACK_CHANNELS.map((channel) => ({
    value: channel,
    label: CHANNEL_LABELS[channel],
  }));
  const jobOptions = jobs.map((job) => ({ value: job.id, label: jobLabel(job) }));
  if (v.jobId !== null && !jobs.some((job) => job.id === v.jobId)) {
    jobOptions.unshift({ value: v.jobId, label: V3.t_8433fa77(v.jobId) });
  }
  const resumeOptions = resumes.map((resume) => ({ value: resume.id, label: resumeLabel(resume) }));
  if (v.resumeId !== null && !resumes.some((resume) => resume.id === v.resumeId)) {
    resumeOptions.unshift({ value: v.resumeId, label: v.resumeTitle || V3.t_2e28c9d8(v.resumeId) });
  }

  return (
    <Modal
      open
      title={editing ? V3.s_10ee4dce : V3.s_d7309036}
      width={580}
      onCancel={onClose}
      mask={{ closable: false }}
      footer={
        <div className="row between wrap">
          <div>
            {editing ? (
              <Popconfirm
                title={V3.s_b563239c}
                description={V3.s_33c89dab}
                okText={V3.s_3755f56f}
                cancelText={V3.s_4d0b4688}
                okButtonProps={{ danger: true }}
                onConfirm={() => void remove()}
              >
                <Button danger loading={deleting} disabled={saving}>
                  {V3.s_60bfc5a9}
                </Button>
              </Popconfirm>
            ) : null}
          </div>
          <div className="row">
            <Button
              type="primary"
              loading={saving}
              disabled={deleting}
              onClick={() => void submit()}
            >
              {V3.s_a48ea550}
            </Button>
          </div>
        </div>
      }
    >
      <div className="drawerform">
        {error ? <Alert type="warning" showIcon title={error} /> : null}
        <div className="tf-grid">
          <label className="v3-field whole">
            <span>{V3.s_4b7e9344}</span>
            <Input
              value={v.title}
              placeholder={V3.s_85eaf063}
              aria-label={V3.s_f7e2b452}
              onChange={(event) => set("title", event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_3e062fcd}</span>
            <Input
              value={v.company}
              placeholder={V3.s_da8723b7}
              aria-label={V3.s_5d80806d}
              onChange={(event) => set("company", event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_08ff8ca4}</span>
            <Select
              aria-label={V3.s_08ff8ca4}
              value={v.status}
              options={statusOptions}
              onChange={(value: TrackStatus) => set("status", value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_ea0ef2ae}</span>
            <Input
              value={v.nextAction}
              placeholder={V3.s_73d09482}
              aria-label={V3.s_ea0ef2ae}
              onChange={(event) => set("nextAction", event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_9b3177f0}</span>
            <Input
              type="date"
              aria-label={V3.s_9b3177f0}
              value={v.nextActionDate}
              onChange={(event) => set("nextActionDate", event.target.value)}
            />
          </label>
          {advanced ? (
            <>
              <label className="v3-field">
                <span>{V3.s_c4b8f1f9}</span>
                <Input
                  type="date"
                  aria-label={V3.s_c4b8f1f9}
                  value={v.appliedAt}
                  onChange={(event) => set("appliedAt", event.target.value)}
                />
              </label>
              <label className="v3-field">
                <span>{V3.s_0b2ad0ba}</span>
                <Select
                  aria-label={V3.s_0b2ad0ba}
                  value={v.channel}
                  options={channelOptions}
                  onChange={(value: TrackChannel) => set("channel", value)}
                />
              </label>
              <label className="v3-field">
                <span>{V3.s_c56defbe}</span>
                <Input
                  value={v.stageNote}
                  placeholder={V3.s_69e77a64}
                  aria-label={V3.s_c56defbe}
                  onChange={(event) => set("stageNote", event.target.value)}
                />
              </label>
              <label className="v3-field">
                <span>{V3.s_c153baf4}</span>
                <Select
                  aria-label={V3.s_02f968d9}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder={V3.s_6b124aff}
                  value={v.jobId ?? undefined}
                  options={jobOptions}
                  onChange={(value?: number) => set("jobId", value ?? null)}
                />
              </label>
              <label className="v3-field">
                <span>{V3.s_1f112fcd}</span>
                <Select
                  aria-label={V3.s_ea3544c3}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder={V3.s_29a8cca7}
                  value={v.resumeId ?? undefined}
                  options={resumeOptions}
                  onChange={(value?: number) => {
                    set("resumeId", value ?? null);
                    set(
                      "resumeTitle",
                      value == null
                        ? ""
                        : (resumes.find((item) => item.id === value)?.title ?? v.resumeTitle),
                    );
                  }}
                />
              </label>
              <label className="v3-field whole">
                <span>{V3.s_aff12741}</span>
                <Input
                  value={v.link}
                  placeholder={V3.s_url_ph}
                  aria-label={V3.s_a92e6601}
                  onChange={(event) => set("link", event.target.value)}
                />
              </label>
              <label className="v3-field whole">
                <span>{V3.s_7326bdee}</span>
                <Input.TextArea
                  rows={2}
                  autoSize={{ minRows: 2, maxRows: 5 }}
                  aria-label={V3.s_e0361480}
                  value={v.note}
                  onChange={(event) => set("note", event.target.value)}
                />
              </label>
            </>
          ) : null}
        </div>
        <Button type="link" size="small" onClick={() => setAdvanced((value) => !value)}>
          {advanced ? V3.s_less_fields : V3.s_more_fields}
        </Button>
      </div>
    </Modal>
  );
}
