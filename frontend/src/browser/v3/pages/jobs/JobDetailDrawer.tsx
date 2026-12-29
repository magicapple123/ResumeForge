// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Lite job detail drawer: real record fields and entries into job-bound workflows. */
import { ArrowRightOutlined } from "@ant-design/icons";
import { Button, Drawer, Tag } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { jobTypeLabel } from "../../../features/jobs/jobFields";
import type { JobRecord } from "../../../features/jobs/repository";
import { useV3 } from "../../ui/context";
import { LinkBtn } from "../../ui/primitives";
import { JobStatusTag } from "./jobUi";

export interface JobDetailDrawerProps {
  job: JobRecord | null;
  onClose: () => void;
  onEdit: (job: JobRecord) => void;
  onResume: (job: JobRecord) => void;
  onAnalyze: (job: JobRecord) => void;
  onMatch: (job: JobRecord) => void;
  onBank: (job: JobRecord) => void;
  onMock: (job: JobRecord) => void;
}

export default function JobDetailDrawer({
  job,
  onClose,
  onEdit,
  onResume,
  onAnalyze,
  onMatch,
  onBank,
  onMock,
}: JobDetailDrawerProps) {
  const { t } = useI18n();
  const { small } = useV3();
  // Keep the last job on screen while the drawer slides out, but never delay showing a new one.
  const [last, setLast] = useState<JobRecord | null>(job);
  useEffect(() => {
    if (job) setLast(job);
  }, [job]);
  const view = job ?? last;
  const meta = view
    ? [view.company, view.location, jobTypeLabel(view.job_type, t)].filter(Boolean).join(" · ")
    : "";
  const requirementText = view
    ? [view.description, view.requirements].filter(Boolean).join("\n")
    : "";
  return (
    <Drawer
      open={job !== null}
      title={V3.lite_job_detail}
      onClose={onClose}
      size={small ? "100%" : 520}
      destroyOnHidden
      footer={
        view ? (
          <div className="row end wrap">
            <Button onClick={() => onEdit(view)}>{V3.lite_job_edit}</Button>
            <Button type="primary" onClick={() => onResume(view)}>
              {V3.lite_job_create_resume}
            </Button>
          </div>
        ) : null
      }
    >
      {view ? (
        <div className="stack">
          <div>
            <h1>{view.title}</h1>
            <p>{meta}</p>
          </div>
          <div className="row wrap">
            <JobStatusTag value={view.status} />
            <b className="wage">{view.salary}</b>
          </div>
          <h2>{V3.lite_job_requirements}</h2>
          {view.keywords.length > 0 ? (
            <div className="row wrap">
              {view.keywords.map((keyword) => (
                <Tag key={keyword.name}>{keyword.name}</Tag>
              ))}
            </div>
          ) : null}
          <p style={{ whiteSpace: "pre-wrap" }}>{requirementText || V3.lite_job_no_text}</p>
          <h2>{V3.lite_job_note}</h2>
          <p style={{ whiteSpace: "pre-wrap" }}>{view.note || V3.lite_job_no_note}</p>
          <div className="row wrap">
            <LinkBtn onClick={() => onAnalyze(view)}>
              {V3.lite_jd_analysis} <ArrowRightOutlined />
            </LinkBtn>
            <LinkBtn onClick={() => onMatch(view)}>
              {V3.lite_match_analysis} <ArrowRightOutlined />
            </LinkBtn>
            <LinkBtn onClick={() => onBank(view)}>
              {V3.lite_job_generate_bank} <ArrowRightOutlined />
            </LinkBtn>
            <LinkBtn onClick={() => onMock(view)}>
              {V3.lite_job_mock} <ArrowRightOutlined />
            </LinkBtn>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
