// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板（台账 #26）：输入框上方的一个 listbox，两段内容——内置命令与技能。
 *
 * 纯展示组件：开合、过滤、选中后的写回都在 `useSlashCommands`，这里只负责"长什么样"与
 * 鼠标交互。三条可观察的约定：
 * 1. `↑`/`↓` 的高亮与鼠标 hover 是**同一份状态**（`activeIndex`），不会出现两个高亮；
 * 2. 每一项 `role="option"`，容器 `role="listbox"`，`aria-activedescendant` 由输入框指向
 *    高亮项（见 `AssistantComposer` 上的三个 aria 属性）——读屏能跟着键盘走；
 * 3. 鼠标按下不抢焦点（`onMouseDown` 里 `preventDefault`），否则写完光标就跑到面板上了。
 */

import { CheckOutlined, ExperimentOutlined } from "@ant-design/icons";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import "./composerSlashMenu.css";
import type { SlashItem } from "./slashCommands";

export interface SlashMenuProps {
  items: readonly SlashItem[];
  activeIndex: number;
  /** 供 `aria-controls` / `aria-activedescendant` 拼 id。 */
  listId: string;
  /** 鼠标 hover 到第几项（与键盘共用同一份高亮）。 */
  onHover: (index: number) => void;
  onSelect: (item: SlashItem) => void;
}

/** 一条候选。命令与技能只有徽标与右侧勾号不同，行结构共用。 */
function SlashRow({
  item,
  index,
  active,
  listId,
  onHover,
  onSelect,
}: {
  item: SlashItem;
  index: number;
  active: boolean;
  listId: string;
  onHover: (index: number) => void;
  onSelect: (item: SlashItem) => void;
}) {
  const badge =
    item.kind === "command"
      ? t("assistantComposer.slash.badge.command")
      : t("assistantComposer.slash.badge.skill");
  return (
    <div
      id={`${listId}-option-${index}`}
      role="option"
      aria-selected={active}
      className={`assistant-slash-option${active ? " is-active" : ""}`}
      onMouseEnter={() => onHover(index)}
      // 按下不抢焦点：否则选完技能光标不在输入框里，用户接着打字会落到面板上。
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onSelect(item)}
    >
      {item.kind === "skill" ? (
        <ExperimentOutlined className="assistant-slash-option-icon" aria-hidden="true" />
      ) : null}
      <span className="assistant-slash-option-text">
        <span className="assistant-slash-option-name">
          <span className="assistant-slash-option-badge">{badge}</span>
          <span>{"/"}</span>
          <span className="assistant-slash-option-label">{item.label}</span>
        </span>
        {item.description ? (
          <span className="assistant-slash-option-desc">{item.description}</span>
        ) : null}
      </span>
      {item.kind === "skill" && item.selected ? (
        <CheckOutlined className="assistant-slash-option-check" aria-hidden="true" />
      ) : null}
    </div>
  );
}

export default function SlashMenu({
  items,
  activeIndex,
  listId,
  onHover,
  onSelect,
}: SlashMenuProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后面板文案不重渲染。
  useLocale();
  return (
    <div className="assistant-slash-menu" data-testid="slash-menu">
      <div className="assistant-slash-hint">{t("assistantComposer.slash.hint")}</div>
      {items.length === 0 ? (
        <div className="assistant-slash-empty" data-testid="slash-empty" role="status">
          <span className="assistant-slash-empty-title">{t("assistantComposer.slash.empty")}</span>
          <span className="assistant-slash-empty-hint">
            {t("assistantComposer.slash.emptyHint")}
          </span>
        </div>
      ) : (
        <div
          className="assistant-slash-list"
          role="listbox"
          id={listId}
          aria-label={t("assistantComposer.slash.aria.list")}
        >
          {items.map((item, index) => (
            <SlashRow
              key={item.key}
              item={item}
              index={index}
              active={index === activeIndex}
              listId={listId}
              onHover={onHover}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}
