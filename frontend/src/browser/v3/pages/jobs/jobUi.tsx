// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Small shared job widgets: filter option lists, status tag, favorite star and link helpers. */
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { JOB_STATUS_OPTIONS, JOB_TYPE_OPTIONS } from "../../../../types/job";
import { jobStatusColor, jobStatusLabel } from "../../../features/jobs/jobFields";
import { setJobFavorite, type JobRecord } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { Ico } from "../../ui/primitives";

/** First option of every filter: "no filter". */
export const ALL_TYPE = V3.s_fa6968d9;
export const ALL_STATUS = V3.s_1a4c26d9;

/** Filter options come from the real stored job_type / status values (never hard-coded). */
export const TYPE_FILTERS: readonly string[] = [ALL_TYPE, ...JOB_TYPE_OPTIONS.map((o) => o.label)];
export const STATUS_FILTERS: readonly string[] = [
  ALL_STATUS,
  ...JOB_STATUS_OPTIONS.map((o) => o.label),
];

/** Deep links only accept positive integer ids; anything else behaves as "no link". */
export function parseJobId(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Sort/display timestamp: posted date first, falling back to last edit time. */
export function jobDate(job: JobRecord): string {
  const raw = job.posted_at || job.updated_at || job.created_at || "";
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return m ? m[1] : raw;
}

/** Real stored status rendered with the shared job status colours. */
export function JobStatusTag({ value }: { value: string }) {
  const { t } = useI18n();
  return (
    <Tag color={jobStatusColor(value)} bordered={false}>
      {jobStatusLabel(value, t)}
    </Tag>
  );
}

/** Favorite toggle: `setJobFavorite` only touches the mark, so `updated_at` stays put. */
export function JobStar({ job }: { job: JobRecord }) {
  const platform = useBrowserPlatform();
  const { refresh, message } = useV3();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setJobFavorite(platform.db, job.id, !job.favorite);
      refresh();
      message.success(job.favorite ? V3.s_0fc87e83 : V3.s_2d2cdabf);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Ico
      title={job.favorite ? V3.s_26acae04 : V3.s_d07cee78}
      onClick={() => void toggle()}
      loading={busy || undefined}
    >
      {job.favorite ? <StarFilled className="v3-star" /> : <StarOutlined />}
    </Ico>
  );
}
