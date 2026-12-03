// SPDX-License-Identifier: Apache-2.0
/**
 * 链接导入的预览表（#16C / 17B / 17E）：每行可编辑、可取消勾选，并显示来源 URL、
 * 原文摘要（≤120 字）与字段四态。
 *
 * 为什么把四态摆在单元格上而不是只给一个总状态：用户要能区分「页面没写」和「我们
 * 还没去抓」——前者补详情也没用，后者点「补齐详情」就能填上。四个值：
 * filled / not_on_page / not_fetched / fetch_failed（后端 field_states 原样返回）。
 */
import { Button, ConfigProvider, Input, Popconfirm, Table, Tag, Tooltip, Typography } from "antd";
import type { TableColumnsType } from "antd";
import type { FieldState, FromUrlRow } from "./importFromUrlApi";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { useState } from "react";

export interface EditableRow extends FromUrlRow {
  /** 前端本地稳定 key（用户编辑后行仍可对应）。 */
  key: number;
  /** 这一行来自哪条输入链接（补详情按来源分页、失败归因都靠它）。 */
  sourceItemId?: number;
  /**
   * 由「视觉重抓」填进来的字段（本地标记，不落库）。
   *
   * 为什么需要：应用视觉结果后面板立刻收起，用户没有任何线索知道刚才改了哪几格；
   * 而这些格子在页面上只是普通输入框，光看值分不清"识别填的"和"我自己敲的"。
   * 用户手改某一格时，`editRow` 会把那一项从标记里摘掉。
   */
  visual_fields?: string[];
}

interface Props {
  rows: EditableRow[];
  selectedKeys: number[];
  onSelectedChange: (keys: number[]) => void;
  onEdit: (key: number, field: string, value: string) => void;
  onRemove: (key: number) => void;
  /** 补详情进度：非空时表格下方显示进度说明。 */
  detailProgress?: { done: number; total: number } | null;
  /**
   * 「视觉重抓」（#17C）：不传就不渲染这个按钮（单测/其它复用场景保持原样）。
   * 点击先经 Popconfirm 说明"截图会发给当前配置的模型"，确认后才由调用方发请求。
   */
  onVisualRecapture?: (key: number) => void;
  /** 正在视觉重抓的行 key（按钮 loading）。 */
  visualBusyKeys?: number[];
}

function stateHintKey(state: FieldState | undefined): MessageKey | null {
  if (state === "not_on_page") return "jobsImport.state.notOnPage";
  if (state === "not_fetched") return "jobsImport.state.notFetched";
  if (state === "fetch_failed") return "jobsImport.state.fetchFailed";
  return null;
}

function FieldCell({
  value,
  state,
  onChange,
  placeholder,
  marked = false,
}: {
  value: string;
  state: FieldState | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  /** 这一格的值来自视觉重抓（加一枚小标记，见 `EditableRow.visual_fields`）。 */
  marked?: boolean;
}) {
  useLocale();
  const [editing, setEditing] = useState(false);
  const hint = stateHintKey(state);
  if (!value && !editing) {
    return (
      <Button
        type="text"
        size="small"
        onClick={() => setEditing(true)}
        aria-label={t("jobsImport.action.editField")}
        style={{ paddingInline: 0, maxWidth: "100%" }}
      >
        <Typography.Text type={state === "fetch_failed" ? "danger" : "secondary"} ellipsis>
          {hint ? t(hint) : placeholder || "—"}
        </Typography.Text>
      </Button>
    );
  }
  const input = (
    <Input
      size="small"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      aria-label={t("jobsImport.action.editField")}
      autoFocus={editing}
      onBlur={() => setEditing(false)}
      onPressEnter={() => setEditing(false)}
    />
  );
  if (!marked) {
    return <Tooltip title={hint ? t(hint) : undefined}>{input}</Tooltip>;
  }
  return (
    <div className="jobs-import-field">
      {input}
      <Tag color="gold" className="jobs-import-field-mark">
        {t("jobsImport.tag.visualFilled")}
      </Tag>
    </div>
  );
}

