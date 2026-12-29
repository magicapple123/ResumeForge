// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Job detail drawer (S08): real record fields, plus entries into editing, resume and AI flows. */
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
  onAi: (job: JobRecord) => void;
  onTrack: (job: JobRecord) => void;
}

export default function JobDetailDrawer({
  job,
  onClose,
  onEdit,
  onResume,
  onAi,
  onTrack,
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
      title={V3.s_77d6d48c}
      onClose={onClose}
      size={small ? "100%" : 490}
      destroyOnHidden
      footer={
        view ? (
          <div className="row end">
            <Button onClick={() => onEdit(view)}>{V3.s_2f458441}</Button>
            <Button type="primary" onClick={() => onResume(view)}>
              {V3.s_a3d7c524}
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
            <b>{view.salary || V3.s_f8ce506c}</b>
          </div>
          <h2>{V3.s_1b54982f}</h2>
          {view.keywords.length > 0 ? (
            <div className="row wrap">
              {view.keywords.map((keyword) => (
                <Tag key={keyword.name}>{keyword.name}</Tag>
              ))}
            </div>
          ) : null}
          <p style={{ whiteSpace: "pre-wrap" }}>{requirementText || V3.s_135a75e5}</p>
          <h2>{V3.s_e0361480}</h2>
          <p style={{ whiteSpace: "pre-wrap" }}>{view.note || V3.s_bc60089c}</p>
          <div className="row wrap">
            <LinkBtn className="self" onClick={() => onAi(view)}>
              {V3.s_84dc9e10}
              <ArrowRightOutlined />
            </LinkBtn>
            <LinkBtn className="self" onClick={() => onTrack(view)}>
              {V3.s_f77ba4ac}
              <ArrowRightOutlined />
            </LinkBtn>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
