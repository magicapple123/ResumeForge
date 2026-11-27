// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的批量操作条：已选计数 + 全选全部 + 「批量操作」下拉 + 退出选择。
 *
 * 形态对齐岗位广场：原来独立的「批量删除」按钮收进下拉，和「批量导出」放在同一个入口；
 * 计数用次要文字色、按钮同一尺寸，不再与岗位广场各长一套。
 *
 * ## 常驻槽位（#6，2026-11-28）
 *
 * 以前这个条只在 `batch.selecting` 时插入，一进多选整张表往下跳约 60px。现在页面
 * **无条件渲染**它：空闲态给「右键任意一行可批量选择」+ 「批量选择」按钮，选择态给
 * 原有操作条。两态使用同一个外层间距与同一档控件高度（32px），因此槽位高度不变。
 * 空闲态的按钮就是新的可见入口——右键不再是唯一入口（R8 的旧口径被本条取代）。
 */
import { Button, Dropdown, Space, Typography } from "antd";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import BatchActionBar from "../../components/common/BatchActionBar";
import { buildResumeBatchMenuItems, type ResumeBatchAction } from "./resumeBatchActions";

export default function ResumeBatchToolbar({
  selecting,
  count,
  total,
  summary,
  selectAllLoading,
  exporting,
  onEnter,
  onSelectAll,
  onAction,
  onExit,
}: {
  selecting: boolean;
  count: number;
  total: number;
  /** 「N 份（含 M 个整组岗位）」——只有页面知道整组口径，见表内摘要迁移说明。 */
  summary?: ReactNode;
  selectAllLoading: boolean;
  exporting: boolean;
  onEnter: () => void;
  onSelectAll: () => void;
  onAction: (action: ResumeBatchAction) => void;
  onExit: () => void;
}) {
  useLocale();
  const wrapRef = useRef<HTMLDivElement>(null);
  /**
   * 从空闲态点「批量选择」后，操作条是刚挂载的：把焦点送进角色为 toolbar 的容器，
   * 键盘用户才能接着用「全选全部」/「批量操作」/「退出选择」，而不是掉回页面开头。
   */
  useEffect(() => {
    if (!selecting) return;
    const bar = wrapRef.current?.querySelector<HTMLElement>(".batch-action-bar");
    if (!bar) return;
    bar.tabIndex = -1;
    bar.focus();
  }, [selecting]);

  if (!selecting) {
    return (
      <div ref={wrapRef} className="resume-batch-slot" style={{ marginTop: 16, marginBottom: 12 }}>
        <Space size={12} wrap>
          <Typography.Text type="secondary">{t("resumesPage.batch.idleHint")}</Typography.Text>
          <Button onClick={onEnter}>{t("resumesPage.batch.enter")}</Button>
        </Space>
      </div>
    );
  }

  const busy = exporting;
  return (
    // 外层留出上间距：提示条与操作条此前贴在一起，读起来像同一块内容。
    <div ref={wrapRef} className="resume-batch-slot" style={{ marginTop: 16 }}>
      <BatchActionBar
        count={count}
        countKey="resumesPage.batch.selected"
        countText={summary}
        onExit={onExit}
      >
        {total > 0 ? (
          <Button loading={selectAllLoading} disabled={busy} onClick={onSelectAll}>
            {t("resumesPage.selectAll.button", { count: total })}
          </Button>
        ) : null}
        <Dropdown
          disabled={count === 0 || busy}
          menu={{ items: buildResumeBatchMenuItems(onAction, count === 0 || busy) }}
          trigger={["click"]}
        >
          <Button disabled={count === 0 || busy} loading={exporting}>
            {t("resumesPage.batch.actions")}
          </Button>
        </Dropdown>
      </BatchActionBar>
    </div>
  );
}
