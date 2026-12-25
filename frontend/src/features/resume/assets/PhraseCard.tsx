// SPDX-License-Identifier: Apache-2.0
/**
 * 一条「常用表达」卡片：正文 + 岗位标签（最多露 3 个，余下 +N）+ 动作行。
 * 元信息不在这里展示；⋯ 菜单保留「编辑 / 复制文字 / 删除」三项。
 */
import {
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  MoreOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import { Button, Dropdown, Tag, Tooltip } from "antd";
import type { MenuProps } from "antd";
import { stripMarkers } from "../preview/richText";
import { at } from "./i18n";
import type { ResumePhrase } from "./types";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  phrase: ResumePhrase;
  /** 1-based，仅用于 aria-label（"插入第 N 条常用表达"）。 */
  index: number;
  insertEnabled: boolean;
  insertDisabledReason?: string;
  onInsert?: (phrase: ResumePhrase) => void;
  onRequestDelete?: (phrase: ResumePhrase) => void;
  onCopy?: (phrase: ResumePhrase) => void;
  onEdit?: (phrase: ResumePhrase) => void;
}

const MAX_VISIBLE_TAGS = 3;

export default function PhraseCard({
  phrase,
  index,
  insertEnabled,
  insertDisabledReason,
  onInsert,
  onRequestDelete,
  onCopy,
  onEdit,
}: Props) {
  useLocale();
  const plainText = stripMarkers(phrase.text);
  const visibleTags = phrase.job_tags.slice(0, MAX_VISIBLE_TAGS);
  const extraTags = phrase.job_tags.length - visibleTags.length;

  const [menuOpen, setMenuOpen] = useState(false);
  const menuItems: MenuProps["items"] = [];
  if (onEdit)
    menuItems.push({ key: "edit", icon: <EditOutlined />, label: at("assets.action.edit") });
  if (onCopy)
    menuItems.push({ key: "copy", icon: <CopyOutlined />, label: at("assets.action.copy") });
  if (onRequestDelete) {
    menuItems.push({
      key: "delete",
      icon: <DeleteOutlined />,
      label: at("assets.action.delete"),
      danger: true,
    });
  }
  const handleMenuClick: MenuProps["onClick"] = ({ key }) => {
    setMenuOpen(false);
    if (key === "edit") onEdit?.(phrase);
    else if (key === "copy") onCopy?.(phrase);
    else if (key === "delete") onRequestDelete?.(phrase);
  };
  const handleMoreKeyDown = (event: React.KeyboardEvent) => {
    if (!menuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const menu = globalThis.document.querySelector<HTMLElement>(
      ".resume-phrase-card-menu .ant-dropdown-menu",
    );
    if (!menu) return;
    event.preventDefault();
    menu.focus();
  };

  return (
    <div data-phrase-id={phrase.id} className="resume-phrase-card">
      <p className="resume-phrase-card-text">{plainText}</p>
      {visibleTags.length > 0 ? (
        <div className="resume-phrase-card-tags">
          {visibleTags.map((tag) => (
            <Tag key={tag} color="geekblue">
              {tag}
            </Tag>
          ))}
          {extraTags > 0 ? <Tag>+{extraTags}</Tag> : null}
        </div>
      ) : null}
      <div className="resume-phrase-card-actions">
        <Tooltip
          title={
            insertEnabled
              ? undefined
              : insertDisabledReason || at("assets.action.insertUnavailable")
          }
        >
          <span className="resume-phrase-card-insert">
            <Button
              size="small"
              type="primary"
              ghost
              icon={<DownloadOutlined />}
              disabled={!insertEnabled || !onInsert || undefined}
              aria-label={at("assets.action.insertAria", { index })}
              onClick={() => onInsert?.(phrase)}
            >
              {at("assets.action.insert")}
            </Button>
          </span>
        </Tooltip>
        {menuItems.length > 0 ? (
          <Dropdown
            menu={{ items: menuItems, onClick: handleMenuClick }}
            trigger={["click"]}
            placement="bottomRight"
            classNames={{ root: "resume-phrase-card-menu" }}
            open={menuOpen}
            onOpenChange={setMenuOpen}
          >
            <Button
              size="small"
              type="text"
              icon={<MoreOutlined />}
              aria-label={at("assets.action.moreAria", { index })}
              aria-haspopup="menu"
              onKeyDown={handleMoreKeyDown}
            />
          </Dropdown>
        ) : null}
      </div>
    </div>
  );
}
