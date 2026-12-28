// SPDX-License-Identifier: Apache-2.0
/** One editable profile entry: built-in fields, photo upload and delete/remove confirmation. */
import { AutoComplete, Button, Input, Popconfirm, Tag } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { ProfileSectionContract } from "../../core/contract";
import { fieldLabel } from "../../domain/profileEntries";
import type { EntryDraft } from "./profileModel";
import ProfilePhotoField from "./ProfilePhotoField";

// Mirrors desktop value_validation limits so browser edits stay readable by the desktop app.
const SINGLE_LINE_MAX_CHARS = 500;
const MULTI_LINE_MAX_CHARS = 20_000;

interface Props {
  section: ProfileSectionContract;
  draft: EntryDraft;
  index: number;
  disabled: boolean;
  deleting: boolean;
  onChange: (fieldId: string, value: string) => void;
  onRemoveDraft: () => void;
  onDelete: () => void;
}

function fieldDomId(draftKey: string, fieldId: string): string {
  return `${fieldId.replace(/[^a-zA-Z0-9_-]/g, "-")}-${draftKey}`;
}

export default function ProfileEntryCard({
  section,
  draft,
  index,
  disabled,
  deleting,
  onChange,
  onRemoveDraft,
  onDelete,
}: Props) {
  const { t } = useI18n();
  const isMulti = section.form !== "singleton";
  const fields = [...section.fields].sort((left, right) => left.order - right.order);

  return (
    <div
      className="profile-entry"
      data-testid={`profile-entry-item-${draft.entryId ?? draft.key}`}
      data-entry-id={draft.entryId ?? undefined}
      data-entry-key={draft.key}
      data-section={section.key}
      tabIndex={-1}
    >
      {isMulti ? (
        <div className="profile-entry-head">
          <div className="profile-entry-heading">
            <span className="profile-entry-title">
              {t("browserProfile.entry.title", { index })}
            </span>
            {draft.entryId === null ? (
              <Tag data-testid={`profile-draft-tag-${draft.key}`}>
                {t("browserProfile.status.newDraft")}
              </Tag>
            ) : null}
          </div>
          {draft.entryId ? (
            <Popconfirm
              title={t("browserProfile.delete.title")}
              description={t("browserProfile.delete.description")}
              okText={t("browserProfile.delete.confirm")}
              cancelText={t("browserCommon.common.cancel")}
              okButtonProps={{ danger: true, className: "bp-touch-target" }}
              cancelButtonProps={{ className: "bp-touch-target" }}
              onConfirm={onDelete}
              disabled={disabled || undefined}
            >
              <Button
                danger
                className="bp-touch-target"
                aria-label={t("browserProfile.entry.deleteAria", { section: section.name, index })}
                loading={deleting || undefined}
                disabled={disabled || undefined}
                data-testid={`profile-delete-${draft.entryId}`}
                data-section={section.key}
                data-entry-id={draft.entryId}
              >
                {t("browserProfile.delete.button")}
              </Button>
            </Popconfirm>
          ) : (
            <Popconfirm
              title={t("browserProfile.delete.draftTitle")}
              description={t("browserProfile.delete.draftDescription")}
              okText={t("browserProfile.delete.draftConfirm")}
              cancelText={t("browserCommon.common.cancel")}
              okButtonProps={{ danger: true, className: "bp-touch-target" }}
              cancelButtonProps={{ className: "bp-touch-target" }}
              onConfirm={onRemoveDraft}
              disabled={disabled || undefined}
            >
              <Button
                danger
                className="bp-touch-target"
                aria-label={t("browserProfile.entry.draftRemoveAria")}
                disabled={disabled || undefined}
                data-testid={`profile-remove-draft-${draft.key}`}
                data-section={section.key}
              >
                {t("browserProfile.delete.draftButton")}
              </Button>
            </Popconfirm>
          )}
        </div>
      ) : null}

      <div className="profile-fields">
        {fields.map((field) => {
          const label = fieldLabel(section.key, field.fieldId);
          const value = draft.values[field.fieldId] ?? "";
          const inputId = fieldDomId(draft.key, field.fieldId);
          const isPhoto = field.fieldType === "photo" || field.key === "photo";
          const isWide = isPhoto || field.fieldType === "multi_line";
          const fieldClass = `profile-field${isWide ? " profile-field-wide" : ""}`;
          if (isPhoto) {
            return (
              <div
                key={field.fieldId}
                className={fieldClass}
                data-testid={`profile-field-${field.fieldId}`}
              >
                <label className="profile-field-label" htmlFor={inputId}>
                  {label}
                </label>
                <ProfilePhotoField
                  inputId={inputId}
                  fieldLabel={label}
                  value={value}
                  disabled={disabled}
                  onChange={(next) => onChange(field.fieldId, next)}
                />
              </div>
            );
          }
          return (
            <div key={field.fieldId} className={fieldClass}>
              <label className="profile-field-label" htmlFor={inputId}>
                {label}
              </label>
              {field.fieldType === "multi_line" ? (
                <Input.TextArea
                  id={inputId}
                  data-testid={`profile-field-${field.fieldId}`}
                  value={value}
                  autoSize={{ minRows: 2, maxRows: 10 }}
                  maxLength={MULTI_LINE_MAX_CHARS}
                  disabled={disabled || undefined}
                  onChange={(event) => onChange(field.fieldId, event.target.value)}
                />
              ) : field.enumSuggestions.length > 0 ? (
                <AutoComplete
                  value={value}
                  options={field.enumSuggestions.map((suggestion) => ({ value: suggestion }))}
                  onChange={(next) => onChange(field.fieldId, String(next ?? ""))}
                  disabled={disabled || undefined}
                  style={{ width: "100%" }}
                >
                  <Input
                    id={inputId}
                    data-testid={`profile-field-${field.fieldId}`}
                    placeholder={t("browserProfile.field.enumPlaceholder")}
                    maxLength={SINGLE_LINE_MAX_CHARS}
                    autoComplete="off"
                    className="bp-touch-target"
                  />
                </AutoComplete>
              ) : (
                <Input
                  id={inputId}
                  data-testid={`profile-field-${field.fieldId}`}
                  value={value}
                  placeholder={
                    field.fieldType === "date_text"
                      ? t("browserProfile.field.datePlaceholder")
                      : undefined
                  }
                  maxLength={SINGLE_LINE_MAX_CHARS}
                  autoComplete="off"
                  disabled={disabled || undefined}
                  onChange={(event) => onChange(field.fieldId, event.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
