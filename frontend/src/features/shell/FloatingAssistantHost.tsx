// SPDX-License-Identifier: Apache-2.0
/**
 * 悬浮球助手的宿主（清单 #12 从 `AppShell` 抽出来）。
 *
 * 原来这段 JSX 直接在 `AppShell` 里，而那个文件贴着 500 行预算；现在它只负责三件事：
 * 1. 外壳：`TouTouAssistantCard`（拖动、Esc、z-index 抬层都在卡片自己身上）；
 * 2. 浮窗里的完整助手页（懒加载，`compact` + `surface="floating"`）；
 * 3. 接住划词「问助手」的请求：打开卡片、把 `{text, autoSend}` 交给 `AssistantPage`，
 *    发送完成后清掉（否则关掉再开会重复发送）。
 *
 * 卡片关闭时 children 会整体卸载，所以"每次打开都是首帧"成立——预填与一次性发送
 * 都靠这一点，不需要额外的计数器。
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import PageSkeleton from "../../components/common/PageSkeleton";
import { AssistantPage } from "../../pages/registry";
import TouTouAssistantCard from "../tou-tou/TouTouAssistantCard";
import { onAskAssistant, type AskAssistantRequest } from "../tou-tou/touTouAskAssistant";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function FloatingAssistantHost({ open, onClose }: Props) {
  // 「问助手」请求：非 null 时卡片自己也会打开（用户可能正停在别的页面）。
  const [request, setRequest] = useState<AskAssistantRequest | null>(null);

  useEffect(() => onAskAssistant((next) => setRequest(next)), []);

  const close = useCallback(() => {
    setRequest(null);
    onClose();
  }, [onClose]);

  const opened = open || request !== null;

  return (
    <TouTouAssistantCard open={opened} onClose={close}>
      <Suspense fallback={<PageSkeleton rows={8} />}>
        {/* 打开时把焦点送进输入框（键盘用户开完就能打字）。 */}
        <AssistantPage
          compact
          surface="floating"
          autoFocusComposer={opened}
          initialPrompt={request ? { text: request.prompt, autoSend: request.autoSend } : null}
          onInitialPromptConsumed={() => setRequest(null)}
        />
      </Suspense>
    </TouTouAssistantCard>
  );
}
