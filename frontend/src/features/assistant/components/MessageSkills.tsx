// SPDX-License-Identifier: Apache-2.0
/**
 * 一条用户消息用到的技能（T24，消息级）。
 *
 * 落库消息读 `context.skills`，乐观气泡读发送瞬间的快照——两处同一份渲染，
 * 前缀都写「使用」，不会一边「使用」一边「本对话启用」。
 *
 * 单独成文件（#26）：历史气泡与流式乐观气泡都要用，跟着任一方走都会造成
 * 循环引用或重复实现。
 */
import { Tag } from "antd";
import type { AssistantMessageSkill } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export default function MessageSkills({ skills }: { skills: AssistantMessageSkill[] }) {
  // 本组件用模块级 t()：必须订阅语言变化（`i18n/localeSubscription.test.ts` 会扫）。
  useLocale();
  if (skills.length === 0) return null;
  return (
    <div className="assistant-message-skills assistant-message-refs">
      <span className="assistant-message-refs-label">
        {t("conversationSkills.message.usedLabel")}
      </span>
      {skills.map((skill) => (
        <Tag key={skill.id} className="assistant-ref-chip">
          <span className="assistant-ref-chip-text">{skill.name}</span>
        </Tag>
      ))}
    </div>
  );
}
