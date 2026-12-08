// SPDX-License-Identifier: Apache-2.0
/**
 * 「回到底部」悬浮按钮（问题 A）。
 *
 * 流式期间用户上翻退出吸底后出现；点击滚到底并恢复吸底跟随。从 `AssistantPage` 抽出来
 * 是为了让那个页面留在 500 行预算内（它已经贴着上限），行为与样式类名都不变。
 */
import { ArrowDownOutlined } from "@ant-design/icons";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  onClick: () => void;
}

export default function AssistantScrollBottomButton({ onClick }: Props) {
  // 模块级 t() 不会自己跟着语言变：显式订阅一次，切换语言时这个按钮才重渲染。
  useLocale();
  return (
    // z-index 用页面内局部浮层的个位数一档，不与悬浮球/浮窗（1000+）冲突。
    <button
      type="button"
      className="assistant-scroll-bottom"
      aria-label={t("responsive.assistant.scrollBottom")}
      title={t("responsive.assistant.scrollBottom")}
      onClick={onClick}
    >
      <ArrowDownOutlined aria-hidden="true" />
    </button>
  );
}
