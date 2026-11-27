// SPDX-License-Identifier: Apache-2.0
/** 批量选择模式的操作条：已选计数 + 「全选本页」(可选) + 调用方操作 + 退出选择。 */
import { Button, Checkbox, Space, Typography } from "antd";
import type { ReactNode } from "react";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface PageSelectAll {
  allSelected: boolean;
  someSelected: boolean;
  onToggle: (checked: boolean) => void;
  disabled?: boolean;
}

interface Props {
  count: number;
  /**
   * 计数那一句的文案 key（默认「已选 {count} 项」）。
   *
   * 量词不是装饰：简历中心选中的是**简历**，用户与文档都说"N 份简历"（R1 决策原话
   * 「批量栏按「N 份简历」计数」），而岗位广场选中的是"条记录/个岗位"。所以由调用方
   * 指定 key，而不是在这里按 count 猜一个量词。
   */
  countKey?: MessageKey;
  /**
   * 覆盖计数那一句（#6）。默认按 `countKey` + `count` 渲染；简历中心在折叠视图里要显示
   * 「N 份（含 M 个整组岗位）」，这句话只有页面知道，所以由调用方直接给节点。
   */
  countText?: ReactNode;
  /** 「全选本页」：卡片网格类列表传这个（表格类自带表头全选，不用传）。 */
  pageSelectAll?: PageSelectAll;
  /** 勾选框不带「全选本页」文字（hover 由 title 提示含义）；简历中心等窄操作条用。 */
  pageSelectAllLabelHidden?: boolean;
  /** 操作区：通常是「删除所选」等危险按钮（由调用方给确认）。 */
  children?: ReactNode;
  onExit: () => void;
}

export default function BatchActionBar({
  count,
  countKey = "common.batchBar.selected",
  countText,
  pageSelectAll,
  pageSelectAllLabelHidden = false,
  children,
  onExit,
}: Props) {
  useLocale();
  return (
    <div
      className="batch-action-bar"
      role="toolbar"
      aria-label={t("common.batchBar.aria")}
      style={{ marginBottom: 12 }}
    >
      <Space size={12} wrap>
        <Typography.Text type="secondary">{countText ?? t(countKey, { count })}</Typography.Text>
        {pageSelectAll && (
          <Checkbox
            checked={pageSelectAll.allSelected}
            indeterminate={pageSelectAll.someSelected && !pageSelectAll.allSelected}
            disabled={pageSelectAll.disabled}
            // 无文字版靠 aria-label 提供可达名（包在空 label 里的 input 不会回落到 title）。
            aria-label={pageSelectAllLabelHidden ? t("common.batchBar.selectPage") : undefined}
            title={t("common.batchBar.selectPage")}
            onChange={(event) => pageSelectAll.onToggle(event.target.checked)}
          >
            {pageSelectAllLabelHidden ? undefined : t("common.batchBar.selectPage")}
          </Checkbox>
        )}
        {children}
        {/* 默认尺寸（32px）：与各消费方传入的操作按钮（删除所选/批量删除等，均为默认
            尺寸）同一高度——此前 small 是全站批量工具条按钮不齐的唯一来源。 */}
        <Button onClick={onExit}>{t("common.batchBar.exit")}</Button>
      </Space>
    </div>
  );
}
