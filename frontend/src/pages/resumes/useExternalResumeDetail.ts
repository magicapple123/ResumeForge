// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历详情抽屉的状态机（#21）：开哪一条、初始页签、深链一次性焦点意图。
 *
 * 从 `ExternalResumePanel` 抽出只做一件事：把「列表行点击 / 行菜单 / 深链」三类入口统一接到
 * 抽屉的初始状态上。抽屉本身只认 `resumeId` / `initialTab`，焦点意图在这一层消化。
 */
import { useCallback, useState } from "react";
import type { ExternalResumeItem } from "../../api/externalResumes";
import type { ExternalResumeDetailTab } from "../../features/resume/list/ExternalResumeDetailDrawer";

/**
 * 默认落地页（Q4-A）：恒为「原件」页，不再按"有没有文字"自动跳到「文本」。
 *
 * 保留函数与 `has_text` 入参是为了不改动既有调用方的签名；想看文本的人走行菜单
 * 「查看文本」，两条路径分开。
 */
export function defaultDetailTab(
  _item: Pick<ExternalResumeItem, "has_text">,
): ExternalResumeDetailTab {
  // 保留入参是为了不动调用方签名；Q4-A 起不再按它选页签（ESLint 也不允许留空参）。
  void _item;
  return "original";
}

interface DetailState {
  id: number;
  tab: ExternalResumeDetailTab;
  /** 一次性焦点意图：`job` = 自动展开目标岗位弹层；`note` = 自动打开备注编辑（Q9）。 */
  focus?: "job" | "note";
}

export function useExternalResumeDetail() {
  const [detail, setDetail] = useState<DetailState | null>(null);

  const openDetail = useCallback(
    (item: ExternalResumeItem, tab: ExternalResumeDetailTab, focus?: "job" | "note"): void => {
      setDetail({ id: item.id, tab, focus });
    },
    [],
  );

  /** #21：行菜单「设置目标岗位」→ 开详情，落默认页签，并带上自动展开岗位弹层的意图。 */
  const openJobLink = useCallback(
    (item: ExternalResumeItem): void => {
      openDetail(item, defaultDetailTab(item), "job");
    },
    [openDetail],
  );

  /** 深链 `?resume=<id>`：命中就开详情，落在原件页。 */
  const openDeepLinkedResume = useCallback((id: number): void => {
    setDetail({ id, tab: "original" });
  }, []);

  /** 弹层自动展开完成后清掉焦点意图：一次性，不随下次打开重复弹。 */
  const clearDetailFocus = useCallback((): void => {
    setDetail((prev) => (prev ? { ...prev, focus: undefined } : prev));
  }, []);

  const closeDetail = useCallback((): void => {
    setDetail(null);
  }, []);

  return { detail, openDetail, openJobLink, openDeepLinkedResume, clearDetailFocus, closeDetail };
}
