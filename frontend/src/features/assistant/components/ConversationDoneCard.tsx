// SPDX-License-Identifier: Apache-2.0
/**
 * 助手会话完成后的跨页提醒卡（#3）。
 *
 * 流在后台跑完、用户已经切到别的页面时，`assistantStreamStore` 不持有会话列表与
 * 卡片组件，只通过 `conversationDoneNotice` 总线广播；本组件挂在全局 `GlobalOverlays`，
 * 订阅后在右下角弹出。纯内存、不落库，刷新即清空。
 *
 * 行为口径：
 * - 新提醒替换旧提醒，并把 6 秒倒计时重新计一遍；
 * - × 与 Esc 同义关闭；
 * - 「查看会话」跳回助手页对应会话，随后关闭卡片。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircleOutlined, CloseOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useNavigate } from "react-router-dom";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import {
  subscribeConversationDone,
  type ConversationDoneNotice,
} from "../conversationDoneNotice";

/** 提醒卡自动收起时长（秒，需求表 §完成提醒自动收）。 */
const AUTO_CLOSE_MS = 6000;

export default function ConversationDoneCard() {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这块文案不重渲染。
  useLocale();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<ConversationDoneNotice | null>(null);
  const timerRef = useRef<number | null>(null);

  const close = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setNotice(null);
  }, []);

  // 订阅总线：收到新提醒就替换内容并重启倒计时。
  useEffect(() => {
    const unsubscribe = subscribeConversationDone((next) => {
      setNotice(next);
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(close, AUTO_CLOSE_MS);
    });
    return unsubscribe;
  }, [close]);

  // Esc 与 × 同义：卡片挂在全局，键盘事件不经过触发器，单独监听 document。
  useEffect(() => {
    if (!notice) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [notice, close]);

  // 卸载时清掉倒计时，避免回调落到已卸载组件上。
  useEffect(
    () => () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  if (!notice) return null;

  const openConversation = () => {
    close();
    navigate(`/assistant?conversation=${notice.id}&surface=page`);
  };

  return (
    <div className="assistant-done-card" role="alert" aria-live="polite">
      <div className="assistant-done-card-head">
        <CheckCircleOutlined className="assistant-done-card-icon" aria-hidden="true" />
        <span className="assistant-done-card-title">{t("assistantDone.title")}</span>
        <Button
          type="text"
          size="small"
          className="assistant-done-card-close"
          aria-label={t("common.action.close")}
          onClick={close}
        >
          <CloseOutlined aria-hidden="true" />
        </Button>
      </div>
      <div className="assistant-done-card-body" title={notice.title}>
        {notice.title}
      </div>
      <div className="assistant-done-card-actions">
        <Button size="small" type="link" onClick={openConversation}>
          {t("assistantDone.viewConversation")}
        </Button>
      </div>
    </div>
  );
}
