// SPDX-License-Identifier: Apache-2.0
/**
 * 建议页「未绑岗位」引导块（#9）：不发建议请求，先把目标岗位选上。
 *
 * 这里**只是一句提示 + 一颗按钮**。选岗位这件事在详情弹层动作条上已经有一套完整实现
 * （`ExternalResumeJobLink` 的 Popover：搜索、防抖、竞态、单值说明、解绑）。改前本组件
 * 自己又实现了一遍 `useJobSearchSelect` + PATCH，于是同一个功能有两套 UI、两套写入逻辑，
 * 用户看到的是"点了按钮冒出一个和顶部不一样的框"。现在按钮只往外发一个请求，由抽屉
 * 打开**同一个** Popover；选中后的写回也走那一条路径（选中即关闭、建议重新生成）。
 *
 * 所以本组件不再需要 `record` / `onRecordChange`：它自己已经不看也不写数据。
 */
import EmptyState from "../../../components/common/EmptyState";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export interface ExternalSuggestionLinkJobProps {
  /** 点「选择目标岗位」：请抽屉打开动作条上那个「设置目标岗位」Popover。 */
  onRequestLinkJob: () => void;
}

export function ExternalSuggestionLinkJob({ onRequestLinkJob }: ExternalSuggestionLinkJobProps) {
  useLocale();
  return (
    <div className="rf-ext-tab-empty">
      <EmptyState
        inline
        description={t("resumesPage.external.suggestions.noJobDescription")}
        actionLabel={t("resumesPage.external.suggestions.noJobAction")}
        onAction={onRequestLinkJob}
      />
    </div>
  );
}

export default ExternalSuggestionLinkJob;
