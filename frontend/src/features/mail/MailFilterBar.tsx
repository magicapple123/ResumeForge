// SPDX-License-Identifier: Apache-2.0
/** Panel sub-toolbar (prototype `.mail-subtoolbar`): folder pills, search, filters. */
import {
  FilterOutlined,
  LinkOutlined,
  MailOutlined,
  SearchOutlined,
  StarOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Button, Input } from "antd";
import type { ReactNode } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_VIEW_KEYS, MAIL_VIEW_ORDER } from "./mailLabels";
import type { MailView } from "./types";

const VIEW_ICONS: Partial<Record<MailView, ReactNode>> = {
  all: <MailOutlined />,
  job: <ThunderboltOutlined />,
  starred: <StarOutlined />,
};

interface Props {
  view: MailView;
  counts: Record<string, number>;
  searchValue: string;
  onlyAttachment: boolean;
  needsReplyOnly: boolean;
  showContextToggle: boolean;
  onViewChange: (view: MailView) => void;
  onSearchChange: (value: string) => void;
  onAttachmentOnlyChange: (value: boolean) => void;
  onNeedsReplyChange: (value: boolean) => void;
  onOpenContext: () => void;
}

export default function MailFilterBar({
  view,
  counts,
  searchValue,
  onlyAttachment,
  needsReplyOnly,
  showContextToggle,
  onViewChange,
  onSearchChange,
  onAttachmentOnlyChange,
  onNeedsReplyChange,
  onOpenContext,
}: Props) {
  useLocale();
  return (
    <div className="rf-mail-subtoolbar">
      <div className="rf-mail-folder-tabs" role="tablist" aria-label={t("mail.folder.aria")}>
        {MAIL_VIEW_ORDER.map((item) => {
          const count = counts[item];
          const active = item === view;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? "rf-mail-folder-tab is-active" : "rf-mail-folder-tab"}
              onClick={() => onViewChange(item)}
            >
              {VIEW_ICONS[item] ? (
                <span className="rf-mail-folder-icon" aria-hidden="true">
                  {VIEW_ICONS[item]}
                </span>
              ) : null}
              <span>{t(MAIL_VIEW_KEYS[item])}</span>
              {typeof count === "number" ? (
                <span className="rf-mail-tab-count">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="rf-mail-search-box">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          value={searchValue}
          placeholder={t("mail.toolbar.searchPlaceholder")}
          aria-label={t("mail.toolbar.searchAria")}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>
      <Button
        className={needsReplyOnly ? "rf-mail-filter-button is-active" : "rf-mail-filter-button"}
        icon={<MailOutlined />}
        aria-label={t("mail.toolbar.needsReply")}
        aria-pressed={needsReplyOnly}
        onClick={() => onNeedsReplyChange(!needsReplyOnly)}
      >
        {t("mail.toolbar.needsReply")}
      </Button>
      <Button
        className={onlyAttachment ? "rf-mail-filter-button is-active" : "rf-mail-filter-button"}
        icon={<FilterOutlined />}
        aria-pressed={onlyAttachment}
        onClick={() => onAttachmentOnlyChange(!onlyAttachment)}
      >
        {t("mail.toolbar.attachmentOnly")}
      </Button>
      {showContextToggle ? (
        <Button
          className="rf-mail-context-toggle"
          icon={<LinkOutlined />}
          aria-label={t("mail.toolbar.context")}
          onClick={onOpenContext}
        />
      ) : null}
    </div>
  );
}
