// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Profile photo field: PNG/JPEG/WebP ≤ 2 MB stored as a data URL in basic_info.photo. */
import { UserOutlined } from "@ant-design/icons";
import { Alert, Button } from "antd";
import { useRef, useState, type ChangeEvent } from "react";
import {
  isPreviewablePhoto,
  readFileAsDataUrl,
  validatePhotoFile,
} from "../../../features/profile/photo";
import { LinkBtn } from "../../ui/primitives";

interface Props {
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export default function ProfilePhoto({ value, disabled = false, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const previewable = isPreviewablePhoto(value);
  const hasValue = value.trim().length > 0;
  const busy = disabled || reading;

  const pick = () => {
    if (!busy) inputRef.current?.click();
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    const problem = validatePhotoFile(file);
    if (problem) {
      setError(
        problem === "type" ? V3.s_c48cd894 : problem === "size" ? V3.s_34c3c33e : V3.s_ea58a88d,
      );
      return;
    }
    setReading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (!isPreviewablePhoto(dataUrl)) {
        setError(V3.s_c48cd894);
        return;
      }
      onChange(dataUrl);
    } catch {
      setError(V3.s_1e7ee52e);
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="photo">
      {previewable ? (
        <img className="portrait" src={value} alt={V3.s_cc5f32ac} />
      ) : (
        <div className="portrait">
          <UserOutlined />
        </div>
      )}
      <LinkBtn onClick={() => setOpen((prev) => !prev)}>
        {open ? V3.s_ac2f0b5e : V3.s_cc5f32ac}
      </LinkBtn>
      {open ? (
        <div className="photoBox">
          <div className="row wrap">
            <Button onClick={pick} loading={reading || undefined} disabled={disabled}>
              {V3.s_a56aa5d9}
            </Button>
            {hasValue ? (
              <Button
                danger
                disabled={busy}
                onClick={() => {
                  setError("");
                  onChange("");
                }}
              >
                {V3.s_a2f5b42a}
              </Button>
            ) : null}
          </div>
          <p className="muted">{V3.s_7cabad64}</p>
          {hasValue && !previewable ? <Alert type="info" showIcon title={V3.s_aac834a8} /> : null}
          {error ? <Alert type="warning" showIcon title={error} /> : null}
        </div>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label={V3.s_6272cb07}
        className="profilePhotoInput"
        hidden
        disabled={busy}
        onChange={(event) => void handleFile(event)}
      />
    </div>
  );
}