export function ImportFromUrlPreviewTable({
  rows,
  selectedKeys,
  onSelectedChange,
  onEdit,
  onRemove,
  detailProgress,
  onVisualRecapture,
  visualBusyKeys,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const dataOf = (row: EditableRow) => row.data ?? {};
  const busyKeys = visualBusyKeys ?? [];
  /** 这一格是不是「视觉重抓」填进来的（面板关掉之后唯一还留着的线索）。 */
  const marked = (row: EditableRow, field: string) => (row.visual_fields ?? []).includes(field);

  const columns: TableColumnsType<EditableRow> = [
    {
      title: t("jobsImport.column.title"),
      key: "title",
      width: 190,
      fixed: "left",
      ellipsis: true,
      render: (_value, row) => (
        <FieldCell
          value={dataOf(row).title ?? ""}
          state={row.field_states?.title}
          onChange={(value) => onEdit(row.key, "title", value)}
          marked={marked(row, "title")}
        />
      ),
    },
    {
      title: t("jobsImport.column.company"),
      key: "company",
      width: 160,
      render: (_value, row) => (
        <FieldCell
          value={dataOf(row).company ?? ""}
          state={row.field_states?.company}
          onChange={(value) => onEdit(row.key, "company", value)}
          marked={marked(row, "company")}
        />
      ),
    },
    {
      title: t("jobsImport.column.location"),
      key: "location",
      width: 120,
      render: (_value, row) => (
        <FieldCell
          value={dataOf(row).location ?? ""}
          state={row.field_states?.location}
          onChange={(value) => onEdit(row.key, "location", value)}
          marked={marked(row, "location")}
        />
      ),
    },
    {
      title: t("jobsImport.column.salary"),
      key: "salary",
      width: 120,
      render: (_value, row) => (
        <FieldCell
          value={dataOf(row).salary ?? ""}
          state={row.field_states?.salary}
          onChange={(value) => onEdit(row.key, "salary", value)}
          marked={marked(row, "salary")}
        />
      ),
    },
    {
      title: t("jobsImport.column.postedAt"),
      key: "posted_at",
      width: 150,
      render: (_value, row) => (
        <div>
          <FieldCell
            value={dataOf(row).posted_at ?? ""}
            state={row.field_states?.posted_at}
            onChange={(value) => onEdit(row.key, "posted_at", value)}
            marked={marked(row, "posted_at")}
          />
          {row.posted_at_inferred ? (
            <Tag color="orange" style={{ marginInlineEnd: 0 }}>
              {t("jobsImport.tag.postedAtInferred")}
            </Tag>
          ) : null}
          {!dataOf(row).posted_at && row.posted_at_raw ? (
            <Typography.Text type="secondary" style={{ fontSize: 12, display: "block" }}>
              {t("jobsImport.postedAt.raw", { raw: row.posted_at_raw })}
            </Typography.Text>
          ) : null}
        </div>
      ),
    },
    {
      title: t("jobsImport.column.source"),
      key: "source",
      width: 170,
      render: (_value, row) => {
        const source = row.detail_url || dataOf(row).source_url || "";
        return source ? (
          <Tooltip title={source}>
            <Typography.Link href={source} target="_blank" rel="noreferrer" ellipsis>
              {source}
            </Typography.Link>
          </Tooltip>
        ) : (
          <Typography.Text type="secondary">{t("jobsImport.state.notOnPage")}</Typography.Text>
        );
      },
    },
    {
      title: t("jobsImport.column.summary"),
      key: "summary",
      width: 220,
      render: (_value, row) => (
        <Tooltip title={row.summary || t("jobsImport.preview.untitled")}>
          <Typography.Text type="secondary" ellipsis>
            {row.summary || "—"}
          </Typography.Text>
        </Tooltip>
      ),
    },
    {
      title: t("jobsImport.column.status"),
      key: "status",
      width: 210,
      render: (_value, row) => {
        const states = row.field_states ?? {};
        const detailFailed = Object.values(states).includes("fetch_failed");
        const detailPending = Object.values(states).includes("not_fetched");
        const descriptionFilled = states.description === "filled";
        return (
          <div style={{ display: "flex", gap: 4, whiteSpace: "nowrap", overflow: "hidden" }}>
            {row.existing_job_id != null ? (
              <Tag color="blue">{t("jobsImport.tag.existing")}</Tag>
            ) : null}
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
          </div>
        );
      },
    },
    {
      title: t("jobsImport.column.actions"),
      key: "actions",
      width: 132,
      render: (_value, row) => (
        <div className="jobs-import-row-actions">
          {onVisualRecapture ? (
            <Popconfirm
              title={t("jobsImport.visual.confirm")}
              description={t("jobsImport.visual.confirmHint")}
              okText={t("jobsImport.visual.send")}
              cancelText={t("jobsImport.visual.keep")}
              onConfirm={() => onVisualRecapture(row.key)}
            >
              <Button type="link" size="small" loading={busyKeys.includes(row.key)}>
                {t("jobsImport.visual.action")}
              </Button>
            </Popconfirm>
          ) : null}
          <Button type="link" size="small" danger onClick={() => onRemove(row.key)}>
            {t("jobsImport.action.remove")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <ConfigProvider theme={{ components: { Table: { cellPaddingBlockSM: 4 } } }}>
        <Table<EditableRow>
          size="small"
          rowKey="key"
          columns={columns}
          dataSource={rows}
          pagination={false}
          scroll={{
            x: columns.reduce((total, column) => total + Number(column.width ?? 0), 32),
            y: 360,
          }}
          rowSelection={{
            fixed: true,
            columnWidth: 32,
            selectedRowKeys: selectedKeys,
            onChange: (keys) => onSelectedChange(keys.map(Number)),
          }}
        />
      </ConfigProvider>
      {detailProgress ? (
        <Typography.Text type="secondary" style={{ display: "block", marginTop: 8 }}>
          {t("jobsImport.progress.details", {
            done: detailProgress.done,
            total: detailProgress.total,
          })}
        </Typography.Text>
      ) : null}
    </div>
  );
}
