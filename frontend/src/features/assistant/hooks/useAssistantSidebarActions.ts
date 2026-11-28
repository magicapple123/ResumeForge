// SPDX-License-Identifier: Apache-2.0
/** 助手侧栏与分组动作域：技能开关、会话列表操作回调与「移动到分组」弹窗。
 *
 * 从 AssistantPage 整域下沉。会话列表的操作回调**必须继续全部 `useCallback` 且依赖数组
 * 逐字保留**：ConversationSidebar 包了 memo，流式期间页面级 state（streamingText）每个
 * delta 都在变，props 引用不稳定的话 memo 形同虚设。
 */
import { App } from "antd";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { t } from "../../../i18n";
import {
  dissolveAssistantConversationGroup,
  renameAssistantConversationGroup,
} from "../../../api/assistant";
import type { AssistantConversationBrief, AssistantSkill, AssistantSurface } from "../../../types";
import { resetDraftGroup, setDraftGroup } from "../groups/groupDraft";
import { resetMemoryDraft, setDraftMemoryOff } from "../memory/memoryDraft";
import type { useAssistantConversations } from "./useAssistantConversations";
import type { ConversationGroup } from "../components/conversationGroups";

type MessageApi = ReturnType<typeof App.useApp>["message"];
type ModalApi = ReturnType<typeof App.useApp>["modal"];
export type GroupEditorMode = "move" | "create" | "createEmpty" | "rename";

/** 会话域的对外接口：入参签名直接取自 `useAssistantConversations` 的返回值，改一处即可同步。 */
type ConversationsApi = ReturnType<typeof useAssistantConversations>;

interface Options {
  message: MessageApi;
  modal: ModalApi;
  /** 会话域整体传入：本 hook 只排布它的返回值，不再逐项转手 8 个函数签名。 */
  conversations: ConversationsApi;
  reloadSkills: () => Promise<void>;
  /** T24：勾选只改本地"待发送"状态（同步、不发请求）。 */
  toggleSkill: (skill: AssistantSkill, enabled: boolean) => void;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setGroupTarget: Dispatch<SetStateAction<AssistantConversationBrief | null>>;
  setGroupValue: Dispatch<SetStateAction<string>>;
  setGroupMode: Dispatch<SetStateAction<GroupEditorMode>>;
  setGroupFrom: Dispatch<SetStateAction<string>>;
  groupTarget: AssistantConversationBrief | null;
  groupValue: string;
  groupMode: GroupEditorMode;
  groupFrom: string;
  /** 草稿分组按 surface 分键（L-12）。 */
  surface: AssistantSurface;
}

