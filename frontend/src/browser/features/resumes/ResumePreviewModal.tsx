// SPDX-License-Identifier: Apache-2.0
/**
 * Read-only preview modal with print-to-PDF, HTML/Markdown/JSON export and the AI polish entry.
 * Print uses a body-level print root so only the resume paper is printed (app shell hidden by CSS).
 */
import { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Alert, App, Button, Modal, Typography } from "antd";
import {
  CodeOutlined,
  FileMarkdownOutlined,
  FileTextOutlined,
  PrinterOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../../i18n/i18nContext";
import { errorText } from "../../ui/errorText";
import { downloadBlob } from "../../ui/download";
import type { ResumeRecordRow } from "./repository";
import { resumeAiPolishPath } from "./resumeLinks";
import {
  renderResumeHtml,
  renderResumeJson,
  renderResumeMarkdown,
  resumeExportFileName,
  serializeRawResumeJson,
  type ResumeExportExtension,
} from "./exportResume";
import ResumePreview from "./ResumePreview";

export default function ResumePreviewModal({
  record,
  onClose,
}: {
  record: ResumeRecordRow;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const doc = record.document;
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const finish = () => {
      document.body.classList.remove("resume-printing");
      setPrinting(false);
    };
    window.addEventListener("afterprint", finish);
    const media = typeof window.matchMedia === "function" ? window.matchMedia("print") : null;
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (!event.matches) finish();
    };
    media?.addEventListener?.("change", onMediaChange);
    return () => {
      window.removeEventListener("afterprint", finish);
      media?.removeEventListener?.("change", onMediaChange);
      document.body.classList.remove("resume-printing");
    };
  }, []);

  const handlePrint = () => {
    if (!doc) return;
    flushSync(() => setPrinting(true));
    document.body.classList.add("resume-printing");
    window.print();
  };

  const handleExport = (kind: ResumeExportExtension) => {
    try {
      let content = "";
      let mime = "text/plain;charset=utf-8";
      if (kind === "json") {
        content = doc ? renderResumeJson(doc) : serializeRawResumeJson(record.rawContent);
        mime = "application/json;charset=utf-8";
      } else if (doc && kind === "html") {
        content = renderResumeHtml(doc, { template: record.template, title: record.title });
        mime = "text/html;charset=utf-8";
      } else if (doc) {
        content = renderResumeMarkdown(doc);
        mime = "text/markdown;charset=utf-8";
      } else {
        return;
      }
      const name = resumeExportFileName(record.title, record.template, kind);
      downloadBlob(new Blob([content], { type: mime }), name);
      message.success(t("browserResumes.toast.exported", { name }));
    } catch (err) {
      message.error(errorText(t, err));
    }
  };

  const exportJsonButton = (
    <Button
      icon={<CodeOutlined />}
      className="resume-touch"
      data-testid="resume-export-json"
      onClick={() => handleExport("json")}
    >
      {t("browserResumes.preview.exportJson")}
    </Button>
  );

  return (
    <>
      <Modal
        open
        title={t("browserResumes.preview.title")}
        onCancel={onClose}
        footer={null}
        width={920}
        styles={{ body: { maxHeight: "calc(100vh - 170px)", overflowY: "auto" } }}
      >
        <div className="resume-preview-modal-body" data-testid="resume-preview-modal">
          {doc ? (
            <>
              <div className="resume-preview-toolbar">
                <div className="resume-preview-toolbar-main">
                  <Button
                    type="primary"
                    icon={<PrinterOutlined />}
                    className="resume-touch"
                    data-testid="resume-print-button"
                    onClick={handlePrint}
                  >
                    {t("browserResumes.preview.print")}
                  </Button>
                  <Button
                    icon={<FileTextOutlined />}
                    className="resume-touch"
                    data-testid="resume-export-html"
                    onClick={() => handleExport("html")}
                  >
                    {t("browserResumes.preview.exportHtml")}
                  </Button>
                  <Button
                    icon={<FileMarkdownOutlined />}
                    className="resume-touch"
                    data-testid="resume-export-md"
                    onClick={() => handleExport("md")}
                  >
                    {t("browserResumes.preview.exportMd")}
                  </Button>
                  {exportJsonButton}
                </div>
                <Button
                  icon={<RobotOutlined />}
                  className="resume-touch"
                  data-testid="resume-ai-polish"
                  onClick={() => navigate(resumeAiPolishPath(record.id))}
                >
                  {t("browserResumes.action.aiPolish")}
                </Button>
              </div>
              <Typography.Text type="secondary" className="resume-preview-hint">
                {t("browserResumes.preview.printHint")}
              </Typography.Text>
              <div className="resume-preview-stage" data-testid="resume-preview-stage">
                <ResumePreview
                  document={doc}
                  template={record.template}
                  testId="resume-preview-document"
                />
              </div>
            </>
          ) : (
            <>
              <Alert
                type="warning"
                showIcon
                data-testid="resume-non-v2-notice"
                title={t("browserResumes.preview.nonV2Title")}
                description={t("browserResumes.preview.nonV2Body")}
              />
              <div className="resume-preview-toolbar resume-raw-toolbar">{exportJsonButton}</div>
              <Typography.Text type="secondary">
                {t("browserResumes.preview.rawLabel")}
              </Typography.Text>
              <pre className="resume-raw-json" data-testid="resume-preview-raw">
                {serializeRawResumeJson(record.rawContent)}
              </pre>
            </>
          )}
        </div>
      </Modal>
      {printing && doc
        ? createPortal(
            <div className="resume-print-root" aria-hidden="true">
              <ResumePreview document={doc} template={record.template} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
