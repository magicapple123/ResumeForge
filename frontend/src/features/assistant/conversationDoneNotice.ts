// SPDX-License-Identifier: Apache-2.0
/**
 * 会话完成跨页提醒的轻量事件总线（#3）。
 *
 * 流在后台（用户已切到别的页面）跑完时，store 不持有会话列表与卡片组件，只负责把
 * 「哪个会话完成了」广播出去；`ConversationDoneCard` 在全局挂载点订阅，收到后弹
 * 右下角提醒。纯内存、不落库，刷新即清空。
 */

export interface ConversationDoneNotice {
  id: number;
  title: string;
}

type DoneListener = (notice: ConversationDoneNotice) => void;

const listeners = new Set<DoneListener>();

/** 广播一条完成提醒；没有订阅者时静默（卡片是加速器，不是必须成功的动作）。 */
export function notifyConversationDone(notice: ConversationDoneNotice): void {
  for (const listener of listeners) listener(notice);
}

/** 订阅完成提醒，返回退订函数（`useEffect` 直接返回它即可）。 */
export function subscribeConversationDone(listener: DoneListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 仅供测试：清空订阅，避免用例互相污染。 */
export function resetConversationDoneNoticeForTests(): void {
  listeners.clear();
}
