// SPDX-License-Identifier: Apache-2.0
/**
 * 链接导入的结果列表（#7）：一条岗位一块，**纵向**排列、按输入来源分组。
 *
 * 为什么不再用宽表：列数一多，最右的「视觉重抓 / 删除」就要横滑才能点到（2026-12-04
 * 实机截图 `import-reference-layout.png`）。横滑既藏了主操作，又在 390px 窄屏上彻底不可用。
 *
 * 现在的层次：
 * - 首层（一行放得下就一行）：勾选、岗位名、公司、必要状态、「视觉重抓」、展开、删除；
 * - 展开后：地点/薪资/岗位类型/状态/发布时间、来源链接、原文摘要、长文本字段可编辑。
 */
import { Button, Checkbox, Input, Popconfirm, Tag, Tooltip, Typography } from "antd";
import { CameraOutlined, DownOutlined, RightOutlined } from "@ant-design/icons";
import { useId, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { FieldState } from "./importFromUrlApi";
import { FieldCell, stateHintKey } from "./ImportFromUrlPreviewTable";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import { ImportUrlSummaryBlock } from "./ImportUrlSummaryBlock";
import type { RunnerItem } from "./importUrlQueue";

/** 同一来源链接下的岗位（列表页一次能出 20 条，分组后才看得出"哪条链接出的这几条"）。 */
export interface ResultGroup {
  sourceItemId: number;
  lineNo: number;
  url: string;
  rows: EditableRow[];
}

interface Props {
  rows: EditableRow[];
  /** 逐链接进度项：用来给分组配"第几行 / 哪个地址"。 */
  items: RunnerItem[];
  selectedKeys: number[];
  onSelectedChange: (keys: number[]) => void;
  onEdit: (key: number, field: string, value: string) => void;
  onRemove: (key: number) => void;
  /**
   * 「视觉重抓」：不传就不渲染这个按钮（单测/其它复用场景保持原样）。
   * 点击先经 Popconfirm 说明"截图会发给当前配置的模型"，确认后才由调用方发请求。
   */
  onVisualRecapture?: (key: number) => void;
  /** 正在视觉重抓的行 key（按钮 loading）。 */
  visualBusyKeys?: number[];
  /** 已有待审阅视觉结果的行 key（首层给一枚「待审阅」标记）。 */
  reviewKeys?: number[];
}

/** 展开区里的普通字段（单行输入）。 */
function PlainField({
  label,
  value,
  state,
  marked,
  onChange,
  extra,
}: {
  label: string;
  value: string;
  state: FieldState | undefined;
  marked: boolean;
  onChange: (value: string) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="jobs-import-result-field">
      <span className="jobs-import-result-label">{label}</span>
      <FieldCell value={value} state={state} onChange={onChange} marked={marked} label={label} />
      {extra}
    </div>
  );
}

/** 长文本字段（职责/要求/其他）：容器里换行，不截断成一行。 */
function LongField({
  label,
  value,
  state,
  marked,
  onChange,
}: {
  label: string;
  value: string;
  state: FieldState | undefined;
  marked: boolean;
  onChange: (value: string) => void;
}) {
  const hint = stateHintKey(state);
  return (
    <div className="jobs-import-result-field is-wide">
      <span className="jobs-import-result-label">
        {label}
        {marked ? (
          <Tag color="gold" className="jobs-import-cell-mark">
            {t("jobsImport.tag.visualFilled")}
          </Tag>
        ) : null}
      </span>
      <Input.TextArea
        size="small"
        value={value}
        autoSize={{ minRows: 2, maxRows: 8 }}
        placeholder={hint ? t(hint) : undefined}
        aria-label={label}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** 首层右半边的状态标记：已在库 / 待补详情 / 详情失败 / 是否已区分职责。 */
function statusTags(row: EditableRow) {
  const states = row.field_states ?? {};
  const detailFailed = Object.values(states).includes("fetch_failed");
  const detailPending = Object.values(states).includes("not_fetched");
  const descriptionFilled = states.description === "filled";
  return (
    <>
      {row.existing_job_id != null ? <Tag color="blue">{t("jobsImport.tag.existing")}</Tag> : null}
      {detailPending ? <Tag>{t("jobsImport.tag.detailPending")}</Tag> : null}
      {detailFailed ? (
        <Tooltip title={row.detail_error || ""}>
          <Tag color="red">{t("jobsImport.tag.detailFailed")}</Tag>
        </Tooltip>
      ) : null}
      {descriptionFilled ? (
        <Tag color={row.jd_split ? "green" : "default"}>
          {row.jd_split ? t("jobsImport.tag.jdSplit") : t("jobsImport.tag.jdUnsplit")}
        </Tag>
      ) : null}
      {row.job_type_inferred ? (
        <Tag color="orange">{t("jobsImport.tag.jobTypeInferred")}</Tag>
      ) : null}
    </>
  );
}

interface RowProps {
  row: EditableRow;
  checked: boolean;
  busy: boolean;
  reviewed: boolean;
  selectedKeys: number[];
  onSelectedChange: (keys: number[]) => void;
  onEdit: (key: number, field: string, value: string) => void;
  onRemove: (key: number) => void;
  onVisualRecapture?: (key: number) => void;
}

function ResultRow({
  row,
  checked,
  busy,
  reviewed,
  selectedKeys,
  onSelectedChange,
  onEdit,
  onRemove,
  onVisualRecapture,
}: RowProps) {
  useLocale();
  const [open, setOpen] = useState(false);
  const bodyId = `jobs-import-row-body-${useId().replace(/[^\w-]/g, "")}`;
  const data = row.data ?? {};
  const marked = (field: string) => (row.visual_fields ?? []).includes(field);
  const title = (data.title ?? "").trim();
  const source = row.detail_url || data.source_url || "";

  return (
    <li className="jobs-import-result" data-row-key={row.key}>
      <div className="jobs-import-result-head">
        <Checkbox
          checked={checked}
          aria-label={title || t("jobsImport.preview.untitled")}
          onChange={(event) => {
            const next = event.target.checked
              ? [...selectedKeys, row.key]
              : selectedKeys.filter((key) => key !== row.key);
            onSelectedChange(next);
          }}
        />
        <div className="jobs-import-result-title">
          <FieldCell
            value={data.title ?? ""}
            state={row.field_states?.title}
            onChange={(value) => onEdit(row.key, "title", value)}
            placeholder={t("jobsImport.preview.untitled")}
            marked={marked("title")}
            label={t("jobsImport.column.title")}
          />
        </div>
        <div className="jobs-import-result-company">
          <FieldCell
            value={data.company ?? ""}
            state={row.field_states?.company}
            onChange={(value) => onEdit(row.key, "company", value)}
            placeholder={t("jobsImport.column.company")}
            marked={marked("company")}
            label={t("jobsImport.column.company")}
          />
        </div>
        <div className="jobs-import-result-tags">
          {reviewed ? <Tag color="gold">{t("jobsImport.visual.pending")}</Tag> : null}
          {statusTags(row)}
        </div>
        <div className="jobs-import-result-actions">
          {onVisualRecapture ? (
            <Popconfirm
              title={t("jobsImport.visual.confirm")}
              description={t("jobsImport.visual.confirmHint")}
              okText={t("jobsImport.visual.send")}
              cancelText={t("jobsImport.visual.keep")}
              onConfirm={() => onVisualRecapture(row.key)}
            >
              <Button
                type="default"
                size="small"
                icon={<CameraOutlined aria-hidden />}
                loading={busy}
                aria-label={t("jobsImport.visual.action")}
                className="jobs-import-visual-trigger"
              >
                {t("jobsImport.visual.action")}
              </Button>
            </Popconfirm>
          ) : null}
          <Button
            type="text"
            size="small"
            aria-expanded={open}
            aria-controls={bodyId}
            icon={open ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
            onClick={() => setOpen(!open)}
          >
            {open ? t("jobsImport.action.collapse") : t("jobsImport.action.expand")}
          </Button>
          <Button type="text" size="small" danger onClick={() => onRemove(row.key)}>
            {t("jobsImport.action.remove")}
          </Button>
        </div>
      </div>

      {open ? (
        <div className="jobs-import-result-body" id={bodyId}>
          <PlainField
            label={t("jobsImport.column.location")}
            value={data.location ?? ""}
            state={row.field_states?.location}
            marked={marked("location")}
            onChange={(value) => onEdit(row.key, "location", value)}
          />
          <PlainField
            label={t("jobsImport.column.salary")}
            value={data.salary ?? ""}
            state={row.field_states?.salary}
            marked={marked("salary")}
            onChange={(value) => onEdit(row.key, "salary", value)}
          />
          <PlainField
            label={t("jobDetail.field.jobType")}
            value={data.job_type ?? ""}
            state={row.field_states?.job_type}
            marked={marked("job_type")}
            onChange={(value) => onEdit(row.key, "job_type", value)}
          />
          <PlainField
            label={t("jobDetail.field.status")}
            value={data.status ?? ""}
            state={row.field_states?.status}
            marked={marked("status")}
            onChange={(value) => onEdit(row.key, "status", value)}
          />
          <PlainField
            label={t("jobsImport.column.postedAt")}
            value={data.posted_at ?? ""}
            state={row.field_states?.posted_at}
            marked={marked("posted_at")}
            onChange={(value) => onEdit(row.key, "posted_at", value)}
            extra={
              <>
                {row.posted_at_inferred ? (
                  <Tag color="orange">{t("jobsImport.tag.postedAtInferred")}</Tag>
                ) : null}
                {!data.posted_at && row.posted_at_raw ? (
                  <Typography.Text type="secondary" className="jobs-import-result-value">
                    {t("jobsImport.postedAt.raw", { raw: row.posted_at_raw })}
                  </Typography.Text>
                ) : null}
              </>
            }
          />
          <div className="jobs-import-result-field is-wide">
            <span className="jobs-import-result-label">{t("jobsImport.column.source")}</span>
            {source ? (
              <Typography.Link
                href={source}
                target="_blank"
                rel="noreferrer"
                className="jobs-import-result-value"
              >
                {source}
              </Typography.Link>
            ) : (
              <Typography.Text type="secondary">{t("jobsImport.state.notOnPage")}</Typography.Text>
            )}
          </div>
          <ImportUrlSummaryBlock row={row} />
          <LongField
            label={t("jobDetail.section.description")}
            value={data.description ?? ""}
            state={row.field_states?.description}
            marked={marked("description")}
            onChange={(value) => onEdit(row.key, "description", value)}
          />
          <LongField
            label={t("jobDetail.section.requirements")}
            value={data.requirements ?? ""}
            state={row.field_states?.requirements}
            marked={marked("requirements")}
            onChange={(value) => onEdit(row.key, "requirements", value)}
          />
          <LongField
            label={t("jobsImport.visual.field.additionalInfo")}
            value={data.additional_info ?? ""}
            state={row.field_states?.additional_info}
            marked={marked("additional_info")}
            onChange={(value) => onEdit(row.key, "additional_info", value)}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * 按输入来源分组，组内保持行序（行序 = 输入顺序 + 行序号）。
 *
 * 分组键是 `sourceItemId`，不是 host：同一个站点粘贴两次也是两条来源，
 * 合并会把"哪条链接出了这几条"抹掉。
 */
export function groupRowsBySource(rows: EditableRow[], items: RunnerItem[]): ResultGroup[] {
  const groups = new Map<number, ResultGroup>();
  for (const row of rows) {
    const existing = groups.get(row.sourceItemId);
    if (existing) {
      existing.rows.push(row);
      continue;
    }
    const owner = items.find((item) => item.id === row.sourceItemId);
    groups.set(row.sourceItemId, {
      sourceItemId: row.sourceItemId,
      lineNo: owner?.lineNo ?? 0,
      url: owner?.preview?.url || owner?.url || "",
      rows: [row],
    });
  }
  return [...groups.values()];
}

export function ImportUrlResultList({
  rows,
  items,
  selectedKeys,
  onSelectedChange,
  onEdit,
  onRemove,
  onVisualRecapture,
  visualBusyKeys,
  reviewKeys,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const busyKeys = visualBusyKeys ?? [];
  const reviewedKeys = reviewKeys ?? [];
  const groups = groupRowsBySource(rows, items);

  return (
    <div className="jobs-import-results">
      {groups.map((group) => (
        <section
          key={group.sourceItemId}
          className="jobs-import-group"
          aria-label={t("jobsImport.column.source")}
        >
          <div className="jobs-import-group-head">
            <Typography.Text type="secondary" className="jobs-import-group-title">
              {group.lineNo > 0
                ? t("jobsImport.result.group", { line: group.lineNo, count: group.rows.length })
                : t("jobsImport.result.unknownSource", { count: group.rows.length })}
            </Typography.Text>
            {group.url ? (
              <Typography.Text type="secondary" className="jobs-import-group-url">
                {group.url}
              </Typography.Text>
            ) : null}
          </div>
          <ul className="jobs-import-result-list">
            {group.rows.map((row) => (
              <ResultRow
                key={row.key}
                row={row}
                checked={selectedKeys.includes(row.key)}
                busy={busyKeys.includes(row.key)}
                reviewed={reviewedKeys.includes(row.key)}
                selectedKeys={selectedKeys}
                onSelectedChange={onSelectedChange}
                onEdit={onEdit}
                onRemove={onRemove}
                onVisualRecapture={onVisualRecapture}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export type { EditableRow } from "./ImportFromUrlPreviewTable";
