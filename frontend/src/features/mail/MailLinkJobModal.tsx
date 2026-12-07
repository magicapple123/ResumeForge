// SPDX-License-Identifier: Apache-2.0
/** Manually link a job (or create a job draft from the mail); manual wins over recognition. */
import { Alert, Button, Checkbox, Input, Radio } from "antd";
import { useState } from "react";
import { listJobs } from "../../api/jobs";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useApi } from "../../hooks/useApi";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import type { JobList } from "../../types";
import MailModal from "./MailModal";

interface Props {
  submitting: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (payload: { jobId: number | null; createJob: boolean }) => void;
}

export default function MailLinkJobModal({ submitting, error, onClose, onSubmit }: Props) {
  useLocale();
  const [keyword, setKeyword] = useState("");
  const [jobId, setJobId] = useState<number | null>(null);
  const [createJob, setCreateJob] = useState(false);
  const jobs = useApi(() => listJobs({ keyword, page: 1, page_size: 20 }), [keyword]);
  const items: JobList[] = jobs.data?.items ?? [];
  const canSubmit = createJob || jobId !== null;

  return (
    <MailModal
      title={t("mail.link.title")}
      width={560}
      closable={!submitting}
      keyboard={!submitting}
      onCancel={submitting ? undefined : onClose}
      footer={[
        <Button
          key="save"
          type="primary"
          loading={submitting}
          disabled={!canSubmit || undefined}
          onClick={() => onSubmit({ jobId, createJob })}
        >
          {t("mail.link.submit")}
        </Button>,
      ]}
    >
      <p className="rf-mail-modal-intro">{t("mail.link.intro")}</p>
      <Input.Search
        className="rf-mail-job-search"
        value={keyword}
        placeholder={t("mail.link.searchPlaceholder")}
        aria-label={t("mail.link.searchPlaceholder")}
        onChange={(event) => setKeyword(event.target.value)}
        allowClear
      />
      <div className="rf-mail-job-list">
        {jobs.loading && items.length === 0 ? (
          <LoadingBlock tip={t("mail.loading.mail")} />
        ) : jobs.error ? (
          <Alert type="error" showIcon title={t("mail.link.loadFailed")} />
        ) : items.length === 0 ? (
          <EmptyState inline description={t("mail.link.empty")} />
        ) : (
          <Radio.Group
            className="rf-mail-radio-list"
            value={createJob ? null : jobId}
            onChange={(event) => {
              setJobId(Number(event.target.value));
              setCreateJob(false);
            }}
          >
            {items.map((job) => (
              <Radio key={job.id} value={job.id} className="rf-mail-job-option">
                <span className="rf-mail-job-option-copy">
                  <span className="rf-mail-job-option-company">{job.company}</span>
                  <span className="rf-mail-job-option-title">{job.title}</span>
                </span>
              </Radio>
            ))}
          </Radio.Group>
        )}
      </div>
      <label className="rf-mail-job-create">
        <Checkbox
          checked={createJob}
          onChange={(event) => {
            setCreateJob(event.target.checked);
            if (event.target.checked) setJobId(null);
          }}
        >
          {t("mail.link.createJob")}
        </Checkbox>
        <span className="rf-mail-check-desc">{t("mail.link.createJobHint")}</span>
      </label>
      {error ? <Alert type="error" showIcon title={error} /> : null}
    </MailModal>
  );
}
