// SPDX-License-Identifier: Apache-2.0
/** Mail list: three states, folder-specific empty copy, sort dropdown and local drafts. */
import { DeleteOutlined, DownOutlined } from "@ant-design/icons";
import { Button, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { useState } from "react";
import type { ReactNode } from "react";
import ErrorState from "../../components/common/ErrorState";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import MailListItem from "./MailListItem";
import type { MailRowMenuAction } from "./MailListItem";
import { MAIL_VIEW_KEYS, formatMailDateTime } from "./mailLabels";
import type {
  MailDraft,
  MailMessageDetail,
  MailMessageListItem,
  MailSort,
  MailView,
} from "./types";

const EMPTY_BY_VIEW: Record<MailView, MessageKey> = {
  all: "mail.empty.messages.all",
  job: "mail.empty.messages.job",
  starred: "mail.empty.messages.starred",
  unread: "mail.empty.messages.unread",
  sent: "mail.empty.messages.sent",
  drafts: "mail.empty.messages.drafts",
};

const SORT_KEYS: Record<MailSort, MessageKey> = {
  newest: "mail.list.sort.newest",
  oldest: "mail.list.sort.oldest",
  unread: "mail.list.sort.unread",
  sender: "mail.list.sort.sender",
  category_priority: "mail.list.sort.category",
};

const SORT_ORDER: MailSort[] = ["newest", "oldest", "unread", "sender", "category_priority"];

function LocalDraftRow({
  draft,
  onOpen,
  onDelete,
}: {
  draft: MailDraft;
  onOpen: (draft: MailDraft) => void;
  onDelete: (draft: MailDraft) => void;
}) {
  useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const name = String(draft.payload.subject ?? "") || t("mail.drafts.local");
  const items: MenuProps["items"] = [
    { key: "delete", label: t("mail.rowMenu.deleteDraft"), danger: true },
  ];
  return (
    <div className="rf-mail-local-draft">
      <Dropdown
        menu={{ items, onClick: () => onDelete(draft) }}
        trigger={["contextMenu"]}
        open={menuOpen}
        onOpenChange={setMenuOpen}
      >
        <div
          className="rf-mail-local-draft-content"
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              event.preventDefault();
              setMenuOpen(true);
            }
          }}
        >
          <Button
            type="text"
            className="rf-mail-local-draft-open"
            onClick={() => onOpen(draft)}
            aria-label={t("mail.drafts.open")}
          >
            <span className="rf-mail-local-draft-title">
              {t("mail.drafts.local")}
              {String(draft.payload.subject ?? "") ? ` · ${String(draft.payload.subject)}` : ""}
            </span>
            <span className="rf-mail-local-draft-meta">
              {t("mail.drafts.updatedAt", { time: formatMailDateTime(draft.updated_at) })}
            </span>
          </Button>
          <Button
            type="text"
            className="rf-mail-local-draft-delete"
            icon={<DeleteOutlined />}
            aria-label={t("mail.drafts.deleteAria", { name })}
            onClick={() => onDelete(draft)}
          />
        </div>
      </Dropdown>
    </div>
  );
}

interface Props {
  view: MailView;
  items: MailMessageListItem[];
  total: number;
  loading: boolean;
  error: string;
  sort: MailSort;
  selectedId: number | null;
  starPendingId: number | null;
  rowDetails: Record<number, MailMessageDetail>;
  localDrafts: MailDraft[];
  localDraftsError: string;
  /** Only mail from the other side is shown ("Hide sent" toggle is on). */
  excludeSent: boolean;
  searchActive: boolean;
  onReload: () => void;
  onResetFilters: () => void;
  onToggleExcludeSent: (next: boolean) => void;
  onSortChange: (sort: MailSort) => void;
  onOpen: (id: number) => void;
  onToggleStar: (item: MailMessageListItem) => void;
  onMenuOpen: (id: number) => void;
  onMenuAction: (item: MailMessageListItem, action: MailRowMenuAction) => void;
  onOpenLocalDraft: (draft: MailDraft) => void;
  onDeleteLocalDraft: (draft: MailDraft) => void;
}

