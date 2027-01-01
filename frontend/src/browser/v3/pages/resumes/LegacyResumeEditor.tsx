// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Legacy/unknown-shape resume view: metadata-only edits, raw export, explicit conversion. */
import { Alert, Button, Input } from "antd";
import { useState } from "react";
import { useBrowserPlatform } from "../../../platform/context";
import { updateResume } from "../../../features/resumes/repository";
import { createResume } from "./resumeStore";
import { useV3 } from "../../ui/context";
import { downloadContent, resumeFileName } from "./resumeExport";
import { DEFAULT_STYLE, emptyWork, type Work } from "./workbenchTypes";
import { loadProfileRows, sourceWork } from "./workbenchSource";

interface Props {
  record: { id: number; raw: string; title: string; revision: number };
  onClose: () => void;
}

export default function LegacyResumeEditor({ record, onClose }: Props) {
  const platform = useBrowserPlatform();
  const { message, go } = useV3();
  const [title, setTitle] = useState(record.title);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const saveMeta = async () => {
    if (!title.trim()) {
      message.warning(V3.s_06ca9c13);
      return;
    }
    setBusy(true);
    try {
      await updateResume(
        platform.db,
        { id: record.id },
        {
          title: title.trim(),
          jobId: null,
          template: "classic",
          language: "zh-CN",
          note,
          document: null,
        },
      );
      message.success(V3.s_a2547410);
    } catch {
      message.error(V3.s_18b4e26f);
    } finally {
      setBusy(false);
    }
  };

  const convert = async () => {
    setBusy(true);
    try {
      const rows = await loadProfileRows(platform.db);
      const source = sourceWork(rows);
      const doc = rows.length ? source.doc : emptyWork(title.trim() || V3.s_044e9c23).doc;
      const work: Work = {
        ...emptyWork(title.trim() || V3.s_044e9c23),
        title: (title.trim() || V3.s_044e9c23) + V3.s_8176622d,
        doc,
        style: { ...DEFAULT_STYLE },
      };
      const created = await createResume(platform.db, work, null);
      message.success(V3.s_c8051a3f);
      go(`/resumes/edit?resume_id=${created.id}`);
    } catch {
      message.error(V3.s_a51e4310);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ padding: 20, maxWidth: 760, margin: "0 auto" }}>
      <Alert type="warning" showIcon title={V3.s_bdfc46b3} description={V3.s_fc99dc40} />
      <label className="stack tight">
        {V3.s_c410c1d8}
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="stack tight">
        {V3.s_f505cefb}
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row wrap">
        <Button type="primary" loading={busy || undefined} onClick={() => void saveMeta()}>
          {V3.s_d903e48b}
        </Button>
        <Button
          onClick={() =>
            downloadContent(
              resumeFileName({ title } as Work, "json"),
              record.raw,
              "application/json",
            )
          }
        >
          {V3.s_b06a249a}
        </Button>
        <Button loading={busy || undefined} onClick={() => void convert()}>
          {V3.s_78ab45fc}
        </Button>
        <Button onClick={onClose}>{V3.s_98477939}</Button>
      </div>
      <div className="wbbox">
        <b>{V3.s_21f14f15}</b>
        <pre style={{ whiteSpace: "pre-wrap", maxHeight: 320, overflow: "auto", margin: 0 }}>
          {record.raw}
        </pre>
      </div>
    </div>
  );
}
