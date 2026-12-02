// SPDX-License-Identifier: Apache-2.0
/**
 * 跨页「助手正在生成…」全局指示条（#10）。
 *
 * 挂载在 GlobalOverlays，用户切到 /tracker 等非助手页面或直接刷新其他页面时：
 * - 首次挂载调用 bootstrapActiveAssistantRun()，自动发现并接管仍在运行中的后台 run；
 * - 实时展示会话标题与已累计工具步数；
 * - 点击跳回 `/assistant?conversation=<id>` 接续流式渲染；
 * - run 进入 done / cancelled / error 后随 store 状态立即消失。
 */
import { LoadingOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import {
  bootstrapActiveAssistantRun,
  getAssistantStreamState,
  subscribeAssistantStream,
} from "../hooks/assistantStreamStore";

export default function GlobalGeneratingIndicator() {
  useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const stream = useSyncExternalStore(
    subscribeAssistantStream,
    getAssistantStreamState,
    getAssistantStreamState,
  );

  useEffect(() => {
    void bootstrapActiveAssistantRun();
  }, []);

  if (
    !stream.sending ||
    stream.sendingConversationId === null ||
    location.pathname === "/assistant"
  ) {
    return null;
  }

  const displayTitle = stream.activeConversationTitle || t("assistantGenerating.untitled");
  const openConversation = () => {
    const surfaceParam = stream.activeSurface === "floating" ? "&surface=floating" : "";
    navigate(`/assistant?conversation=${stream.sendingConversationId}${surfaceParam}`);
  };

  return (
    <div className="assistant-generating-card" role="status" aria-live="polite">
      <div className="assistant-generating-card-head">
        <LoadingOutlined className="assistant-generating-card-icon" spin aria-hidden="true" />
        <span className="assistant-generating-card-title">{t("assistantGenerating.title")}</span>
      </div>
      <div className="assistant-generating-card-body" title={displayTitle}>
        {displayTitle}
      </div>
      <div className="assistant-generating-card-meta">
        {t("assistantGenerating.toolSteps", { count: stream.toolSteps })}
      </div>
      <div className="assistant-generating-card-actions">
        <Button size="small" type="link" onClick={openConversation}>
          {t("assistantGenerating.viewConversation")}
        </Button>
      </div>
    </div>
  );
}
