// SPDX-License-Identifier: Apache-2.0
/**
 * 链接导入结果行的**字段单元格**（#7 的展开区与首层共用）。
 *
 * 字段四态（filled / not_on_page / not_fetched / fetch_failed）原样保留：用户要能区分
 * 「页面没写」和「还没去抓」——前者补详情也没用，后者点「补齐详情」就能填上。
 *
 * 为什么这个文件叫 `ImportFromUrlPreviewTable.tsx`：`styles/jobs-import-layout.test.ts`
 * 按路径读取它，钉住 `.jobs-import-cell` / `.jobs-import-cell-mark` 只作用在预览行、
 * 不污染导入表单的 `.jobs-import-field`。真正的列表在 `ImportUrlResultList.tsx`
 * （拆分原因是 500 行预算），改名这条守卫要一起动，不在本批范围内。
 */
import { Button, Input, Tag, Tooltip, Typography } from "antd";
import type { FieldState, FromUrlRow } from "./importFromUrlApi";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { useState } from "react";

export interface EditableRow extends FromUrlRow {
  /** 前端本地稳定 key（批次 + 来源项 + 行序号，跨批不相交）。 */
  key: number;
  /** 这一行属于哪一批（换批后旧结果不许落到新行上）。 */
  batchId: number;
  /** 这一行来自哪条输入链接（视觉重抓、补详情、失败归因都靠它）。 */
  sourceItemId: number;
  /**
   * 由「视觉重抓」填进来的字段（本地标记，不落库）。
   *
   * 为什么需要：应用视觉结果后审阅卡片会收起，用户没有任何线索知道刚才改了哪几格；
   * 而这些格子在页面上只是普通输入框，光看值分不清"识别填的"和"我自己敲的"。
   * 用户手改某一格时，`editRow` 会把那一项从标记里摘掉。
   */
  visual_fields?: string[];
}

export function stateHintKey(state: FieldState | undefined): MessageKey | null {
  if (state === "not_on_page") return "jobsImport.state.notOnPage";
  if (state === "not_fetched") return "jobsImport.state.notFetched";
  if (state === "fetch_failed") return "jobsImport.state.fetchFailed";
  return null;
}

/** 一个「值 / 空态提示」的可编辑格子：空值时先是一枚按钮，点开才变输入框。 */
export function FieldCell({
  value,
  state,
  onChange,
  placeholder,
  marked = false,
  label,
}: {
  value: string;
  state: FieldState | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  /** 这一格的值来自视觉重抓（加一枚小标记，见 `EditableRow.visual_fields`）。 */
  marked?: boolean;
  /** 无障碍名：输入框本身没有可见标签，靠它读出"这是岗位名还是公司"。 */
  label?: string;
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
      aria-label={label ?? t("jobsImport.action.editField")}
      autoFocus={editing}
      onBlur={() => setEditing(false)}
      onPressEnter={() => setEditing(false)}
    />
  );
  if (!marked) {
    return <Tooltip title={hint ? t(hint) : undefined}>{input}</Tooltip>;
  }
  return (
    <div className="jobs-import-cell">
      {input}
      <Tag color="gold" className="jobs-import-cell-mark">
        {t("jobsImport.tag.visualFilled")}
      </Tag>
    </div>
  );
}
