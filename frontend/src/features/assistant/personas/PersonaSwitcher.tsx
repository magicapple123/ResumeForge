// SPDX-License-Identifier: Apache-2.0
/**
 * 视角切换（T26 / #22 / #23）：页头右上角的一个下拉，**不是输入区上方的一排 Segmented**。
 *
 * 为什么在页头：视角是整段会话的属性（`chat_conversation.persona_id`），不是"这条消息
 * 带哪些技能"。放在正文首行会让它看起来像一个更大的技能开关。
 *
 * 形态要点（都是可观察的判据）：
 * - 触发按钮：`EyeOutlined` + 「视角 · {当前名}」+ ▾；
 * - 非默认视角：文字用品牌色 + 底色 `--rf-brand-wash`，一眼看出"开着视角"；
 * - 弹层：八个选项**各带一句说明**，按用途分三组并加组标题；当前项打勾；顶部复用
 *   `persona.hint`；容器限高（`.assistant-persona-menu` 的 max-height + 滚动）；
 * - 草稿态（还没有会话）**照样可选**：选完存在本地 store，第一句话建会话时一起上送
 *   （#22）。不再有"发送第一条消息后才能切换视角"这条禁用分支。
 *
 * 说明文字与后端 `Persona.summary` 是**两处各一份**：后端那份用于内置技能描述（数据），
 * 前端这份是界面文案（要走 i18n）。刻意不互相取——一个是数据、一个是翻译。
 */
import { CheckOutlined, EyeOutlined } from "@ant-design/icons";
import { Button, Popover, Typography } from "antd";
import { useEffect, useState } from "react";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AssistantSurface } from "../../../types";
import { onAssistantCommand } from "../assistantCommandBus";
import { useAssistantPersona } from "./useAssistantPersona";
import type { PersonaSelection } from "./personaApi";

const PERSONA_LABEL_KEYS: Record<string, MessageKey> = {
  hr_scan: "assistantBreadth.persona.hr_scan",
  interviewer: "assistantBreadth.persona.interviewer",
  headhunter: "assistantBreadth.persona.headhunter",
  offer_negotiate: "assistantBreadth.persona.offer_negotiate",
  pipeline_coach: "assistantBreadth.persona.pipeline_coach",
  overseas: "assistantBreadth.persona.overseas",
  reword: "assistantBreadth.persona.reword",
};

const PERSONA_DESC_KEYS: Record<string, MessageKey> = {
  "": "assistantBreadth.persona.desc.default",
  hr_scan: "assistantBreadth.persona.desc.hr_scan",
  interviewer: "assistantBreadth.persona.desc.interviewer",
  headhunter: "assistantBreadth.persona.desc.headhunter",
  offer_negotiate: "assistantBreadth.persona.desc.offer_negotiate",
  pipeline_coach: "assistantBreadth.persona.desc.pipeline_coach",
  overseas: "assistantBreadth.persona.desc.overseas",
  reword: "assistantBreadth.persona.desc.reword",
};

/**
 * 按用途分三组（#23）：八项平铺会让"选哪个"变成读八行字。
 *
 * 分组的完整性由 `PersonaSwitcher.test.tsx` 守着：`PERSONA_IDS` 里每个 id 必须
 * **恰好出现一次**，漏一个就红——漏项不会报错，只会在菜单里悄悄消失。
 */
const PERSONA_GROUPS: ReadonlyArray<{ titleKey: MessageKey; ids: readonly PersonaSelection[] }> = [
  {
    titleKey: "assistantBreadth.persona.group.resume",
    ids: ["", "hr_scan", "reword", "overseas"],
  },
  { titleKey: "assistantBreadth.persona.group.interview", ids: ["interviewer"] },
  {
    titleKey: "assistantBreadth.persona.group.decide",
    ids: ["headhunter", "offer_negotiate", "pipeline_coach"],
  },
];

interface Props {
  conversationId: number | null;
  /** 页面 / 浮窗各自保留一份草稿视角（#22）。 */
  surface?: AssistantSurface;
  onChanged?: () => void;
}

export default function PersonaSwitcher({ conversationId, surface = "page", onChanged }: Props) {
  useLocale();
  const { personaId, loading, saving, failed, setPersona } = useAssistantPersona(
    conversationId,
    surface,
    onChanged,
  );
  const [open, setOpen] = useState(false);
  // `/视角`（#26）：命令面板不复制一份八项菜单，只负责"打开页头这一个"。
  // 走总线而不是 props：弹层挂在页头，输入区不该为了一个回调把整条链都串起来。
  useEffect(
    () =>
      onAssistantCommand((detail) => {
        if (detail.action === "persona-menu") setOpen(true);
      }),
    [],
  );
  // 草稿态也可选：只有"正在读 / 正在写"才禁用（#22）。
  const disabled = loading || saving;
  const name = t(personaId ? PERSONA_LABEL_KEYS[personaId] : "assistantBreadth.persona.default");
  const isDefault = personaId === "";

  const menu = (
    <div
      className="assistant-persona-menu"
      role="menu"
      aria-label={t("assistantBreadth.persona.aria")}
    >
      <Typography.Text type="secondary" className="assistant-persona-menu-hint">
        {t("assistantBreadth.persona.hint")}
      </Typography.Text>
      {PERSONA_GROUPS.map((group) => (
        <div
          key={group.titleKey}
          className="assistant-persona-group"
          role="group"
          aria-label={t(group.titleKey)}
        >
          <Typography.Text type="secondary" className="assistant-persona-group-title">
            {t(group.titleKey)}
          </Typography.Text>
          {group.ids.map((option) => {
            const active = option === personaId;
            return (
              <button
                key={option || "default"}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                data-persona={option || "default"}
                className={`assistant-persona-option${active ? " is-active" : ""}`}
                onClick={() => {
                  setOpen(false);
                  if (!active) void setPersona(option);
                }}
              >
                <span className="assistant-persona-option-head">
                  <span className="assistant-persona-option-name">
                    {t(option ? PERSONA_LABEL_KEYS[option] : "assistantBreadth.persona.default")}
                  </span>
                  {active ? <CheckOutlined aria-hidden /> : null}
                </span>
                <span className="assistant-persona-option-desc">
                  {t(PERSONA_DESC_KEYS[option] ?? "assistantBreadth.persona.desc.default")}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  const trigger = (
    <Button
      type="text"
      size="small"
      icon={<EyeOutlined />}
      className={`assistant-persona-trigger${isDefault ? "" : " is-customized"}`}
      aria-label={`${t("assistantBreadth.persona.label")} · ${name}`}
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={disabled}
    >
      {t("assistantBreadth.persona.trigger", { name })}
      <span className="assistant-persona-caret" aria-hidden>
        ▾
      </span>
    </Button>
  );

  return (
    <>
      <Popover
        content={menu}
        trigger="click"
        placement="bottomRight"
        open={open}
        onOpenChange={setOpen}
      >
        {trigger}
      </Popover>
      {failed ? (
        <Typography.Text type="danger" role="status" className="assistant-persona-failed">
          {t("assistantBreadth.persona.error")}
        </Typography.Text>
      ) : null}
    </>
  );
}
