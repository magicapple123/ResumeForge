// SPDX-License-Identifier: Apache-2.0
/**
 * 「已经撤销过哪些撤销点」的进程内记忆（#31）。
 *
 * 为什么要有它：同一处简历写入会同时出现在**工具明细**（MessageToolCallDetails）与
 * **本轮改动汇总**（RoundChangesCard）两张卡上。只靠组件内 state，在一边撤销后另一边
 * 仍是「可点」的，再点一次会拿旧的 `expected_revision` 去改已经变过的简历，得到一个
 * 看不懂的冲突错误。所以"撤销点是否已用过"放一份在模块级（进程内、不落库、不跨会话）。
 *
 * 不放进组件文件：`react-refresh/only-export-components` 要求"只导出组件的文件"，
 * 常量与订阅函数属于共享状态，单独成文件也让两份卡片都能 import 而不互相依赖。
 */
import { useEffect, useState } from "react";

/** 已撤销的撤销点集合（`resumeId:versionId`）。 */
const undoneVersions = new Set<string>();
const listeners = new Set<() => void>();

/** 撤销点的稳定 key：同一份简历的同一个命名版本只可能被撤销一次。 */
export function undoKey(resumeId: number, versionId: number): string {
  return `${resumeId}:${versionId}`;
}

function notifyListeners(): void {
  for (const listener of [...listeners]) listener();
}

/** 记下"这个撤销点已经用掉了"；重复记录不重复通知。 */
export function rememberUndone(key: string): void {
  if (undoneVersions.has(key)) return;
  undoneVersions.add(key);
  notifyListeners();
}

/** 清空记忆（测试隔离用；生产只在页面刷新时自然消失）。 */
export function resetUndoneVersions(): void {
  if (undoneVersions.size === 0) return;
  undoneVersions.clear();
  notifyListeners();
}

/** 订阅"这个撤销点是否已用过"；所有实例在同一刻看到同一个答案。 */
export function useUndone(key: string): boolean {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((value) => value + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return undoneVersions.has(key);
}
