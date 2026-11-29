// SPDX-License-Identifier: Apache-2.0
/**
 * #5 设置页：已归档会话管理。
 *
 * 从会话列表里筛出 ``archived === true`` 的条目：可恢复回对话列表，也可软删。
 * 取数与动作都复用 `api/assistant.ts` 既有接口，不在本卡内发新请求形态。
 */
import { App, Button, Card, Listy } from "antd";
import { useCallback, useEffect, useState } from "react";
import {
  deleteAssistantConversation,
  listAssistantConversations,
  updateAssistantConversation,
} from "../../api/assistant";
import type { AssistantConversationBrief } from "../../types/assistant";
import { ListyItem, ListyMeta } from "../../components/common/ListyItem";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { formatDateTime } from "../../utils/format";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export default function ArchivedConversationsCard() {
  useLocale();
  const { message, modal } = App.useApp();
  const [conversations, setConversations] = useState<AssistantConversationBrief[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const all = await listAssistantConversations("page");
      setConversations(all.filter((item) => item.archived === true));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("assistantUi.archived.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // 与设置页其它卡片同一写法：首屏取数放到微任务里，避免在 effect 里同步 setState。
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const restore = async (item: AssistantConversationBrief) => {
    setBusyId(item.id);
    try {
      await updateAssistantConversation(item.id, { archived: false });
      message.success(t("assistantUi.archived.toast.restored"));
      setConversations((previous) => previous.filter((entry) => entry.id !== item.id));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("assistantUi.archived.restoreFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (item: AssistantConversationBrief) => {
    modal.confirm({
      title: t("assistantUi.archived.confirm.deleteTitle"),
      content: t("assistantUi.archived.confirm.deleteBody", { title: item.title }),
      okText: t("assistantUi.archived.action.delete"),
      okButtonProps: { danger: true },
      cancelText: t("common.action.cancel"),
      onOk: async () => {
        setBusyId(item.id);
        try {
          await deleteAssistantConversation(item.id, "page");
          message.success(t("assistantUi.archived.toast.deleted"));
          setConversations((previous) => previous.filter((entry) => entry.id !== item.id));
        } catch (err) {
          message.error(
            err instanceof Error ? err.message : t("assistantUi.archived.deleteFailed"),
          );
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  return (
    <Card title={t("assistantUi.archived.title")} className="settings-card">
      <LoadingBlock spinning={loading}>
        {error ? (
          <ErrorState description={error} onRetry={() => void load()} retrying={loading} />
        ) : conversations.length === 0 ? (
          <EmptyState inline description={t("assistantUi.archived.empty")} />
        ) : (
          <Listy
            items={conversations}
            rowKey={(item) => item.id}
            itemRender={(item) => (
              <ListyItem
                actions={[
                  <Button
                    key="restore"
                    type="link"
                    size="small"
                    loading={busyId === item.id}
                    onClick={() => void restore(item)}
                  >
                    {t("assistantUi.archived.action.restore")}
                  </Button>,
                  <Button
                    key="delete"
                    type="link"
                    size="small"
                    danger
                    loading={busyId === item.id}
                    onClick={() => confirmDelete(item)}
                  >
                    {t("assistantUi.archived.action.delete")}
                  </Button>,
                ]}
              >
                <ListyMeta
                  title={item.title || t("assistantUi.archived.untitled")}
                  description={
                    <>
                      {t("assistantUi.sidebar.messageCount", { count: item.message_count })}
                      {item.updated_at ? ` · ${formatDateTime(item.updated_at)}` : ""}
                    </>
                  }
                />
              </ListyItem>
            )}
          />
        )}
      </LoadingBlock>
    </Card>
  );
}
