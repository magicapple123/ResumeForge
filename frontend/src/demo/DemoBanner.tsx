// SPDX-License-Identifier: Apache-2.0
/**
 * 在线体验（演示模式）常驻小条。
 *
 * 只在 `main.tsx` 的 `VITE_DEMO_MODE === "1"` 分支动态装载：普通构建里这个模块
 * 不进依赖图，打包器把整棵 `demo/*` 子树摇掉，主发行包不含本组件与其样式。
 *
 * 语义：演示站的接口都是录制快照回放、写操作一律 403、助手回复是预录内容；
 * 这条小条常驻顶部，先把"这是演示数据、改动无法保存"说在前面，避免访客
 * 误以为软件本身坏了。
 *
 * 文案刻意留在演示模块里，不进共享语言包：这样生产构建的产物里连这条提示
 * 文案都不会出现（语言包会被整包打进产物），演示组件真正做到零字节进入主包。
 * `demo/` 目录本身就在 CJK 棘轮的排除清单内。
 */
import { AlertOutlined } from "@ant-design/icons";
import type { Locale } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import "./demo-notice.css";

const BANNER_COPY: Record<Locale, string> = {
  "zh-CN": "在线体验 · 数据为演示回放，无法保存",
  "en-US": "Live demo · data is a recorded replay and cannot be saved",
};

export default function DemoBanner() {
  const locale = useLocale();
  const text = BANNER_COPY[locale] ?? BANNER_COPY["zh-CN"];
  return (
    <div className="rf-demo-banner" role="status" aria-label={text}>
      <AlertOutlined aria-hidden />
      <span className="rf-demo-banner-text">{text}</span>
    </div>
  );
}
