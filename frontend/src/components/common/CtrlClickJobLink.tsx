// SPDX-License-Identifier: Apache-2.0
/**
 * 「岗位名」的 Ctrl＋单击入口（2026-12-04 #5，外部简历这一半）。
 *
 * 约定（手册 #5，与求职进度的 #6 共用同一套交互与文案）：
 *
 * - **只有 Ctrl（macOS：Cmd）＋左键**才导航到 `/jobs?job_id=…`，同一窗口一次跳转；
 * - **普通点击什么都不做**——列表里的岗位名不再是"点一下就离开列表"的链接；
 *   外部组头本身是展开控件，普通点击照旧冒泡去展开／收起；
 * - 组合点击必须 `preventDefault()`（否则浏览器会按"新标签打开"处理）并
 *   `stopPropagation()`（否则组头会把这一下当成展开）；
 * - 键盘等价：聚焦后 Ctrl＋Enter 走同一条路径；
 * - **不挂悬停提示**（2026-12-04 #4）：气泡会盖住相邻行、也让列表看起来像"每个名字都
 *   有隐藏功能"；入口的可发现性交给手册与右键菜单，悬停只保留手型光标；
 * - 没有有效岗位 id 的调用方**不要**用它，直接渲染纯文本（死链比没有链接更糟）。
 *
 * 组件刻意做小：展开、选中、打开详情这些都不在这里，免得出现第二套"这一下点了算谁的"状态。
 */
import { Button } from "antd";
import type { ReactNode } from "react";

/** 组合键判定：Ctrl（Windows / Linux）与 Cmd（macOS）都认。 */
function withModifier(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.ctrlKey || event.metaKey;
}

interface Props {
  jobId: number;
  /** 目标岗位名（可见文字就是这个名字，无障碍名不应换成别的词）。 */
  children: ReactNode;
  className?: string;
  /** 真正导航出去：由面板传入 `navigate('/jobs?job_id=…')`。 */
  onOpen: (jobId: number) => void;
}

export function CtrlClickJobLink({ jobId, children, className, onOpen }: Props) {
  return (
    <Button
      type="link"
      className={className ?? "table-text-link external-resume-job-link"}
      // 普通点击不拦：让它照旧冒泡（组头据此展开／收起），离开列表这件事只走组合键。
      onClick={(event) => {
        if (!withModifier(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onOpen(jobId);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !withModifier(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onOpen(jobId);
      }}
    >
      {children}
    </Button>
  );
}

export default CtrlClickJobLink;
