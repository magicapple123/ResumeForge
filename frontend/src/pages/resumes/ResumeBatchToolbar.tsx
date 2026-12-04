// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的批量操作条：已选计数 + 全选全部 + 「批量操作」下拉 + 退出选择。
 *
 * 形态对齐岗位广场：原来独立的「批量删除」按钮收进下拉，和「批量导出」放在同一个入口；
 * 计数用次要文字色、按钮同一尺寸，不再与岗位广场各长一套。
 *
 * ## 只在选择态渲染（L-10-A，2026-11-28）
 *
 * 以前空闲态也插一条提示 + 「批量选择」按钮占住槽位；现在空闲态整条返回 `null`，
 * 筛选条下面直接是表头。「批量选择」入口收进行右键与行内「⋯」菜单（见 resumeGroupMenu）。
 */
import { Button, Dropdown } from "antd";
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
  onSelectAll: () => void;
  onAction: (action: ResumeBatchAction) => void;
  onExit: () => void;
}) {
  useLocale();
  const wrapRef = useRef<HTMLDivElement>(null);
  /**
   * 进入多选后操作条刚挂载：把焦点送进角色为 toolbar 的容器，
   * 键盘用户才能接着用「全选全部」/「批量操作」/「退出选择」，而不是掉回页面开头。
   */
  useEffect(() => {
    if (!selecting) return;
    const bar = wrapRef.current?.querySelector<HTMLElement>(".batch-action-bar");
    if (!bar) return;
    bar.tabIndex = -1;
    bar.focus();
  }, [selecting]);

  // 早退放在所有 hook 之后：空闲态不占槽位，筛选条下面直接是表头。
  if (!selecting) return null;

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
          <Button
            loading={selectAllLoading}
            disabled={busy}
            onClick={onSelectAll}
            // 悬停说明「跨页、按当前筛选」：数字与列表一致，但用户仍要知道不止本页。
            title={t("resumesPage.selectAll.tooltip", { count: total })}
          >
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