export default function MailList({
  view,
  items,
  total,
  loading,
  error,
  sort,
  selectedId,
  starPendingId,
  rowDetails,
  localDrafts,
  localDraftsError,
  excludeSent,
  searchActive,
  onReload,
  onResetFilters,
  onToggleExcludeSent,
  onSortChange,
  onOpen,
  onToggleStar,
  onMenuOpen,
  onMenuAction,
  onOpenLocalDraft,
  onDeleteLocalDraft,
}: Props) {
  useLocale();
  const showDrafts = view === "drafts" && localDrafts.length > 0;
  const hasItems = items.length > 0 || showDrafts;
  // sent: the toggle would empty the view (backend ignores it there anyway);
  // drafts: the view has no sent rows at all, so the control would be noise.
  const showHideSent = view !== "sent" && view !== "drafts";
  const sortItems: MenuProps["items"] = SORT_ORDER.map((key) => ({
    key,
    label: t(SORT_KEYS[key]),
  }));

  let body: ReactNode;
  if (error) {
    body = (
      <ErrorState
        description={t("mail.common.reasonLine", { message: t("mail.error.list"), reason: error })}
        onRetry={onReload}
      />
    );
  } else if (loading && !hasItems) {
    body = <LoadingBlock tip={t("mail.loading.mail")} />;
  } else if (!hasItems) {
    body = (
      <EmptyState
        inline
        description={t(EMPTY_BY_VIEW[view])}
        actionLabel={searchActive ? t("mail.empty.messages.reset") : undefined}
        onAction={searchActive ? onResetFilters : undefined}
      />
    );
  } else {
    body = (
      <>
        {showDrafts ? (
          <div className="rf-mail-local-drafts">
            {localDrafts.map((draft) => (
              <LocalDraftRow
                key={draft.id}
                draft={draft}
                onOpen={onOpenLocalDraft}
                onDelete={onDeleteLocalDraft}
              />
            ))}
          </div>
        ) : null}
        {localDraftsError ? <div className="rf-mail-list-note">{localDraftsError}</div> : null}
        <ul className="rf-mail-list" aria-label={t("mail.a11y.list")}>
          {items.map((item) => (
            <MailListItem
              key={item.id}
              item={item}
              active={item.id === selectedId}
              starPending={starPendingId === item.id}
              rowDetail={rowDetails[item.id]}
              onOpen={onOpen}
              onToggleStar={onToggleStar}
              onMenuOpen={onMenuOpen}
              onMenuAction={onMenuAction}
            />
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="rf-mail-list-pane">
      <div className="rf-mail-list-caption">
        <strong>{t(MAIL_VIEW_KEYS[view])}</strong>
        <span>{t("mail.folder.count", { count: total })}</span>
        <Dropdown
          menu={{
            items: sortItems,
            selectable: true,
            selectedKeys: [sort],
            onClick: ({ key }) => onSortChange(key as MailSort),
          }}
          trigger={["click"]}
        >
          <Button
            type="text"
            size="small"
            className="rf-mail-sort-button"
            aria-label={t("mail.list.sortAria")}
          >
            {t(SORT_KEYS[sort])}
            <DownOutlined />
          </Button>
        </Dropdown>
        {showHideSent ? (
          <Button
            type="text"
            size="small"
            className={
              excludeSent ? "rf-mail-hide-sent is-active" : "rf-mail-hide-sent"
            }
            aria-pressed={excludeSent}
            onClick={() => onToggleExcludeSent(!excludeSent)}
          >
            {t("mail.list.hideSent")}
          </Button>
        ) : null}
      </div>
      <div className="rf-mail-list-scroll">{body}</div>
    </div>
  );
}
