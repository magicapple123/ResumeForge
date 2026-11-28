// SPDX-License-Identifier: Apache-2.0
/**
 * 编辑页的**右栏：原文 → 新文**（R9-5）。
 *
 * 三个状态先说清楚，界面不猜：
 * - 没选中块：只提示"先在左边点一段"。
 * - 选中的块不可编辑：把原因写出来，文本框禁用，**不给**「应用」（点了只会 422）。
 * - 保存前预算溢出：点「应用」弹一次确认（下移并保存 / 返回修改），保存成功后
 *   不再挂红框；缩放 / 下移的说明放到成功条里。
 *
 * 「原文」是**灰底只读**的一块：它回答"我改的是哪一句"，比让人回头去左栏找更快。
 * 输入停下 300ms 后会请求**保存前预算**：放得下 / 要缩到多少 / 要下移多少，都在
 * 点「应用」之前说清（#11）。预算与保存共用同一个服务端排版函数，不会互相打架。
 */
import { Alert, App, Button, Input, Space, Tag, Typography } from "antd";
import { useState } from "react";
import type { ExternalResumeBlock, ExternalResumeBlockBudget } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { reasonKey, shiftBelowAmount } from "./blockGeometry";
import { useBlockBudget } from "./useBlockBudget";

/** 右栏表单的 props。 */
export interface ExternalResumeEditorPanelProps {
  /** 这份外部简历的 id（预算请求按它定位文件）。 */
  resumeId: number;
  /** 当前选中的块；null = 还没点。 */
  block: ExternalResumeBlock | null;
  /** 块在文件里的读法（第 N 页 · 第 M 段），由列表侧算好传进来，避免两处各算一遍。 */
  blockLabel: string;
  /** 只有 PDF 有纸面坐标，才请求保存前预算。 */
  budgetEnabled: boolean;
  submitting: boolean;
  /** 上一次应用失败的原因（后端句子），空串表示没有错误。 */
  error: string;
  /** `shiftBelow` 只在预算溢出、用户在确认弹层里选「下移并保存」时非 0。 */
  onApply: (text: string, shiftBelow?: number) => void;
}

/** 文本框上限与后端 `MAX_EDIT_TEXT_CHARS` 一致：在前端拦一次，省一趟 422。 */
const MAX_TEXT_CHARS = 4000;

/** 预算状态一行：放得下 / 要缩 / 溢出，三态各自只有一句话（#11）。 */
function BudgetHint({
  budget,
  pending,
  error,
}: {
  budget: ExternalResumeBlockBudget | null;
  pending: boolean;
  error: string;
}) {
  if (error !== "") {
    return (
      <Typography.Text type="secondary" data-testid="external-budget-error">
        {t("externalEdit.budget.unknown")}
      </Typography.Text>
    );
  }
  if (pending) {
    return (
      <Typography.Text type="secondary" data-testid="external-budget-pending">
        {t("externalEdit.budget.checking")}
      </Typography.Text>
    );
  }
  if (budget === null) return null;
  if (budget.overflow) {
    return (
      <Typography.Text type="warning" data-testid="external-budget-overflow">
        {t("externalEdit.budget.overflow", { delta: shiftBelowAmount(budget.delta_pt) })}
      </Typography.Text>
    );
  }
  if (budget.scaled) {
    return (
      <Typography.Text type="warning" data-testid="external-budget-scaled">
        {t("externalEdit.budget.scaled", { percent: Math.round(budget.scale * 100) })}
      </Typography.Text>
    );
  }
  return (
    <Typography.Text type="secondary" data-testid="external-budget-fits">
      {budget.spare_lines > 0
        ? t("externalEdit.budget.fitsLines", { lines: budget.spare_lines })
        : t("externalEdit.budget.fits")}
    </Typography.Text>
  );
}

