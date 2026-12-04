// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历表格的**行渲染器**（2026-12-04 #2 起从 `ExternalResumeFileTable.tsx` 抽出）：
 * 给 `<tr>` 挂整行右键菜单，其余属性原样透传。
 *
 * 为什么值得单独一个文件：`ExternalResumeFileTable` 已经贴着 500 行硬预算，而这块逻辑
 * 与"列定义"毫无关系——它只关心"这一行点了右键该出什么菜单"。抽出来之后表格主文件
 * 只留 `<Table>` 装配与列定义。
 *
 * 两条语义不能丢：
 *
 * 1. **组头行没有右键菜单**：组头只做汇总与展开，对组右键删除是"一次删 N 份"的隐形批量；
 * 2. **多选态只给批量动作**（对所选这批做什么），非多选态才给单条动作全集。
 *
 * props 全是稳定引用（antd 的 `<tr>` 属性 + record + 两个稳定回调），memo 化的目的是让
 * 面板里"勾选 / 取消勾选"这类状态变化不重渲染整表的每一行。
 */
import { memo } from "react";
import type { HTMLAttributes } from "react";
import type { ExternalResumeItem } from "../../api/externalResumes";
import { RowContextMenu } from "../../components/common/RowActions";
import type { RowActionItem, RowMenuItem } from "../../components/common/RowActions";
import type { ExternalUnitRow } from "./externalResumeUnits";

interface Props extends HTMLAttributes<HTMLTableRowElement> {
  record?: ExternalUnitRow;
  selecting: boolean;
  batchActions: RowActionItem[];
  rowMenu: (item: ExternalResumeItem) => RowMenuItem[];
}

const ContextMenuRow = memo(function ContextMenuRow({
  record,
  selecting,
  batchActions,
  rowMenu,
  ...rest
}: Props) {
  if (!record || record.kind === "group") return <tr {...rest} />;
  const file = record.file;
  // 选择模式：只给批量动作（对所选这批做什么）；否则给单条动作全集。
  return (
    <RowContextMenu items={selecting ? batchActions : rowMenu(file)}>
      <tr {...rest} />
    </RowContextMenu>
  );
});

export default ContextMenuRow;
