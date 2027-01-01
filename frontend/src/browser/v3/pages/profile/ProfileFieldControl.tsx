// SPDX-License-Identifier: Apache-2.0
/** One editable profile field: label, optional hide action and the text input/textarea. */
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { Input } from "antd";
import type { ProfileFieldContract } from "../../../core/contract";
import { LinkBtn } from "../../ui/primitives";
import { isWideField } from "./profileDrafts";

interface Props {
  field: ProfileFieldContract;
  value: string;
  editing: boolean;
  nameError?: boolean;
  onChange: (value: string) => void;
  onHide?: (() => void) | null;
}

export default function ProfileFieldControl({
  field,
  value,
  editing,
  nameError = false,
  onChange,
  onHide,
}: Props) {
  const isName = field.fieldId === "basic_info.name";
  return (
    <label className={`v3-field${isWideField(field) ? " whole" : ""}`}>
      <span>
        {field.label}
        {isName ? " *" : ""}
        {editing && onHide ? (
          <LinkBtn className="self" aria-label={`${V3.lite_hide} ${field.label}`} onClick={onHide}>
            {V3.lite_hide}
          </LinkBtn>
        ) : null}
      </span>
      {field.fieldType === "multi_line" ? (
        <Input.TextArea
          autoSize={{ minRows: 3, maxRows: 10 }}
          readOnly={!editing}
          aria-label={field.label}
          placeholder={V3.s_9c007b3a}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          id={isName ? "profile-name-input" : undefined}
          readOnly={!editing}
          aria-label={field.label}
          placeholder={V3.s_9c007b3a}
          status={isName && nameError ? "error" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </label>
  );
}
