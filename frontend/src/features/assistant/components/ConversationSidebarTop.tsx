// SPDX-License-Identifier: Apache-2.0
/** 侧栏顶部：新对话 + 放大镜 / 整行搜索（L-11）。 */
import { CloseOutlined, DownOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Dropdown, Input, Space, Tooltip } from "antd";
import { useRef, useState } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  search: string;
  onSearchChange: (value: string) => void;
  onCreate: (opts?: { memoryOff?: boolean }) => void;
}

export default function ConversationSidebarTop({ search, onSearchChange, onCreate }: Props) {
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
        <Space.Compact block className="assistant-new-conversation-bar">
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
              className="assistant-new-conversation-caret"
              icon={<DownOutlined />}
              aria-label={t("assistantUi.memory.newTemporary")}
              aria-haspopup="menu"
            />
          </Dropdown>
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
        </Space.Compact>
      )}
    </>
  );
}
