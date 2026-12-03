// SPDX-License-Identifier: Apache-2.0
/**
 * 事实台账「一条记录」的菜单项（实施计划 13）。
 *
 * ## 为什么是一个工厂
 *
 * 同一条记录有三个入口：卡片上的「标记已确认」按钮、卡片右下角的「⋯」下拉、
 * 以及整张卡片的右键菜单。三个入口如果各自拼一份 `RowActionItem[]`，
 * "已确认的还要不要显示确认""删除走不走软删撤销"这两条判据早晚会分叉——
 * 分叉的后果是用户从右键删掉一条后没有撤销，而从「⋯」删掉有。
 * 所以这里只写一张表，三处共用；差异（右键才有多选）用可选参数表达。
 *
 * ## 复制为什么按 id 回取全文
 *
 * 列表接口是瘦身版：`ClaimSummary` 只带 ≤200 字的 `source_fact_excerpt` /
 * `candidate_wording_excerpt`。剪贴板要的是能贴进简历的整段事实，拿摘要去复制等于
 * 复制了半句话。所以两个字段都在**点下去之后**按 id 取全量——顺带也让复制拿到的是
 * 刚编辑过的内容，而不是页面打开时的那一份快照。
 *
 * 机制（子菜单壳、剪贴板回退、同 key Toast）在 `components/common/copyMenu.tsx`，
 * 与岗位广场、简历中心完全一致；本文件只提供字段表与文案。
 */
import { CheckSquareOutlined, DeleteOutlined, EditOutlined } from "@ant-design/icons";
import { getClaim } from "../../api/claims";
import {
  buildCopyMenu,
  type CopyField,
  type CopyNotifier,
  type CopyTexts,
} from "../../components/common/copyMenu";
import type { RowActionItem, RowMenuItem } from "../../components/common/RowActions";
import { t } from "../../i18n";
import type { Claim, ClaimSummary } from "../../types";

/** 台账一条记录：分页列表下发的摘要行，或详情/编辑后的全量条目。 */
export type ClaimRecord = Claim | ClaimSummary;

/** 按 id 取全量的注入点：测试替身用，生产一律 `getClaim`。 */
export type ClaimLoader = (id: number) => Promise<Claim>;

/**
 * 「复制」字段表：原始事实 / 简历表述。
 *
 * 两项都走 `pick`（异步），因为**摘要行在列表里是常态**，而这里无法从字段名反推
 * 调用方给的是摘要还是全量——统一回取一次，行为只有一种。
 */
export function claimCopyFields(
  record: ClaimRecord,
  loadClaim: ClaimLoader = getClaim,
): CopyField[] {
  const picker = (read: (detail: Claim) => string) => async () => read(await loadClaim(record.id));
  return [
    {
      key: "copy_source_fact",
      label: t("claimCard.field.sourceFact"),
      noun: t("claimCard.field.sourceFact"),
      pick: picker((detail) => detail.source_fact),
    },
    {
      key: "copy_wording",
      label: t("claimCard.field.wording"),
      noun: t("claimCard.field.wording"),
      pick: picker((detail) => detail.candidate_wording),
    },
  ];
}

/** 台账侧的复制提示文案（与岗位、简历各用各的 key，措辞可以不同）。 */
export function claimCopyTexts(): CopyTexts {
  return {
    menu: t("claimCard.copy.menu"),
    success: (field) => t("claimCard.copy.done", { field }),
    failed: t("claimCard.copy.failed"),
    pickupFailed: t("claimCard.copy.pickupFailed"),
  };
}

/** 三处共用的「复制」子菜单。 */
export function claimCopyMenu(
  record: ClaimRecord,
  notify: CopyNotifier,
  loadClaim: ClaimLoader = getClaim,
): RowActionItem {
  return buildCopyMenu(claimCopyFields(record, loadClaim), notify, claimCopyTexts());
}

/** 菜单里各动作的落点：全部由页面提供，工厂自己不持有状态。 */
export interface ClaimMenuOptions {
  /** Toast 出口（`App.useApp().message` 的结构兼容）。 */
  notify: CopyNotifier;
  onEdit: () => void;
  /**
   * 标记已确认。已经确认过的条目传 `undefined` —— 与卡片按钮同一判据，
   * "确认"这件事在那种状态下不是一个可用动作，摆一个点了没反应的项更糟。
   */
  onConfirm?: () => void;
  onDelete: () => void;
  /** 进入多选。只有页面级右键菜单有，卡片「⋯」不传。 */
  onBatchSelect?: () => void;
  loadClaim?: ClaimLoader;
}

/**
 * 一条记录的完整菜单：编辑 → 标记已确认 → 复制 ▸ → 批量选择 → 删除。
 *
 * 删除恒在最后并且是红色的软删（`undo`）：撤销入口由调用方的 `useDeleteUndo`
 * 在 Toast 上给，所以这里**不问**二次确认——问了反而与卡片按钮的行为不一致。
 */
export function claimMenuItems(record: ClaimRecord, options: ClaimMenuOptions): RowMenuItem[] {
  const items: RowMenuItem[] = [
    {
      key: "edit",
      label: t("claimCard.action.edit"),
      icon: <EditOutlined />,
      onClick: options.onEdit,
    },
  ];
  if (options.onConfirm) {
    items.push({
      key: "confirm",
      label: t("claimCard.action.confirm"),
      onClick: options.onConfirm,
    });
  }
  items.push(claimCopyMenu(record, options.notify, options.loadClaim));
  if (options.onBatchSelect) {
    items.push({
      key: "batch_select",
      label: t("common.action.batchSelect"),
      icon: <CheckSquareOutlined />,
      onClick: options.onBatchSelect,
    });
  }
  items.push(
    { key: "divider-danger", type: "divider" },
    {
      key: "delete",
      label: t("claimCard.action.delete"),
      danger: true,
      icon: <DeleteOutlined />,
      undo: true,
      onClick: options.onDelete,
    },
  );
  return items;
}
