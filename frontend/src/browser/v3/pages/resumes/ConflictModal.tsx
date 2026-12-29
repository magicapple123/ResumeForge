// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Save-conflict recovery dialog: reload latest, save a copy, or keep the draft. */
import { Button, Modal } from "antd";
import { useState } from "react";
import type { MessageInstance } from "antd/es/message/interface";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { LinkBtn } from "../../ui/primitives";
import { createResume, fetchResumeRow, workFromRow, type LoadedResume } from "./resumeStore";
import type { Work } from "./workbenchTypes";

interface Props {
  db: BrowserDatabasePort;
  recordId: number | null;
  jobId: number | null;
  work: Work;
  message: MessageInstance;
  onReloaded: (loaded: LoadedResume) => Promise<void>;
  onSavedCopy: (id: number, work: Work, revision: number) => Promise<void>;
  onClose: () => void;
}

export default function ConflictModal({
  db,
  recordId,
  jobId,
  work,
  message,
  onReloaded,
  onSavedCopy,
  onClose,
}: Props) {
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    if (!recordId) return;
    setBusy(true);
    try {
      await db.reload();
      const row = await fetchResumeRow(db, recordId);
      if (!row) {
        message.error(V3.s_825f55dc);
        return;
      }
      await onReloaded(workFromRow(row));
      message.success(V3.s_d7be7b8c);
    } catch {
      message.error(V3.s_84dbbe16);
    } finally {
      setBusy(false);
    }
  };

  const saveCopy = async () => {
    setBusy(true);
    try {
      // Load the latest persisted snapshot first so the new copy does not overwrite another tab.
      await db.reload();
      const copy = { ...work, title: work.title + V3.s_c05b21e2 };
      const created = await createResume(db, copy, jobId);
      await onSavedCopy(created.id, copy, created.revision);
      message.success(V3.s_f036d499);
    } catch {
      message.error(V3.s_bee951a2);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={V3.s_e04f6b8c} onCancel={onClose} footer={null}>
      <div className="stack">
        <p>{V3.s_0f036471}</p>
        <div className="row wrap">
          <Button
            loading={busy || undefined}
            disabled={!recordId || undefined}
            onClick={() => void reload()}
          >
            {V3.s_8092278a}
          </Button>
          <Button loading={busy || undefined} onClick={() => void saveCopy()}>
            {V3.s_cbb7726b}
          </Button>
          <Button disabled={busy || undefined} onClick={onClose}>
            {V3.s_22583478}
          </Button>
        </div>
        <div className="muted">{V3.s_a735b503}</div>
        <div>
          <LinkBtn
            onClick={() => {
              void navigator.clipboard
                ?.writeText(JSON.stringify({ work, format: "rf-draft" }))
                .then(() => message.success(V3.s_c3da266d))
                .catch(() => message.info(V3.s_8af90b28));
            }}
          >
            {V3.s_147aa341}
          </LinkBtn>
        </div>
      </div>
    </Modal>
  );
}
