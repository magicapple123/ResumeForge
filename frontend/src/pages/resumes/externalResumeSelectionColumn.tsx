// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历表在多选态最左插入的勾选列（Q9 从 `ExternalResumeFileTable.tsx` 抽出）。
 *
 * 抽出的唯一理由仍是行数预算：表格同时要加备注列，勾选列（约 25 行）留在原地会触线。
 * 行为与原来完全一致：组头没有勾选框（汇总与展开不承担选择），表头那颗按「本页」勾选。
 */
import { Checkbox } from "antd";
import type { TableColumnsType } from "antd";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { t } from "../../i18n";
import type { ExternalUnitRow } from "../../features/external-resume/externalResumeUnits";
import { withCollapseCell } from "./externalResumeFileColumns";

export function buildSelectionColumn(
  pageFileIds: number[],
  batch: BatchSelection<number>,
): TableColumnsType<ExternalUnitRow>[number] {
  return {
    key: "select",
    width: 40,
    align: "center",
    title: (
      <Checkbox
        aria-label={t("resumesPage.external.selectPage")}
        checked={pageFileIds.length > 0 && pageFileIds.every((id) => batch.isSelected(id))}
        indeterminate={
          batch.selectedCount > 0 &&
          !pageFileIds.every((id) => batch.isSelected(id)) &&
          pageFileIds.some((id) => batch.isSelected(id))
        }
        onChange={(event) => batch.selectPage(pageFileIds, event.target.checked)}
      />
    ),
    // 勾选框也包一层裁剪容器（条目 4）：收起行如果只有文字塌掉、勾选框留在原地，
    // 行高就塌不下去；`inert` + `pointer-events: none` 已经保证这一格点不到。
    render: (_, row) =>
      row.kind === "group"
        ? null
        : withCollapseCell(
            row,
            <Checkbox
              aria-label={row.file.name}
              checked={batch.isSelected(row.file.id)}
              onChange={() => batch.toggle(row.file.id)}
            />,
          ),
  };
}
