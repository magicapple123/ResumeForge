// SPDX-License-Identifier: Apache-2.0
/** One built-in profile section: header, entries, add/save actions and failure recovery. */
import { Alert, Button, Tag } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { useI18n } from "../../../i18n/i18nContext";
import type { ProfileSectionContract } from "../../core/contract";
import { errorText } from "../../ui/errorText";
import ProfileEntryCard from "./ProfileEntryCard";
import {
  countFilledFields,
  formatLocalTimestamp,
  isDraftDirty,
  latestUpdatedAt,
  parseDesktopUtcTimestamp,
  type EntryDraft,
  type SectionFailure,
} from "./profileModel";

interface Props {
  section: ProfileSectionContract;
  drafts: EntryDraft[];
  /** Any section operation is in flight; inputs and buttons are frozen to avoid racing saves. */
  busy: boolean;
  saving: boolean;
  deletingEntryId: string | null;
  failure: SectionFailure | null;
  onUpdateField: (sectionKey: string, draftKey: string, fieldId: string, value: string) => void;
  onAdd: (sectionKey: string) => void;
  onRemoveDraft: (sectionKey: string, draftKey: string) => void;
  onDeleteEntry: (sectionKey: string, entryId: string) => void;
  onSave: (sectionKey: string) => void;
  onRetry: (sectionKey: string) => void;
}

export default function ProfileSectionCard({
  section,
  drafts,
  busy,
  saving,
  deletingEntryId,
  failure,
  onUpdateField,
  onAdd,
  onRemoveDraft,
  onDeleteEntry,
  onSave,
  onRetry,
}: Props) {
  const { t } = useI18n();
  const isMulti = section.form !== "singleton";
  const dirtyCount = drafts.filter(isDraftDirty).length;
  const filled = countFilledFields(section, drafts);
  const lastSavedDate = parseDesktopUtcTimestamp(latestUpdatedAt(drafts));
  const canSave = dirtyCount > 0;
  const addButtonProps = {
    className: "bp-touch-target profile-action-btn",
    onClick: () => onAdd(section.key),
    disabled: busy || undefined,
    "data-testid": `profile-add-${section.key}`,
    "data-section": section.key,
  };

  return (
    <section
      id={`profile-section-${section.key}`}
      className="bp-card profile-section"
      data-testid={`profile-section-${section.key}`}
      aria-labelledby={`profile-section-title-${section.key}`}
    >
      <header className="profile-section-head">
        <div className="profile-section-heading">
          <h2
            id={`profile-section-title-${section.key}`}
            tabIndex={-1}
            className="profile-section-title"
          >
            {section.name}
          </h2>
          <div className="profile-section-meta">
            <span data-testid={`profile-filled-${section.key}`}>
              {t("browserProfile.section.filledCount", { count: filled })}
            </span>
            {dirtyCount > 0 ? (
              <Tag color="gold" data-testid={`profile-dirty-${section.key}`}>
                {t("browserProfile.section.dirty")}
              </Tag>
            ) : null}
            {lastSavedDate ? (
              <span data-testid={`profile-last-saved-${section.key}`}>
                {t("browserProfile.section.lastSaved", {
                  time: formatLocalTimestamp(lastSavedDate),
                })}
              </span>
            ) : null}
          </div>
        </div>
        {isMulti && drafts.length > 0 ? (
          <div className="profile-section-actions">
            <Button {...addButtonProps}>{t("browserProfile.section.add")}</Button>
          </div>
        ) : null}
      </header>

      {failure ? (
        <Alert
          type="error"
          showIcon
          title={
            failure.kind === "save"
              ? t("browserProfile.error.saveTitle", { section: section.name })
              : t("browserProfile.error.deleteTitle", { section: section.name })
          }
          description={errorText(t, failure.error)}
          action={
            <Button
              className="bp-touch-target"
              onClick={() => onRetry(section.key)}
              disabled={busy || undefined}
              data-testid={`profile-retry-${failure.kind}-${section.key}`}
            >
              {failure.kind === "save"
                ? t("browserProfile.error.retrySave")
                : t("browserProfile.error.retryDelete")}
            </Button>
          }
          data-testid={`profile-${failure.kind}-error-${section.key}`}
        />
      ) : null}

      <div className="profile-entries" data-testid={`profile-entry-${section.key}`}>
        {drafts.length === 0 ? (
          <EmptyState description={t("browserProfile.empty.section")}>
            <Button {...addButtonProps} type="primary">
              {t("browserProfile.section.add")}
            </Button>
          </EmptyState>
        ) : (
          drafts.map((draft, index) => (
            <ProfileEntryCard
              key={draft.key}
              section={section}
              draft={draft}
              index={index + 1}
              disabled={busy}
              deleting={deletingEntryId !== null && deletingEntryId === draft.entryId}
              onChange={(fieldId, value) => onUpdateField(section.key, draft.key, fieldId, value)}
              onRemoveDraft={() => onRemoveDraft(section.key, draft.key)}
              onDelete={() => {
                if (draft.entryId) onDeleteEntry(section.key, draft.entryId);
              }}
            />
          ))
        )}
      </div>

      <footer className="profile-section-foot">
        {dirtyCount > 0 ? (
          <span className="profile-section-foot-status">{t("browserProfile.section.dirty")}</span>
        ) : null}
        <Button
          type="primary"
          className="bp-touch-target profile-action-btn"
          onClick={() => onSave(section.key)}
          loading={saving || undefined}
          disabled={busy || !canSave || undefined}
          data-testid={`profile-save-${section.key}`}
          data-section={section.key}
          aria-label={t("browserProfile.section.saveAria", { section: section.name })}
        >
          {t("browserProfile.section.save")}
        </Button>
      </footer>
    </section>
  );
}