export function ExternalResumeEditorPanel({
  resumeId,
  block,
  blockLabel,
  budgetEnabled,
  submitting,
  error,
  onApply,
}: ExternalResumeEditorPanelProps) {
  useLocale();
  const { modal } = App.useApp();
  // 由外层用 `key` 按"块 + 版本"重建本组件，所以这里直接以块原文为初值。
  const [text, setText] = useState<string>(block?.text ?? "");
  const budgetState = useBlockBudget(resumeId, block, text, budgetEnabled);

  if (block === null) {
    return (
      <Alert
        data-testid="external-panel-empty"
        type="info"
        showIcon
        title={t("externalEdit.hint.pick")}
      />
    );
  }

  if (!block.editable) {
    return (
      <Space orientation="vertical" size={8} style={{ width: "100%" }}>
        <Typography.Text strong>{blockLabel}</Typography.Text>
        <Alert
          data-testid="external-panel-blocked"
          type="warning"
          showIcon
          title={t("externalEdit.notEditableTitle")}
          description={t(reasonKey(block.reason))}
        />
        <div className="rf-ext-original" data-testid="external-original-text">
          {block.text}
        </div>
      </Space>
    );
  }

  const changed = text !== block.text;
  const checking =
    budgetEnabled &&
    changed &&
    text.trim().length > 0 &&
    budgetState.budget === null &&
    budgetState.error === "";
  const apply = () => {
    const budget = budgetState.budget;
    if (budget !== null && budget.overflow) {
      const delta = shiftBelowAmount(budget.delta_pt);
      modal.confirm({
        title: t("externalEdit.budget.confirmTitle"),
        content: t("externalEdit.budget.confirmBody", { delta }),
        okText: t("externalEdit.budget.confirmOk"),
        cancelText: t("externalEdit.budget.confirmCancel"),
        onOk: () => onApply(text, delta),
      });
      return;
    }
    onApply(text);
  };
  return (
    // 用**具名** flex 列而不是 `Space`：下面那块灰底「原文」要 `flex: 1` 撑满余下高度
    // （T11 的"原文改 grow"），antd 的 `Space` 会给每个子项套一层匿名 `.ant-space-item`，
    // 拿不到可以拉伸的那一层。
    <div className="rf-ext-form">
      <Space size={8} wrap>
        <Typography.Text strong>{blockLabel}</Typography.Text>
        {block.size > 0 ? (
          <Tag>{t("externalEdit.fontSize", { size: Math.round(block.size * 10) / 10 })}</Tag>
        ) : null}
      </Space>
      <Typography.Text strong>{t("externalEdit.panel.original")}</Typography.Text>
      <div className="rf-ext-original" data-testid="external-original-text">
        {block.text}
      </div>
      <Typography.Text strong>{t("externalEdit.panel.newText")}</Typography.Text>
      <Input.TextArea
        data-testid="external-text-input"
        aria-label={t("externalEdit.textarea.label")}
        value={text}
        autoSize={{ minRows: 5, maxRows: 12 }}
        maxLength={MAX_TEXT_CHARS}
        placeholder={t("externalEdit.textarea.placeholder")}
        onChange={(event) => setText(event.target.value)}
      />
      <Space size={8} wrap>
        <Button
          data-testid="external-apply"
          type="primary"
          disabled={!changed || text.trim().length === 0 || checking}
          loading={submitting}
          onClick={apply}
        >
          {t("externalEdit.apply")}
        </Button>
        <Button
          data-testid="external-reset"
          disabled={!changed || submitting}
          onClick={() => setText(block.text)}
        >
          {t("externalEdit.reset")}
        </Button>
        <Typography.Text type="secondary">
          {t("externalEdit.chars", { count: text.length })}
        </Typography.Text>
        <Typography.Text type="secondary">
          {t("externalEdit.panel.origChars", { count: block.text.length })}
        </Typography.Text>
      </Space>
      {budgetEnabled && changed ? (
        <BudgetHint
          budget={budgetState.budget}
          pending={budgetState.pending || checking}
          error={budgetState.error}
        />
      ) : null}
      {changed ? null : (
        <Typography.Text type="secondary">{t("externalEdit.unchanged")}</Typography.Text>
      )}
      {changed && text.trim().length === 0 ? (
        <Typography.Text type="secondary">{t("externalEdit.emptyText")}</Typography.Text>
      ) : null}
      {error ? (
        <Alert
          data-testid="external-apply-error"
          type="error"
          showIcon
          title={t("externalEdit.applyFailed")}
          description={error}
        />
      ) : null}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t("externalEdit.keepFormatHint")}
      </Typography.Text>
    </div>
  );
}

export default ExternalResumeEditorPanel;
