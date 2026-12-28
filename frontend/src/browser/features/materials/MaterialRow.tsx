// SPDX-License-Identifier: Apache-2.0
/** One user_file row: all required metadata plus download/delete actions. */
import { DeleteOutlined, DownloadOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Button, Card, Tag } from "antd";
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
    <Card
      size="small"
      className="browser-materials-row"
      data-testid={`materials-row-${row.id}`}
      style={{ height: "100%" }}
      styles={{ body: { display: "flex", flexDirection: "column", gap: 12, height: "100%" } }}
    >
      <div className="browser-materials-row-main">
        <div className="browser-materials-name">
          <PaperClipOutlined aria-hidden="true" />
          <span className="browser-materials-name-text">{displayName}</span>
          <Tag color="blue">{materialSourceLabel(t, row.sourceType)}</Tag>
        </div>
        <dl className="browser-materials-meta">
          <dt>{t("browserMaterials.field.mime")}</dt>
          <dd>{row.mime}</dd>
          <dt>{t("browserMaterials.field.size")}</dt>
          <dd>{formatFileSize(row.size)}</dd>
          <dt>{t("browserMaterials.field.source")}</dt>
          <dd>
            {materialSourceLabel(t, row.sourceType)} <code>{row.sourceType || "—"}</code>
          </dd>
          <dt>{t("browserMaterials.field.sha256")}</dt>
          <dd>
            <code>{shortSha(row.sha256) || "—"}</code>
          </dd>
          <dt>{t("browserMaterials.field.createdAt")}</dt>
          <dd title={row.createdAt || undefined}>{formatStoredDate(row.createdAt, locale)}</dd>
        </dl>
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
    </Card>
  );
}
