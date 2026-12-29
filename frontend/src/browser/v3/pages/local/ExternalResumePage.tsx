// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 外部简历 /resumes/external — S58: paste text or import TXT/Markdown/JSON into a new resume. */
import { UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Segmented, Tag, Upload } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { createResumeFromProfile } from "../../../features/resumes/repository";
import { useV3 } from "../../ui/context";
import { Heading, LinkBtn, Panel } from "../../ui/primitives";
import {
  ImportError,
  buildFormatConfig,
  buildPasteImport,
  parseImportFile,
  type ImportedResume,
} from "./externalResumeImport";
import { utcNow } from "./localShared";
import "./local.css";

const MAX_FILE_BYTES = 4 * 1024 * 1024;

export default function ExternalResumePage() {
  const { go, open, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const [tab, setTab] = useState(V3.s_791b8545);
  const [title, setTitle] = useState(V3.s_3c993446);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const createFromImport = async (result: ImportedResume): Promise<boolean> => {
    setBusy(true);
    setError("");
    let createdId: number | null = null;
    try {
      const created = await createResumeFromProfile(db, {
        title: result.title.trim() || V3.s_3c993446,
        jobId: null,
        template: result.template,
        language: result.document.language === "en-US" ? "en-US" : "zh-CN",
        note: result.note,
      });
      createdId = created.id;
      await db.mutate(async (tx) => {
        await tx.run(
          "UPDATE resume_record SET content = ?, template = ?, format_config = ?, job_title = ?, company = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
          [
            JSON.stringify(result.document),
            result.template,
            buildFormatConfig(result),
            result.job,
            result.company,
            utcNow(),
            created.id,
          ],
        );
      });
      message.success(V3.s_b66161e8);
      refresh();
      go(`/resumes/edit?resume_id=${created.id}`);
      return true;
    } catch (err) {
      if (createdId !== null) {
        try {
          await db.mutate(async (tx) => {
            await tx.run("DELETE FROM resume_record WHERE id = ?", [createdId]);
          });
        } catch {
          // Leaving nothing usable behind is best-effort; the error below still surfaces.
        }
      }
      setError(errorText(t, err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createFromPaste = async () => {
    if (busy) return;
    if (!title.trim()) {
      setError(V3.s_791d8fee);
      return;
    }
    if (!text.trim()) {
      setError(V3.s_173728e5);
      return;
    }
    await createFromImport(buildPasteImport(title, text));
  };

  const importFile = async (file: File) => {
    setError("");
    let result: ImportedResume;
    try {
      if (file.size > MAX_FILE_BYTES) throw new ImportError(V3.s_98fd200a);
      const buffer = await file.arrayBuffer();
      let content: string;
      try {
        content = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        throw new ImportError(V3.s_a2fcbc59);
      }
      if (!content.trim()) throw new ImportError(V3.s_d41d6b05);
      result = parseImportFile(file.name, content);
    } catch (err) {
      setError(err instanceof ImportError ? err.message : V3.s_1b9ce77d);
      return;
    }
    await createFromImport(result);
  };

  return (
    <>
      <Heading
        title={V3.s_3c993446}
        extra={<LinkBtn onClick={() => go("/resumes")}>{V3.s_98477939}</LinkBtn>}
      />
      <Panel title={V3.s_e24ead18}>
        <div className="stack padded">
          <Segmented
            className="self"
            options={[V3.s_791b8545, V3.s_c8a69b6f]}
            value={tab}
            onChange={(value) => {
              setTab(String(value));
              setError("");
            }}
          />
          {tab === V3.s_791b8545 ? (
            <>
              <Input
                aria-label={V3.s_95b3e453}
                placeholder={V3.s_95b3e453}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
              <Input.TextArea
                aria-label={V3.s_01c20a17}
                placeholder={V3.s_03ee8ae4}
                rows={8}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              <Button
                className="self"
                type="primary"
                loading={busy}
                disabled={!text.trim() || !title.trim()}
                onClick={() => void createFromPaste()}
              >
                {V3.s_04db4a17}
              </Button>
            </>
          ) : (
            <>
              <p>{V3.s_d2e99296}</p>
              <Upload
                accept=".md,.txt,.json"
                showUploadList={false}
                beforeUpload={(file) => {
                  void importFile(file);
                  return false;
                }}
              >
                <Button icon={<UploadOutlined />} loading={busy}>
                  {V3.s_d2e694c8}
                </Button>
              </Upload>
              <small>{V3.s_fc4c640d}</small>
            </>
          )}
          {error ? <Alert type="warning" showIcon title={error} /> : null}
          <div className="rule row wrap">
            <Tag>{V3.s_875cda85}</Tag>
            <LinkBtn onClick={() => open("desktop")}>{V3.s_7d14a49d}</LinkBtn>
          </div>
        </div>
      </Panel>
    </>
  );
}
