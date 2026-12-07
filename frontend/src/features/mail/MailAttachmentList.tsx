// SPDX-License-Identifier: Apache-2.0
/** Received attachments: large file-type icon, name, meta and an outlined download action. */
import {
  CalendarOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FileUnknownOutlined,
  FileWordOutlined,
  FileZipOutlined,
} from "@ant-design/icons";
import { Button } from "antd";
import type { ReactNode } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_ATTACHMENT_SOURCE_KEYS, formatMailSize } from "./mailLabels";
import type { MailAttachment } from "./types";

interface Props {
  attachments: MailAttachment[];
  onDownload: (attachment: MailAttachment) => void;
}

function fileKindIcon(attachment: MailAttachment): ReactNode {
  const name = attachment.filename.toLowerCase();
  const mime = attachment.content_type.toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name)) {
    return <FileImageOutlined />;
  }
  if (mime.includes("pdf") || name.endsWith(".pdf")) return <FilePdfOutlined />;
  if (mime.includes("word") || /\.docx?$/.test(name)) return <FileWordOutlined />;
  if (mime.includes("excel") || mime.includes("spreadsheet") || /\.xlsx?$/.test(name)) {
    return <FileExcelOutlined />;
  }
  if (mime.includes("calendar") || name.endsWith(".ics")) return <CalendarOutlined />;
  if (mime.includes("zip") || mime.includes("compressed") || /\.(zip|rar|7z|tar|gz)$/.test(name)) {
    return <FileZipOutlined />;
  }
  if (mime.startsWith("text/") || /\.(txt|md|csv)$/.test(name)) return <FileTextOutlined />;
  return <FileUnknownOutlined />;
}

export default function MailAttachmentList({ attachments, onDownload }: Props) {
  useLocale();
  if (attachments.length === 0) return null;
  return (
    <section
      className="rf-mail-attachments"
      aria-label={t("mail.reader.attachments", { count: attachments.length })}
    >
      <h3 className="rf-mail-attachments-title">
        {t("mail.reader.attachments", { count: attachments.length })}
      </h3>
      <ul className="rf-mail-attachment-rows">
        {attachments.map((attachment) => (
          <li key={attachment.id} className="rf-mail-attachment-row">
            <span className="rf-mail-attachment-icon" aria-hidden="true">
              {fileKindIcon(attachment)}
            </span>
            <span className="rf-mail-attachment-copy">
              <span className="rf-mail-attachment-name">{attachment.filename}</span>
              <span className="rf-mail-attachment-meta">
                {t(MAIL_ATTACHMENT_SOURCE_KEYS[attachment.source])} ·{" "}
                {formatMailSize(attachment.size_bytes)}
              </span>
            </span>
            <Button
              className="rf-mail-attachment-download"
              disabled={!attachment.can_download || undefined}
              onClick={() => onDownload(attachment)}
            >
              {t("mail.reader.download")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
