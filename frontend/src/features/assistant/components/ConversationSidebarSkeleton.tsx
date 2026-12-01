// SPDX-License-Identifier: Apache-2.0
/** 首次加载的侧栏骨架：会话行、分组横条与组内缩进行（L-11）。
 *
 * 行高与真实行一致，数据回来后列表不跳；比整块 LoadingBlock 更接近最终布局。
 */
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export default function ConversationSidebarSkeleton() {
  useLocale();
  return (
    <div
      className="assistant-conversation-skeleton"
      role="status"
      aria-busy="true"
      aria-label={t("assistantUi.sidebar.loading")}
    >
      {/* 视觉上是骨架，读屏仍应听到「正在加载对话」；测试也按这句断言。 */}
      <span className="rf-sr-only">{t("assistantUi.sidebar.loading")}</span>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="assistant-conversation-skeleton-row">
          <i style={{ width: `${46 + ((index * 9) % 32)}%` }} />
          <i style={{ width: 26 }} />
        </div>
      ))}
      <div className="assistant-conversation-skeleton-band">
        <i style={{ width: 58 }} />
      </div>
      {[0, 1].map((group) => (
        <div key={group} className="assistant-conversation-skeleton-group">
          <div className="assistant-conversation-skeleton-row assistant-conversation-skeleton-group-head">
            <i style={{ width: 84 }} />
            <i style={{ width: 18 }} />
          </div>
          {[0, 1, 2].map((row) => (
            <div key={row} className="assistant-conversation-skeleton-row">
              <i style={{ width: `${44 + row * 8}%` }} />
              <i style={{ width: 24 }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
