// SPDX-License-Identifier: Apache-2.0
/** One user_file row: all required metadata plus download/delete actions. */
import { DeleteOutlined, DownloadOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Button, Tag } from "antd";
import { materialSourceLabel, type Translate } from "./display";
import { formatFileSize, formatStoredDate, shortSha } from "./format";
import type { MaterialRecord } from "./repository";

interface Props {
  row: MaterialRecord;
  t: Translate;
  locale: string;
  downloading: boolean;
  downloadDisabled: boolean;
  deleteDisabled: boolean;
  onDownload: (row: MaterialRecord) => void;
  onDelete: (row: MaterialRecord) => void;
}

export default function MaterialRow({
  row,
  t,
  locale,
  downloading,
  downloadDisabled,
  deleteDisabled,
  onDownload,
  onDelete,
}: Props) {
  const displayName = row.originalName || row.diskName;
  return (
    <article className="browser-materials-row" data-testid={`materials-row-${row.id}`}>
      <div className="browser-materials-row-main">
        <div className="browser-materials-name">
          <PaperClipOutlined aria-hidden="true" />
          <span>{displayName}</span>
          <Tag>{materialSourceLabel(t, row.sourceType)}</Tag>
        </div>
        <div className="browser-materials-meta">
          <span>
            {t("browserMaterials.field.mime")}: {row.mime}
          </span>
          <span>
            {t("browserMaterials.field.size")}: {formatFileSize(row.size)}
          </span>
          <span>
            {t("browserMaterials.field.source")}: {materialSourceLabel(t, row.sourceType)}{" "}
            <code>{row.sourceType || "—"}</code>
          </span>
          <span>
            {t("browserMaterials.field.sha256")}: <code>{shortSha(row.sha256) || "—"}</code>
          </span>
          <span title={row.createdAt || undefined}>
            {t("browserMaterials.field.createdAt")}: {formatStoredDate(row.createdAt, locale)}
          </span>
        </div>
      </div>
      <div className="browser-materials-actions">
        <Button
          icon={<DownloadOutlined />}
          loading={downloading}
          disabled={downloadDisabled || undefined}
          onClick={() => onDownload(row)}
          aria-label={t("browserMaterials.download.aria", { name: displayName })}
          className="bp-touch-target"
          data-testid={`materials-download-${row.id}`}
        >
          {t("browserMaterials.download.button")}
        </Button>
        <Button
          danger
          icon={<DeleteOutlined />}
          disabled={deleteDisabled || undefined}
          onClick={() => onDelete(row)}
          aria-label={t("browserMaterials.delete.aria", { name: displayName })}
          className="bp-touch-target"
          data-testid={`materials-delete-${row.id}`}
        >
          {t("browserMaterials.delete.button")}
        </Button>
      </div>
    </article>
  );
}
