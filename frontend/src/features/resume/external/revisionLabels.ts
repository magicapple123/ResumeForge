// SPDX-License-Identifier: Apache-2.0
/**
 * 版本口径的**纯函数**（#15）：这一页是哪一版、提示条怎么写、点「最初上传」该跳哪一版。
 *
 * 单独成模块而不是塞进组件文件，沿用 `blockGeometry.ts` 的做法：
 * - 组件文件带 `react-refresh/only-export-components` 警告（导出常量/函数会破坏 Fast Refresh）；
 * - 这三条逻辑都能脱离 React 断言（来源分叉、倒序列表挑最早 upload、四种缺失组合的措辞），
 *   放进纯模块就不必为它们渲染一次弹层。
 */
import { t } from "../../../i18n";
import type { MessageKey } from "../../../i18n";
import { formatDateTime } from "../../../utils/format";
import type { ExternalResumeRevision } from "../../../api/externalResumes";
import { revisionSourceKey } from "./blockGeometry";

/**
 * "切到那一版"只需这三个字段。
 *
 * 刻意声明成 `ExternalResumeRevision` 的**子集**：历史版本列表那边照旧传完整行，
 * 弹层的同一个回调两处都能收，版本条也不必知道历史行的其余结构。
 */
export interface VersionPick {
  id: number;
  created_at: string;
  source: string;
  /** Q5：那一版文件的上传原件名（导出弹窗预览「原件名」用）；缺省 = 不知道。 */
  original_name?: string;
}

/** 正在看的那一版：提示条只需要时刻与来源两项。 */
export interface VersionMoment {
  /** 那一版的时刻（ISO）。深链只给了版本 id 时为空串，提示条就不写时间。 */
  at: string;
  /** 来源协议值（`upload` / `edit` / `restore` / `recognize`）。空串 = 不知道来源。 */
  source: string;
}

/**
 * 当前版本来源（协议值）→ 版本条上的措辞。
 *
 * `upload` 这一支**不说"当前"**：这一页就是用户最初交上来的那份，写"当前版本"又把
 * 歧义绕回来了。其余来源把"为什么不是最初那份"直接写在标签里，用户不用去别处找答案。
 */
export function versionLabelKey(source: string): MessageKey {
  if (source === "upload") return "externalEdit.versionBar.uploaded";
  if (source === "edit") return "externalEdit.versionBar.currentEdited";
  if (source === "restore") return "externalEdit.versionBar.currentRestored";
  if (source === "recognize") return "externalEdit.versionBar.currentRecognized";
  return "externalEdit.versionBar.current";
}

/**
 * 从历史版本列表里挑"最初上传的那一版"。
 *
 * 列表是**时间倒序**（后端 `created_at desc, id desc`），所以最早的一版在末尾：
 * 从尾部往前找第一条 `source === "upload"` 即为最初上传版。一条都没有（最初那份已被
 * 清理，见 #36）时如实回退到最早可用的一条，并让调用方把按钮文案改成「查看最早版本」。
 */
export function pickFirstUploaded(items: readonly ExternalResumeRevision[]): {
  revision: ExternalResumeRevision | null;
  fellBack: boolean;
} {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const candidate = items[index];
    if (candidate.source === "upload") return { revision: candidate, fellBack: false };
  }
  const earliest = items.length > 0 ? items[items.length - 1] : null;
  return { revision: earliest, fellBack: earliest !== null };
}

/** 时间与来源各自可能缺失，四种组合各有自己的措辞（占位符不能留空）。 */
export function revisionNoticeText(viewing: VersionMoment): string {
  const hasTime = viewing.at.length > 0;
  const hasSource = viewing.source.length > 0;
  if (hasSource && hasTime) {
    return t("externalEdit.versionView.noticeWithSource", {
      source: t(revisionSourceKey(viewing.source)),
      time: formatDateTime(viewing.at),
    });
  }
  if (hasSource) {
    return t("externalEdit.versionView.noticeSourceNoTime", {
      source: t(revisionSourceKey(viewing.source)),
    });
  }
  return hasTime
    ? t("externalEdit.versionView.notice", { time: formatDateTime(viewing.at) })
    : t("externalEdit.versionView.noticeNoTime");
}
