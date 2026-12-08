// SPDX-License-Identifier: Apache-2.0
/** 侧栏顶部：新对话 + 放大镜 / 整行搜索（L-11）+ 收起（Q17，仅宽档内联侧栏传入；#31 用面板图标）。 */
import { CloseOutlined, DownOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Dropdown, Input, Space, Tooltip } from "antd";
import { useRef, useState } from "react";
import SidebarPanelIcon from "../../../components/common/icons/SidebarPanelIcon";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  search: string;
  onSearchChange: (value: string) => void;
  onCreate: (opts?: { memoryOff?: boolean }) => void;
  /** 收起会话栏；平板 Drawer 与浮窗不传，因而不渲染这颗按钮。 */
  onCollapse?: () => void;
}

export default function ConversationSidebarTop({
  search,
  onSearchChange,
  onCreate,
  onCollapse,
}: Props) {
  useLocale();
  const [searchOpen, setSearchOpen] = useState(() => Boolean(search.trim()));
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // 外部（URL）带入搜索词时直接展开成输入态；派生而不是 effect 里 setState。
  const openSearch = searchOpen || Boolean(search.trim());

  const closeSearch = () => {
    onSearchChange("");
    setSearchOpen(false);
    // 收起后把焦点还给放大镜，键盘用户不用重新找入口。
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };

  return (
    <>
      {openSearch ? (
        <div className="assistant-conversation-search-line">
          <Input
            id="assistant-conversation-search-input"
            autoFocus
            allowClear={false}
            prefix={<SearchOutlined />}
            placeholder={t("assistantUi.sidebar.searchPlaceholder")}
            value={search}
            aria-label={t("assistantUi.sidebar.searchAria")}
            suffix={
              <Button
                type="text"
                size="small"
                icon={<CloseOutlined />}
                aria-label={t("assistantUi.sidebar.searchCloseAria")}
                onClick={closeSearch}
              />
            }
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              closeSearch();
            }}
          />
        </div>
      ) : (
        <div className="assistant-new-conversation-bar">
          {/* 分体按钮：主按钮 + 箭头块贴合成一个控件。Space.Compact 只包这两段，
              以前把搜索按钮也塞进去，三段被 compact 的 gap 拆开、箭头块还被
              icon-only 规则顶成 40×40，看起来是三颗独立按钮。 */}
          <Space.Compact className="assistant-new-conversation-split">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => onCreate()}>
              {t("assistantUi.sidebar.newConversation")}
            </Button>
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              menu={{
                items: [
                  {
                    key: "temporary",
                    label: (
                      <div className="assistant-new-temporary">
                        <div>{t("assistantUi.memory.newTemporary")}</div>
                        <div className="assistant-new-temporary-hint">
                          {t("assistantUi.memory.newTemporaryHint")}
                        </div>
                      </div>
                    ),
                  },
                ],
                onClick: ({ key }) => {
                  if (key === "temporary") onCreate({ memoryOff: true });
                },
              }}
            >
              <Button
                type="primary"
                className="assistant-new-conversation-caret"
                icon={<DownOutlined />}
                aria-label={t("assistantUi.memory.newTemporary")}
                aria-haspopup="menu"
              />
            </Dropdown>
          </Space.Compact>
          <Tooltip title={t("assistantUi.sidebar.searchOpenAria")}>
            <Button
              ref={triggerRef}
              className="assistant-sidebar-search-button"
              icon={<SearchOutlined />}
              aria-label={t("assistantUi.sidebar.searchOpenAria")}
              aria-expanded={false}
              aria-controls="assistant-conversation-search-input"
              onClick={() => setSearchOpen(true)}
            />
          </Tooltip>
          {onCollapse && (
            // 图标两态同形（#31）：状态只由 tooltip / aria-label 表达，这两样不能省。
            <Tooltip title={t("assistantUi.sidebar.collapseAria")}>
              <Button
                className="assistant-sidebar-collapse-button"
                icon={<SidebarPanelIcon size={18} />}
                aria-label={t("assistantUi.sidebar.collapseAria")}
                aria-expanded
                onClick={onCollapse}
              />
            </Tooltip>
          )}
        </div>
      )}
    </>
  );
}
