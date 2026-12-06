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
 * 默认落地页：有文字层 → 文本页；扫描件（没提取到文字）→ 原件页。
 * 文件表「点文件名」与行菜单「设置目标岗位」共用这一份判断，不要各写一遍三元。
 */
export function defaultDetailTab(
  item: Pick<ExternalResumeItem, "has_text">,
): ExternalResumeDetailTab {
  return item.has_text ? "text" : "original";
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
