// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Mobile read-only overview for one profile section (compact key/value rows). */
import type { ProfileSectionContract } from "../../../core/contract";
import { isHiddenProfileField } from "../../../domain/profileEntries";
import type { ProfileDraft } from "./profileDrafts";

const NO_HIDDEN_FIELDS: ReadonlySet<string> = new Set();

export default function ProfileOverview({
  section,
  drafts,
  hiddenFieldIds = NO_HIDDEN_FIELDS,
}: {
  section: ProfileSectionContract;
  drafts: ProfileDraft[];
  hiddenFieldIds?: ReadonlySet<string>;
}) {
  const known = new Set(section.fields.map((field) => field.fieldId));
  const shown = section.fields.filter(
    (field) =>
      field.fieldType !== "photo" &&
      !isHiddenProfileField(hiddenFieldIds, section.key, field.fieldId),
  );
  if (!drafts.length) {
    return (
      <div className="profileRead">
        <div className="fieldrow">
          <span>{V3.s_d9809ad9}</span>
          <div>{V3.s_9c007b3a}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="profileRead">
      {drafts.map((draft, index) => {
        const extras = Object.keys(draft.values).filter(
          (key) =>
            !known.has(key) &&
            (draft.values[key] ?? "").trim() &&
            !isHiddenProfileField(hiddenFieldIds, section.key, key),
        );
        return (
          <div key={draft.key} className={index > 0 ? "entrySep" : undefined}>
            {drafts.length > 1 ? (
              <div className="fieldrow">
                <span>
                  {V3.s_f495347d}
                  {index + 1} {V3.s_bce2ef61}
                </span>
                <div>
                  <b>{section.name}</b>
                </div>
              </div>
            ) : null}
            {shown.map((field) => (
              <div className="fieldrow" key={field.fieldId}>
                <span>{field.label}</span>
                <div>{(draft.values[field.fieldId] ?? "").trim() || V3.s_9c007b3a}</div>
              </div>
            ))}
            {extras.map((key) => (
              <div className="fieldrow" key={key}>
                <span>{key}</span>
                <div>{draft.values[key]}</div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