export function useAssistantSidebarActions({
  message,
  modal,
  conversations,
  reloadSkills,
  toggleSkill,
  setHistoryOpen,
  setGroupTarget,
  setGroupValue,
  setGroupMode,
  setGroupFrom,
  groupTarget,
  groupValue,
  groupMode,
  groupFrom,
  surface,
}: Options) {
  const {
    activeId,
    conversations: conversationList,
    detail,
    startDraft,
    forkConversation,
    reloadConversations,
    reloadGroups,
    createGroup,
    removeConversation,
    saveConversationTitle,
    selectConversation,
    updateConversation,
    updateConversationFlags,
  } = conversations;
  const handleToggleSkill = useCallback(
    async (skill: AssistantSkill, enabled: boolean) => {
      try {
        await toggleSkill(skill, enabled);
        message.success(
          t(
            enabled
              ? "assistantHooks.sidebar.success.skillEnabled"
              : "assistantHooks.sidebar.success.skillDisabled",
            { name: skill.name },
          ),
        );
      } catch (error) {
        message.error(
          error instanceof Error ? error.message : t("assistantHooks.sidebar.error.toggleSkill"),
        );
        await reloadSkills();
      }
    },
    [message, reloadSkills, toggleSkill],
  );

  // 会话列表的操作回调全部 useCallback：ConversationSidebar 包了 memo，流式期间
  // 页面级 state（streamingText）每个 delta 都在变，props 引用不稳定的话 memo 形同虚设。
  /**
   * 「新对话」= 进入草稿态，**不发请求**（F32）。
   *
   * 三支：已在草稿 → 只提示；当前就是一条空会话 → 留在原地；其余 → 切草稿。
   * 会话记录由第一条消息懒创建，连点五次不会在历史里堆出五条「新对话 · 0 条」。
   */
  const handleSidebarCreate = useCallback(
    (opts?: { memoryOff?: boolean }) => {
      setHistoryOpen(false);
      // L-12：普通「新对话」不继承上一次的临时分组（分组气泡的入口另有 opts）。
      resetDraftGroup(surface);
      // L-13：临时入口 = 本次新建就不记忆；普通入口显式关掉，避免继承。
      const temporary = Boolean(opts?.memoryOff);
      if (activeId === null && detail === null) {
        setDraftMemoryOff(surface, temporary);
        if (!temporary) message.info(t("assistantUi.sidebar.toast.alreadyNew"));
        return;
      }
      const empty =
        activeId !== null &&
        detail !== null &&
        (detail.messages_total ?? detail.messages.length) === 0;
      if (empty) {
        resetMemoryDraft(surface);
        // 0 条消息的空会话没有"首条消息懒创建"这一跳：临时入口直接改这段会话。
        if (temporary) void updateConversation(activeId, { memory_off: true });
        return;
      }
      setDraftMemoryOff(surface, temporary);
      startDraft();
    },
    [activeId, detail, message, setHistoryOpen, startDraft, surface, updateConversation],
  );

  const handleSidebarSelect = useCallback(
    (id: number) => {
      setHistoryOpen(false);
      selectConversation(id);
    },
    [selectConversation, setHistoryOpen],
  );
  const handleSidebarDelete = useCallback(
    (id: number) => removeConversation(id),
    [removeConversation],
  );
  // 撤销「删除会话」后列表要追上：恢复走的是回收站接口，不经过 removeConversation。
  const handleSidebarRestored = useCallback(() => reloadConversations(), [reloadConversations]);

  const handleSidebarBatchDelete = useCallback(
    (ids: number[]) => {
      // 批量删除：逐条走同一条删除通路（内部会刷新列表）。
      for (const id of ids) void removeConversation(id);
    },
    [removeConversation],
  );

  const handleSidebarRename = useCallback(
    (id: number, title: string) => void saveConversationTitle(id, title),
    [saveConversationTitle],
  );

  const handleSidebarToggleFlag = useCallback(
    (conversation: AssistantConversationBrief, field: "pinned" | "favorite") =>
      void updateConversationFlags(conversation, field),
    [updateConversationFlags],
  );

  const handleSidebarArchive = useCallback(
    (conversation: AssistantConversationBrief, archived: boolean) =>
      void updateConversation(conversation.id, { archived }),
    [updateConversation],
  );

  /**
   * 临时对话（F34）：切换「本次不记忆」。
   *
   * 只改会话的开关，不动 assistant_memory 里的任何一行——关闭开关会恢复后续读写，
   * 已经存下的记忆要删得去设置页逐条删。提示语必须把这一点说清（Toast 带对象）。
   */
  const handleMemoryOffChange = useCallback(
    async (conversationId: number | null, off: boolean) => {
      if (conversationId === null) {
        // L-13 草稿态：还没有会话可 PATCH，只改「首条消息懒创建」时要上送的草稿标记。
        setDraftMemoryOff(surface, off);
        return;
      }
      const updated = await updateConversation(conversationId, { memory_off: off });
      if (updated) {
        message.success(
          t(
            off
              ? "assistantHooks.sidebar.success.memoryOff"
              : "assistantHooks.sidebar.success.memoryOn",
          ),
        );
      }
    },
    [message, surface, updateConversation],
  );

  const handleSidebarFork = useCallback(
    (conversation: AssistantConversationBrief) => void forkConversation(conversation.id),
    [forkConversation],
  );

  const openGroupModal = useCallback(
    (conversation: AssistantConversationBrief) => {
      setGroupMode("move");
      setGroupTarget(conversation);
      setGroupValue(conversation.group_name);
      setGroupFrom("");
    },
    [setGroupFrom, setGroupMode, setGroupTarget, setGroupValue],
  );

  const closeGroupEditor = () => {
    setGroupTarget(null);
    setGroupValue("");
    setGroupFrom("");
    setGroupMode("move");
  };

  /** 新建组：L-12 起可以直接建空组，不再要求先打开一段会话。 */
  const openCreateGroup = useCallback(() => {
    setGroupMode("createEmpty");
    setGroupTarget(null);
    setGroupValue("");
    setGroupFrom("");
  }, [setGroupFrom, setGroupMode, setGroupTarget, setGroupValue]);

  /** 空组里的「在此组新建对话」：记下草稿分组，切到草稿态；首条消息懒创建时带入。 */
  const handleCreateInGroup = useCallback(
    (name: string) => {
      setDraftGroup(surface, name);
      // 分组入口是普通新对话：不继承上一次的临时状态。
      resetMemoryDraft(surface);
      setHistoryOpen(false);
      startDraft();
    },
    [setHistoryOpen, startDraft, surface],
  );

  const openRenameGroup = useCallback(
    (name: string) => {
      setGroupMode("rename");
      setGroupTarget(null);
      setGroupFrom(name);
      setGroupValue(name);
    },
    [setGroupFrom, setGroupMode, setGroupTarget, setGroupValue],
  );

  /** 一条组级 UPDATE；重名 = 合并，调用前由 confirmGroup 先确认。 */
  const doRenameGroup = async (from: string, to: string) => {
    try {
      const result = await renameAssistantConversationGroup(from, to);
      await Promise.all([reloadConversations(), reloadGroups()]);
      message.success(
        t("assistantHooks.sidebar.success.groupRenamed", {
          from,
          to,
          count: result.affected,
        }),
      );
      closeGroupEditor();
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t("assistantHooks.sidebar.error.renameGroup"),
      );
    }
  };

  const handleDissolveGroup = useCallback(
    (group: ConversationGroup) => {
      modal.confirm({
        title: t("assistantUi.group.dissolveTitle", { name: group.name }),
        content: t("assistantUi.group.dissolveContent", { count: group.items.length }),
        okText: t("assistantUi.group.dissolve"),
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            const result = await dissolveAssistantConversationGroup(group.name);
            await Promise.all([reloadConversations(), reloadGroups()]);
            message.success(
              t("assistantHooks.sidebar.success.groupDissolved", {
                name: group.name,
                count: result.affected,
              }),
            );
          } catch (error) {
            message.error(
              error instanceof Error
                ? error.message
                : t("assistantHooks.sidebar.error.dissolveGroup"),
            );
          }
        },
      });
    },
    [message, modal, reloadConversations, reloadGroups],
  );

  const confirmGroup = async () => {
    const value = groupValue.trim();
    if (!value) return;

    if (groupMode === "createEmpty") {
      const created = await createGroup(value);
      if (created) {
        message.success(
          t("assistantHooks.sidebar.success.createdEmptyGroup", { name: created.name }),
        );
        closeGroupEditor();
      }
      return;
    }

    if (groupMode === "rename") {
      if (value === groupFrom) {
        closeGroupEditor();
        return;
      }
      const merges = (conversationList ?? []).some(
        (item) => item.group_name === value && item.group_name !== groupFrom,
      );
      if (merges) {
        modal.confirm({
          title: t("assistantUi.group.mergeTitle", { name: value }),
          content: t("assistantUi.group.mergeContent"),
          okText: t("assistantUi.group.mergeAction"),
          onOk: () => doRenameGroup(groupFrom, value),
        });
        return;
      }
      await doRenameGroup(groupFrom, value);
      return;
    }

    if (!groupTarget) return;
    const updated = await updateConversation(groupTarget.id, { group_name: value });
    if (updated) {
      message.success(
        groupMode === "create"
          ? t("assistantHooks.sidebar.success.createdGroup", { name: value })
          : value
            ? t("assistantHooks.sidebar.success.movedToGroup", { name: value })
            : t("assistantHooks.sidebar.success.removedFromGroup"),
      );
      closeGroupEditor();
    }
  };

  const handleMemoryToggle = useCallback(
    (conversation: { id: number; memory_off?: boolean }) => {
      void handleMemoryOffChange(conversation.id, !conversation.memory_off);
    },
    [handleMemoryOffChange],
  );

  return {
    handleToggleSkill,
    handleSidebarCreate,
    handleSidebarSelect,
    handleSidebarDelete,
    handleSidebarRestored,
    handleSidebarBatchDelete,
    handleSidebarRename,
    handleSidebarToggleFlag,
    handleSidebarArchive,
    handleSidebarFork,
    handleMemoryOffChange,
    handleMemoryToggle,
    openGroupModal,
    openCreateGroup,
    handleCreateInGroup,
    openRenameGroup,
    handleDissolveGroup,
    confirmGroup,
    closeGroupEditor,
  };
}
