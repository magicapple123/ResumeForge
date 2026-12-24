// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式菜单的占用登记（ISSUE-004 / 002 复用）：打开期间占用 `inline-menu:<id>` token，
 * 关闭时带原因释放；组件卸载兜底释放，防 token 泄漏导致划词条永久不出来。
 *
 * 抽成独立 hook：`InlineMarkContextMenu` 已有 480 行上限，占用接线不挤进组件本体。
 */
import { useEffect, useState } from "react";
import {
  acquireOverlay,
  releaseOverlay,
  type CloseReason,
  type OverlayKind,
} from "../../context-menu/overlayPresenceStore";

/** 生成稳定 token；`crypto.randomUUID` 不可用时退回时间戳 + 随机串。 */
function makeToken(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}:${crypto.randomUUID()}`;
  }
  return `${prefix}:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * @param open 菜单当前是否打开。
 * @param kind 占用类别；行内菜单默认 `menu`（Esc 取消才可能触发划词条恢复）。
 */
export function useInlineMenuPresence(open: boolean, kind: OverlayKind = "menu") {
  const [token] = useState(() => makeToken("inline-menu"));

  useEffect(() => {
    if (!open) return;
    acquireOverlay(token, kind);
    // 卸载 / 关闭兜底：异常路径下也把 token 放掉，reason 记为 programmatic（不可恢复）。
    return () => releaseOverlay(token, "programmatic");
  }, [open, token, kind]);

  /** 主动关闭时调用：带上真实关闭路径原因释放占用。 */
  const release = (reason: CloseReason) => releaseOverlay(token, reason);

  return { token, release };
}
