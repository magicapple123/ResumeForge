// SPDX-License-Identifier: Apache-2.0
/** Structured section/entry/item editor for a v2 resume document. */
import { Button, Input, Tag, Typography } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import EmptyState from "../../../components/common/EmptyState";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserResumeDocument, BrowserResumeItem } from "../../domain/resumeDocument";
import { appendTextItem, removeTextItem, updateItemValue, updateSectionTitle } from "./resumeEdit";

interface ResumeBodyEditorProps {
  doc: BrowserResumeDocument;
  disabled?: boolean;
  onChange: (next: BrowserResumeDocument) => void;
}

interface ItemEditorProps {
  doc: BrowserResumeDocument;
  sectionIndex: number;
  entryIndex: number;
  itemIndex: number;
  item: BrowserResumeItem;
  textOrdinal: number;
  disabled?: boolean;
  onChange: (next: BrowserResumeDocument) => void;
}

function ResumeItemEditor({
  doc,
  sectionIndex,
  entryIndex,
  itemIndex,
  item,
  textOrdinal,
  disabled,
  onChange,
}: ItemEditorProps) {
  const { t } = useI18n();
  const inputId = `resume-item-${sectionIndex}-${entryIndex}-${itemIndex}`;
  const testId = `resume-item-${sectionIndex}-${entryIndex}-${itemIndex}`;
  const label =
    item.kind === "text"
      ? item.style === "bullet"
        ? t("browserResumes.editor.bulletLabel", { index: textOrdinal })
        : t("browserResumes.editor.paragraphLabel", { index: textOrdinal })
      : item.label || item.key;
  const handleChange = (value: string) =>
    onChange(updateItemValue(doc, sectionIndex, entryIndex, itemIndex, value));
  return (
    <div className="resume-editor-item">
      <div className="resume-editor-item-head">
        <label className="resume-editor-label" htmlFor={inputId}>
          {label}
        </label>
        {item.kind === "text" ? (
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            className="resume-icon-btn"
            aria-label={t("browserResumes.editor.removeText")}
            data-testid={`resume-remove-item-${sectionIndex}-${entryIndex}-${itemIndex}`}
            disabled={disabled || undefined}
            onClick={() => onChange(removeTextItem(doc, sectionIndex, entryIndex, itemIndex))}
          />
        ) : null}
      </div>
      {item.kind === "text" ? (
        <Input.TextArea
          id={inputId}
          size="large"
          data-testid={testId}
          autoSize={{ minRows: 2, maxRows: 6 }}
          value={item.text}
          disabled={disabled || undefined}
          onChange={(event) => handleChange(event.target.value)}
        />
      ) : item.kind === "field" ? (
        <Input
          id={inputId}
          size="large"
          data-testid={testId}
          value={item.value}
          disabled={disabled || undefined}
          onChange={(event) => handleChange(event.target.value)}
        />
      ) : (
        <Input.TextArea
          id={inputId}
          size="large"
          data-testid={testId}
          autoSize={{ minRows: 2, maxRows: 6 }}
          value={item.values.join("\n")}
          placeholder={t("browserResumes.editor.listHint")}
          disabled={disabled || undefined}
          onChange={(event) => handleChange(event.target.value)}
        />
      )}
    </div>
  );
}

export default function ResumeBodyEditor({ doc, disabled, onChange }: ResumeBodyEditorProps) {
  const { t } = useI18n();
  return (
    <div className="resume-body-editor" data-testid="resume-body-editor">
      {doc.sections.length === 0 ? (
        <EmptyState inline description={t("browserResumes.editor.noSections")} />
      ) : null}
      {doc.sections.map((section, sectionIndex) => (
        <fieldset className="resume-editor-section" key={`${section.key}-${sectionIndex}`}>
          <legend className="resume-editor-legend">
            {t("browserResumes.editor.sectionLegend", { index: sectionIndex + 1 })}
          </legend>
          <div className="resume-editor-item">
            <label className="resume-editor-label" htmlFor={`resume-section-title-${sectionIndex}`}>
              {t("browserResumes.editor.sectionTitleLabel", { index: sectionIndex + 1 })}
            </label>
            <Input
              size="large"
              id={`resume-section-title-${sectionIndex}`}
              data-testid={`resume-section-title-${sectionIndex}`}
              value={section.title}
              disabled={disabled || undefined}
              onChange={(event) =>
                onChange(updateSectionTitle(doc, sectionIndex, event.target.value))
              }
            />
          </div>
          {section.entries.length === 0 ? (
            <Typography.Text type="secondary">
              {t("browserResumes.editor.emptySection")}
            </Typography.Text>
          ) : null}
          {section.entries.map((entry, entryIndex) => (
            <div
              className="resume-editor-entry"
              key={`${entry.id}-${entryIndex}`}
              data-testid={`resume-entry-${sectionIndex}-${entryIndex}`}
            >
              <div className="resume-editor-entry-head">
                <span className="resume-editor-entry-title">
                  {t("browserResumes.editor.entryHeading", { index: entryIndex + 1 })}
                </span>
                {entry.hidden ? <Tag>{t("browserResumes.editor.entryHidden")}</Tag> : null}
              </div>
              {entry.items.length === 0 ? (
                <Typography.Text type="secondary">
                  {t("browserResumes.editor.emptyEntry")}
                </Typography.Text>
              ) : null}
              {entry.items.map((item, itemIndex) => {
                const textOrdinal = entry.items
                  .slice(0, itemIndex + 1)
                  .filter((candidate) => candidate.kind === "text").length;
                return (
                  <ResumeItemEditor
                    key={`${item.id}-${itemIndex}`}
                    doc={doc}
                    sectionIndex={sectionIndex}
                    entryIndex={entryIndex}
                    itemIndex={itemIndex}
                    item={item}
                    textOrdinal={textOrdinal}
                    disabled={disabled}
                    onChange={onChange}
                  />
                );
              })}
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                className="resume-touch"
                data-testid={`resume-add-bullet-${sectionIndex}-${entryIndex}`}
                aria-label={t("browserResumes.editor.addBulletAria", { entry: entryIndex + 1 })}
                disabled={disabled || undefined}
                onClick={() => onChange(appendTextItem(doc, sectionIndex, entryIndex))}
              >
                {t("browserResumes.editor.addBullet")}
              </Button>
            </div>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
