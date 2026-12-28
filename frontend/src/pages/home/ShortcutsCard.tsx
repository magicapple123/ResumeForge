// SPDX-License-Identifier: Apache-2.0
/**
 * 快捷入口卡 + 自定义弹窗：勾选内置入口（至少保留 1 项），并可添加常用网站链接。
 * （自 HomePage 拆出：shortcut state×3、saveShortcuts、loadShortcutKeys、
 * SHORTCUT_STORAGE_KEY、DEFAULT_SHORTCUT_KEYS 随唯一消费者下沉；
 * MENU_ITEMS 自 "../../App" 导入——与原页面同一绑定。）
 *
 * 内置入口存旧键 `rf.home.shortcuts`（路由 key 数组）；自定义链接独立存
 * `rf.home.shortcuts.custom`（见 ./shortcutStorage.ts），两套数据互不影响。
 */
import { DeleteOutlined, EditOutlined, LinkOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Card, Checkbox, Input, Modal, Typography } from "antd";
import { Link } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { MENU_ITEMS } from "../../features/shell/navigationConfig";
import {
  MAX_CUSTOM_SHORTCUTS,
  generateCustomShortcutId,
  loadCustomShortcuts,
  normalizeShortcutUrl,
  saveCustomShortcuts,
  validateCustomShortcut,
  type CustomShortcut,
} from "./shortcutStorage";

/** 快捷入口默认值（与旧版 7 项一致）；完整可选项见 App.tsx 的 MENU_ITEMS。 */
const DEFAULT_SHORTCUT_KEYS = [
  "/jobs",
  "/resumes",
  "/apply",
  "/tracker",
  "/interview",
  "/analytics",
  "/settings",
];

const SHORTCUT_STORAGE_KEY = "rf.home.shortcuts";

export interface ShortcutNavItem {
  key: string;
  icon: ReactNode;
  labelKey: MessageKey;
}

/** 从 localStorage 读取已保存的快捷入口 key 数组；缺省/非法时回退默认。 */
function loadShortcutKeys(defaultKeys: readonly string[]): string[] {
  try {
    const raw = localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return [...defaultKeys];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [...defaultKeys];
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return [...defaultKeys];
  }
}

/** 自定义链接图标：先取站点 `/favicon.ico`，加载失败回退统一链接图标。 */
function CustomShortcutFavicon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="home-shortcut-icon">
        <LinkOutlined />
      </span>
    );
  }
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    origin = "";
  }
  return (
    <img
      className="home-shortcut-favicon"
      src={`${origin}/favicon.ico`}
      width={18}
      height={18}
      loading="lazy"
      referrerPolicy="no-referrer"
      alt=""
      onError={() => setFailed(true)}
    />
  );
}

