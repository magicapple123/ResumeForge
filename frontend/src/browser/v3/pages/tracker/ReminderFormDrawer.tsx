// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Create/edit modal for a reminder row; list/calendar read the real remind_at stamp. */
import { Alert, Button, Input, Modal, Popconfirm, Select } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { ReminderKind } from "../../../../types/reminder";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  ReminderInputError,
  completeReminder,
  createReminder,
  deleteReminder,
  reopenReminder,
  updateReminder,
  type ReminderRow,
} from "../../../features/tracker/reminderRepository";
import type { JobOption, TrackRow } from "../../../features/tracker/repository";
import {
  formatLocalInputFromDate,
  isReminderKind,
  resolveReminderStamp,
  utcStampToLocalInput,
} from "../../../features/tracker/trackerUtils";
import { REMINDER_KIND_OPTIONS, jobLabel, trackLabel } from "./trackerShared";

interface Props {
  reminder: ReminderRow | null;
  tracks: readonly TrackRow[];
  jobs: readonly JobOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}

function initialLocal(reminder: ReminderRow | null): string {
  if (reminder) {
    const text = utcStampToLocalInput(reminder.remind_at);
    if (text) return text;
  }
  return formatLocalInputFromDate(new Date(Date.now() + 60 * 60 * 1000));
}

export default function ReminderFormDrawer({ reminder, tracks, jobs, onClose, onDone }: Props) {
  const db = useBrowserPlatform().db;
  const { t } = useI18n();
  const [initialStamp] = useState(() => reminder?.remind_at ?? "");
  const [initialInput] = useState(() => initialLocal(reminder));
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [kind, setKind] = useState<ReminderKind>(() =>
    reminder && isReminderKind(reminder.kind) ? reminder.kind : "other",
  );
  const [date, setDate] = useState(initialInput.slice(0, 10));
  const [time, setTime] = useState(initialInput.slice(11, 16) || "09:00");
  const [note, setNote] = useState(reminder?.note ?? "");
  const [trackId, setTrackId] = useState<number | null>(reminder?.track_id ?? null);
  const [jobId, setJobId] = useState<number | null>(reminder?.job_id ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const editing = reminder !== null;
  const done = reminder?.status === "archived";

  const save = async () => {
    if (busy) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(V3.s_d459485f);
      return;
    }
    const localValue = `${date}T${time}`;
    const stamp = resolveReminderStamp(localValue, initialInput, initialStamp);
    if (!stamp) {
      setError(V3.s_ade2563e);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const input = {
        title: cleanTitle,
        remind_at: stamp,
        kind,
        note: note.trim(),
        track_id: trackId,
        job_id: jobId,
        resume_id: reminder?.resume_id ?? null,
      };
      if (reminder) await updateReminder(db, reminder.id, input);
      else await createReminder(db, input);
      onDone(reminder ? V3.s_7750be1b : V3.s_7520ca07);
    } catch (err) {
      if (err instanceof ReminderInputError) setError(V3.s_4eb087b6);
      else setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const flipStatus = async () => {
    if (!reminder || acting) return;
    setActing(true);
    try {
      if (done) {
        await reopenReminder(db, reminder.id);
        onDone(V3.s_51a9089d);
      } else {
        await completeReminder(db, reminder.id);
        onDone(V3.s_86334973);
      }
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setActing(false);
    }
  };

  const remove = async () => {
    if (!reminder || acting) return;
    setActing(true);
    try {
      await deleteReminder(db, reminder.id);
      onDone(V3.s_ab5dd3b6);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setActing(false);
    }
  };

  const kindOptions = REMINDER_KIND_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
  }));
  const trackOptions = tracks.map((item) => ({ value: item.id, label: trackLabel(item) }));
  if (trackId !== null && !tracks.some((item) => item.id === trackId)) {
    trackOptions.unshift({ value: trackId, label: V3.t_ae1b710d(trackId) });
  }
  const jobOptions = jobs.map((item) => ({ value: item.id, label: jobLabel(item) }));
  if (jobId !== null && !jobs.some((item) => item.id === jobId)) {
    jobOptions.unshift({ value: jobId, label: V3.t_388c84b4(jobId) });
  }

  return (
    <Modal
      open
      title={editing ? V3.s_bae6ed16 : V3.s_5e477f53}
      width={580}
      onCancel={onClose}
      mask={{ closable: false }}
      footer={
        <div className="row between wrap">
          <div className="row wrap">
            {editing ? (
              <>
                <Button onClick={() => void flipStatus()} loading={acting} disabled={busy}>
                  {done ? V3.s_2c9246a4 : V3.s_1bf6db8d}
                </Button>
                <Popconfirm
                  title={V3.s_b3948ddb}
                  description={V3.s_1019c843}
                  okText={V3.s_3755f56f}
                  cancelText={V3.s_4d0b4688}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => void remove()}
                >
                  <Button danger disabled={busy || acting}>
                    {V3.s_252b43af}
                  </Button>
                </Popconfirm>
              </>
            ) : null}
          </div>
          <div className="row">
            <Button type="primary" loading={busy} disabled={acting} onClick={() => void save()}>
              {V3.s_a48ea550}
            </Button>
          </div>
        </div>
      }
    >
      <div className="drawerform">
        {error ? <Alert type="warning" showIcon title={error} /> : null}
        {done ? (
          <Alert type="info" showIcon title={V3.s_8de8792e} description={V3.s_336170d2} />
        ) : null}
        <div className="tf-grid">
          <label className="v3-field whole">
            <span>{V3.s_e9238464}</span>
            <Input
              value={title}
              placeholder={V3.s_5bdbc718}
              aria-label={V3.s_080cf7f0}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_e4e46c72}</span>
            <Select
              aria-label={V3.s_a808cfa7}
              value={kind}
              options={kindOptions}
              onChange={(value: ReminderKind) => setKind(value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_b6fed9af}</span>
            <Input
              type="date"
              aria-label={V3.s_1ce64935}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_89b4aa63}</span>
            <Input
              type="time"
              aria-label={V3.s_4f36c3b7}
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <label className="v3-field whole">
            <span>{V3.s_7326bdee}</span>
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 5 }}
              aria-label={V3.s_474ab4e1}
              placeholder={V3.s_048b170d}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {advanced ? (
            <>
              <label className="v3-field">
                <span>{V3.s_034530b4}</span>
                <Select
                  aria-label={V3.s_031e212a}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder={V3.s_59b95430}
                  value={trackId ?? undefined}
                  options={trackOptions}
                  onChange={(value?: number) => setTrackId(value ?? null)}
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
                  value={jobId ?? undefined}
                  options={jobOptions}
                  onChange={(value?: number) => setJobId(value ?? null)}
                />
              </label>
            </>
          ) : null}
        </div>
        <Button type="link" size="small" onClick={() => setAdvanced((value) => !value)}>
          {advanced ? V3.s_less_relations : V3.s_more_relations}
        </Button>
        <p className="tf-hint">{V3.s_7cf64ff1}</p>
      </div>
    </Modal>
  );
}
