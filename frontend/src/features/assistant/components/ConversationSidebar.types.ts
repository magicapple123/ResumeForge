// SPDX-License-Identifier: Apache-2.0
/** 会话列表对外的接线契约（2026-10-28 从 ConversationSidebar 拆出，压 500 行预算）。 */
import type {
  AssistantConversationBrief,
  AssistantConversationGroupRow,
  AssistantSurface,
} from "../../../types";
import type { ConversationGroup } from "./conversationGroups";

export interface Props {
  className?: string;
  surface?: AssistantSurface;
  conversations: AssistantConversationBrief[] | undefined;
  loading: boolean;
  /** L-12：分组注册表（含空组）。 */
  groupRows?: AssistantConversationGroupRow[];
  groupsLoading?: boolean;
  activeId: number | null;
  onCreate: (opts?: { groupName?: string; memoryOff?: boolean }) => void;
  onSelect: (id: number) => void;
  /** 单条删除：父级负责接口调用与刷新；返回 `false` 表示没删成功（此时不给撤销入口）。 */
  onDelete: (id: number) => void | Promise<boolean | void>;
  /** 撤销恢复成功后刷新列表（恢复不经过 `onDelete`，所以单列一个入口）。 */
  onRestored?: () => void | Promise<void>;
  onRename: (id: number, title: string) => void;
  onToggleFlag: (conversation: AssistantConversationBrief, field: "pinned" | "favorite") => void;
  onArchive: (conversation: AssistantConversationBrief, archived: boolean) => void;
  onFork: (conversation: AssistantConversationBrief) => void;
  onMoveToGroup: (conversation: AssistantConversationBrief) => void;
  /** L-13：会话菜单里的「本次不记忆 / 恢复记忆」（不改变已存记忆）。 */
  onToggleMemory?: (conversation: AssistantConversationBrief) => void;
  /** 新建分组：直接建一个空组，不要求先打开会话（L-12）。 */
  onCreateGroup?: () => void;
  /** 空组里的「在此组新建对话」：切草稿并记住组名（L-12）。 */
  onCreateInGroup?: (name: string) => void;
  /** 重命名分组：父级走组级批量接口（一次更新，不是 N 次单条）。 */
  onRenameGroup?: (from: string) => void;
  /** 解散分组：只清空组名，不删会话；`affected` 是组内会话数。 */
  onDissolveGroup?: (group: ConversationGroup) => void;
  /** 批量删除所选会话（传入才显示「批量选择」入口）；父级负责接口调用与刷新。 */
  onBatchDelete?: (ids: number[]) => void;
  /** 会话搜索输入框的受控值（P0-2：服务端 keyword 搜索）。缺省不显示搜索框。 */
  search?: string;
  /** 搜索输入变化回调（父级负责防抖触发重拉）。 */
  onSearchChange?: (value: string) => void;
  /** 收起会话栏（Q17）：只有宽档内联侧栏传入；Drawer / 浮窗不传。 */
  onCollapse?: () => void;
}
