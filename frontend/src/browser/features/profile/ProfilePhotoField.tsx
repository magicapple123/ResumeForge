// SPDX-License-Identifier: Apache-2.0
/** Photo upload + local preview for the built-in photo field; the data URL never enters a text input. */
import { Alert, Button } from "antd";
import { useRef, useState, type ChangeEvent } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import {
  isPreviewablePhoto,
  MAX_PROFILE_PHOTO_BYTES,
  PROFILE_PHOTO_ACCEPT,
  readFileAsDataUrl,
  validatePhotoFile,
} from "./photo";

const PHOTO_ERROR_KEYS: Record<"type" | "size" | "empty", MessageKey> = {
  type: "browserProfile.photo.errorType",
  size: "browserProfile.photo.errorSize",
  empty: "browserProfile.photo.errorEmpty",
};

interface Props {
  inputId: string;
  fieldLabel: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export default function ProfilePhotoField({
  inputId,
  fieldLabel,
  value,
  disabled = false,
  onChange,
}: Props) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [reading, setReading] = useState(false);
  const previewable = isPreviewablePhoto(value);
  const hasValue = value.trim().length > 0;
  const sizeLabel = `${MAX_PROFILE_PHOTO_BYTES / (1024 * 1024)}MB`;
  const busy = disabled || reading;

  const openPicker = () => {
    if (!busy) inputRef.current?.click();
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Reset so choosing the same file again after removing it still fires change.
    event.currentTarget.value = "";
    if (!file) return;
    setErrorKey(null);
    const problem = validatePhotoFile(file);
    if (problem) {
      setErrorKey(PHOTO_ERROR_KEYS[problem]);
      return;
    }
    setReading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (!isPreviewablePhoto(dataUrl)) {
        setErrorKey("browserProfile.photo.errorType");
        return;
      }
      onChange(dataUrl);
    } catch {
      setErrorKey("browserProfile.photo.errorRead");
    } finally {
      setReading(false);
    }
  };

  const remove = () => {
    setErrorKey(null);
    onChange("");
  };

  return (
    <div className="profile-photo-field">
      {previewable ? (
        <img
          className="profile-photo-preview"
          src={value}
          alt={t("browserProfile.photo.previewAlt", { name: fieldLabel })}
          data-testid="profile-photo-preview"
        />
      ) : null}
      <div className="profile-photo-main">
        <div className="profile-photo-actions">
          <Button
            className="bp-touch-target"
            onClick={openPicker}
            loading={reading || undefined}
            disabled={busy || undefined}
            data-testid="profile-photo-choose"
          >
            {reading
              ? t("browserProfile.photo.processing")
              : hasValue
                ? t("browserProfile.photo.replace")
                : t("browserProfile.photo.choose")}
          </Button>
          {hasValue ? (
            <Button
              className="bp-touch-target"
              danger
              onClick={remove}
              disabled={busy || undefined}
              data-testid="profile-photo-remove"
            >
              {t("browserProfile.photo.remove")}
            </Button>
          ) : null}
        </div>
        <p className="profile-field-hint">{t("browserProfile.photo.hint", { size: sizeLabel })}</p>
        {hasValue && !previewable ? (
          <Alert
            type="info"
            showIcon
            title={t("browserProfile.photo.referenceOnly")}
            data-testid="profile-photo-reference"
          />
        ) : null}
        {errorKey ? (
          <Alert
            type="error"
            showIcon
            title={t(errorKey, { size: sizeLabel })}
            data-testid="profile-photo-error"
          />
        ) : null}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={PROFILE_PHOTO_ACCEPT}
        className="profile-file-input"
        data-testid="profile-photo-input"
        aria-label={t("browserProfile.photo.inputLabel", { name: fieldLabel })}
        tabIndex={-1}
        disabled={busy || undefined}
        onChange={(event) => void handleFile(event)}
      />
    </div>
  );
}
