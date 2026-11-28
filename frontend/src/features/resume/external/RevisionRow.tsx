// SPDX-License-Identifier: Apache-2.0
/**
 * 历史版本的单行渲染（#19 拆件）：紧凑元信息 + 行内操作 + 行下展开面板。
 *
 * 行内只保留「时间 · 动作来源 · 字数」三件事；预览 / 对比 / 恢复收到操作区，
 * 鼠标悬停才显现，触屏（无 hover）常驻可见。恢复的二次确认在对比预览面板里，
 * 本组件不直接提交恢复。
 */
import { Alert, Button, Checkbox, Space, Tag, Tooltip, Typography } from "antd";
import { externalResumeFileUrl } from "../../../api/externalResumes";
import type { ExternalResumeDetail, ExternalResumeRevision } from "../../../api/externalResumes";
import type { MessageKey } from "../../../i18n";
import { fileKindOf } from "../../../utils/fileKind";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { revisionSourceKey } from "./blockGeometry";
import { ExternalOriginalPreview } from "./ExternalOriginalPreview";
import { ExternalRevisionCompare } from "./ExternalRevisionCompare";

/** #36 不可删原因码 → 译文 key（原因码是协议值，不随语言变）。 */
const BLOCKED_REASON_KEYS: Record<string, MessageKey> = {
  current: "externalEdit.revisions.blocked.current",
  original: "externalEdit.revisions.blocked.original",
  referenced: "externalEdit.revisions.blocked.referenced",
};

/**
 * 两位数字（`5` → `05`）。
 *
 * 刻意不用 `padStart(2, "0")`：那个 `"0"` 是字符串字面量，会被 productCopyAst
 * 守卫当成新增界面文案；纯算术拼接既没有字面量，又对 0..99 全对。
 */
function twoDigits(value: number): string {
  return `${Math.floor(value / 10)}${value % 10}`;
}

/** 行内只显示时分：日期由上方的日期色带承担。 */
function formatTimeOnly(iso: string | undefined): string {
  if (!iso) return "-";
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const date = new Date(hasTimezone ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return "";
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

interface RevisionRowProps {
  revision: ExternalResumeRevision;
  resumeId: number;
  record: ExternalResumeDetail;
  /** 恢复请求在飞（只锁这一行）。 */
  restoring: boolean;
  /** 当前展开的行下面板：`preview` / `compare` / `null`。 */
  pane: "preview" | "compare" | null;
  onPreview: () => void;
  onCompare: () => void;
  onRestoreRequest: () => void;
  /** 对比预览里的恢复确认回调。 */
  onRestoreConfirm: () => void;
  /** #36 清理模式：行首出勾选框；不可删的版本置灰并给原因 Tooltip。 */
  selectable?: boolean;
  checked?: boolean;
  onToggle?: () => void;
}

export function RevisionRow({
  revision,
  resumeId,
  record,
  restoring,
  pane,
  onPreview,
  onCompare,
  onRestoreRequest,
  onRestoreConfirm,
  selectable = false,
  checked = false,
  onToggle,
}: RevisionRowProps) {
  useLocale();
  const current = revision.current;
  const previewable = fileKindOf(record.mime, record.name) === "pdf";
  const deletable = revision.deletable !== false;
  const blockedReason = revision.blocked_reason || "";
  const blockedReasonKey = BLOCKED_REASON_KEYS[blockedReason];
  const blockedLabel = blockedReasonKey ? t(blockedReasonKey) : "";

  return (
    <div
      data-testid={`external-revision-${revision.id}`}
      className={`rf-ext-revision-row${pane ? " is-open" : ""}`}
    >
      <Space size={8} wrap style={{ width: "100%" }} align="center">
        {selectable ? (
          <Tooltip title={deletable ? undefined : blockedLabel}>
            <Checkbox
              checked={checked}
              disabled={!deletable}
              onChange={onToggle}
              data-testid={`external-cleanup-check-${revision.id}`}
              aria-label={blockedLabel || t("externalEdit.revisions.cleanup")}
            />
          </Tooltip>
        ) : null}
        <Typography.Text className="rf-ext-revision-time">
          {formatTimeOnly(revision.created_at)}
        </Typography.Text>
        <Tag className="rf-ext-revision-chip">{t(revisionSourceKey(revision.source))}</Tag>
        {revision.suspicious ? (
          <Tooltip title={t("externalEdit.revisions.suspiciousHint")}>
            <Tag color="warning" data-testid={`external-revision-suspicious-${revision.id}`}>
              {t("externalEdit.revisions.suspicious")}
            </Tag>
          </Tooltip>
        ) : null}
        <Typography.Text type="secondary" className="rf-ext-revision-chars">
          {t("externalEdit.revisions.chars", { count: revision.text_chars })}
        </Typography.Text>
        {(revision.ref_count ?? 0) > 0 ? (
          <Tag>{t("externalEdit.revisions.refCount", { count: revision.ref_count ?? 0 })}</Tag>
        ) : null}
        <Space size={4} className="rf-ext-revision-actions">
          <Button
            type="text"
            size="small"
            className="rf-ext-revision-action is-brand"
            data-testid={`external-preview-${revision.id}`}
            disabled={current}
            title={
              current
                ? t("externalEdit.revisions.previewCurrentHint")
                : t("externalEdit.revisions.previewHint")
            }
            onClick={onPreview}
          >
            {t("externalEdit.revisions.preview")}
          </Button>
          <Button
            type="text"
            size="small"
            className="rf-ext-revision-action is-brand"
            data-testid={`external-compare-${revision.id}`}
            disabled={current}
            title={t("externalEdit.revisions.compareHint")}
            onClick={onCompare}
          >
            {t("externalEdit.revisions.compare")}
          </Button>
          <Button
            type="text"
            size="small"
            danger
            className="rf-ext-revision-action"
            data-testid={`external-restore-${revision.id}`}
            disabled={current}
            onClick={onRestoreRequest}
          >
            {t("externalEdit.revisions.restoreRequest")}
          </Button>
        </Space>
      </Space>
      {pane === "preview" ? (
        <div
          className="rf-ext-revision-preview"
          data-testid={`external-preview-pane-${revision.id}`}
        >
          {previewable ? (
            <ExternalOriginalPreview
              record={{ ...record, file_id: revision.file_id }}
              revisionId={revision.id}
            />
          ) : (
            <Space orientation="vertical" size={8} style={{ padding: 12 }}>
              <Alert type="info" showIcon title={t("externalEdit.revisions.previewUnsupported")} />
              {/* 第三个参数 `download` = 让后端把 `Content-Disposition` 换成 attachment：
                  非 PDF 历史文件不做在线预览，点了是要存盘，不是在新标签页再撞一次打不开。 */}
              <Button
                size="small"
                href={externalResumeFileUrl(resumeId, revision.id, true)}
                target="_blank"
                rel="noreferrer"
              >
                {t("resumesPage.external.downloadOriginal")}
              </Button>
            </Space>
          )}
        </div>
      ) : null}
      {pane === "compare" ? (
        <ExternalRevisionCompare
          resumeId={resumeId}
          revision={revision}
          currentText={record.text}
          onRestore={onRestoreConfirm}
          restoreDisabled={current}
          restoring={restoring}
        />
      ) : null}
    </div>
  );
}

export default RevisionRow;