export function ShortcutsCard({
  items = MENU_ITEMS,
  defaultKeys = DEFAULT_SHORTCUT_KEYS,
}: {
  /** Browser preview passes its combined nav list; desktop defaults to the shared MENU_ITEMS. */
  items?: readonly ShortcutNavItem[];
  defaultKeys?: readonly string[];
} = {}) {
  // 本组件用模块级 t()，必须订阅语言变化。
  useLocale();
  // 内置入口：用户可自定义的 key 集合（顺序即渲染顺序），缺省回退默认 7 项。
  const [shortcutKeys, setShortcutKeys] = useState<string[]>(() => loadShortcutKeys(defaultKeys));
  // 已保存的自定义网站链接。
  const [customLinks, setCustomLinks] = useState<CustomShortcut[]>(() => loadCustomShortcuts());
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false);
  const [draftKeys, setShortcutDraft] = useState<string[]>(shortcutKeys);
  const [draftLinks, setDraftLinks] = useState<CustomShortcut[]>([]);
  /** 保存校验未通过的行：`草稿 id → 字段原因`；保存前清空。 */
  const [draftIssues, setDraftIssues] = useState<Record<string, "label" | "url" | "dup">>({});

  const openModal = () => {
    setShortcutDraft(shortcutKeys);
    setDraftLinks(customLinks.map((link) => ({ ...link })));
    setDraftIssues({});
    setShortcutModalOpen(true);
  };

  const addCustomLink = () => {
    if (draftLinks.length >= MAX_CUSTOM_SHORTCUTS) return;
    setDraftLinks((prev) => [...prev, { id: generateCustomShortcutId(), label: "", url: "" }]);
  };

  const removeCustomLink = (id: string) => {
    setDraftLinks((prev) => prev.filter((link) => link.id !== id));
    setDraftIssues((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const patchCustomLink = (id: string, patch: Partial<CustomShortcut>) => {
    setDraftLinks((prev) => prev.map((link) => (link.id === id ? { ...link, ...patch } : link)));
    setDraftIssues((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  /** 保存：先校验全部草稿行，有问题标红并阻止；通过后同时写两个键。 */
  const handleSave = () => {
    const issues: Record<string, "label" | "url" | "dup"> = {};
    const cleaned: CustomShortcut[] = [];
    draftLinks.forEach((draft, index) => {
      const result = validateCustomShortcut(draft, draftLinks.slice(0, index));
      if (!result.ok) {
        issues[draft.id] = result.issue ?? "url";
        return;
      }
      const normalized = normalizeShortcutUrl(draft.url) ?? "";
      cleaned.push({ id: draft.id, label: draft.label.trim(), url: normalized });
    });
    setDraftIssues(issues);
    if (draftKeys.length === 0 || Object.keys(issues).length > 0) return;

    const nextKeys = draftKeys.length > 0 ? draftKeys : [...defaultKeys];
    setShortcutKeys(nextKeys);
    setCustomLinks(cleaned);
    localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(nextKeys));
    saveCustomShortcuts(cleaned);
    setShortcutModalOpen(false);
  };

  // 按用户选择顺序，从 MENU_ITEMS 取出可渲染的快捷入口（过滤掉已不存在的 key）。
  const shortcuts = shortcutKeys
    .map((key) => items.find((item) => item.key === key))
    .filter((item): item is (typeof MENU_ITEMS)[number] => Boolean(item));

  const issueText = (id: string) => {
    const issue = draftIssues[id];
    if (issue === "label") return t("shortcutsCard.custom.errorLabel");
    if (issue === "url") return t("shortcutsCard.custom.errorUrl");
    if (issue === "dup") return t("shortcutsCard.custom.errorDupUrl");
    return "";
  };

  return (
    <>
      <Card
        style={{ marginTop: 16 }}
        title={t("shortcutsCard.card.title")}
        extra={
          <Button
            type="text"
            size="small"
            icon={<EditOutlined />}
            aria-label={t("shortcutsCard.action.editAria")}
            data-testid="shortcuts-edit"
            onClick={openModal}
          >
            {t("shortcutsCard.action.edit")}
          </Button>
        }
      >
        <div className="home-shortcuts">
          {shortcuts.map((item) => (
            <Link key={item.key} to={item.key} className="home-shortcut">
              <span className="home-shortcut-icon">{item.icon}</span>
              <span className="home-shortcut-label">{t(item.labelKey)}</span>
            </Link>
          ))}
          {customLinks.map((link) => (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="home-shortcut"
            >
              <CustomShortcutFavicon url={link.url} />
              <span className="home-shortcut-label">{link.label}</span>
            </a>
          ))}
        </div>
      </Card>

      <Modal
        title={t("shortcutsCard.modal.title")}
        open={shortcutModalOpen}
        onCancel={() => setShortcutModalOpen(false)}
        footer={[
          <Button
            key="restore"
            data-testid="shortcuts-restore"
            onClick={() => setShortcutDraft([...defaultKeys])}
          >
            {t("shortcutsCard.action.restoreDefault")}
          </Button>,
          <Button
            key="save"
            type="primary"
            data-testid="shortcuts-save"
            disabled={draftKeys.length === 0}
            onClick={handleSave}
          >
            {t("common.action.save")}
          </Button>,
        ]}
      >
        <Typography.Text type="secondary">{t("shortcutsCard.modal.hint")}</Typography.Text>
        <Checkbox.Group
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "8px 16px",
            marginTop: 12,
          }}
          value={draftKeys}
          options={items.map((item) => ({ value: item.key, label: t(item.labelKey) }))}
          onChange={(values) => setShortcutDraft(values as string[])}
        />

        <div className="home-shortcuts-custom" data-testid="shortcuts-custom-section">
          <Typography.Text strong>{t("shortcutsCard.custom.section")}</Typography.Text>
          {draftLinks.map((link) => (
            <div className="home-shortcuts-custom-row" key={link.id}>
              <Input
                className="home-shortcuts-custom-label"
                placeholder={t("shortcutsCard.custom.labelPlaceholder")}
                maxLength={20}
                value={link.label}
                status={draftIssues[link.id] === "label" ? "error" : ""}
                onChange={(event) => patchCustomLink(link.id, { label: event.target.value })}
              />
              <Input
                className="home-shortcuts-custom-url"
                placeholder={t("shortcutsCard.custom.urlPlaceholder")}
                value={link.url}
                status={draftIssues[link.id] ? "error" : ""}
                onChange={(event) => patchCustomLink(link.id, { url: event.target.value })}
              />
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label={t("shortcutsCard.custom.deleteAria")}
                onClick={() => removeCustomLink(link.id)}
              />
              {draftIssues[link.id] ? (
                <Typography.Text type="danger" className="home-shortcuts-custom-error">
                  {issueText(link.id)}
                </Typography.Text>
              ) : null}
            </div>
          ))}
          <Button
            type="text"
            size="small"
            icon={<PlusOutlined />}
            data-testid="shortcuts-add-link"
            disabled={draftLinks.length >= MAX_CUSTOM_SHORTCUTS}
            onClick={addCustomLink}
          >
            {t("shortcutsCard.custom.add")}
          </Button>
          {draftLinks.length >= MAX_CUSTOM_SHORTCUTS ? (
            <Typography.Text type="secondary" className="home-shortcuts-custom-limit">
              {t("shortcutsCard.custom.limit")}
            </Typography.Text>
          ) : null}
        </div>
      </Modal>
    </>
  );
}

export default ShortcutsCard;
