// SPDX-License-Identifier: Apache-2.0
/** Inline operation error with localized copy and an explicit retry action. */
import { Alert, Button } from "antd";
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { errorText } from "../../ui/errorText";

interface Props {
  error: unknown;
  onRetry: () => void;
  description?: string;
  style?: CSSProperties;
}

export default function ErrorAlert({ error, onRetry, description, style }: Props) {
  const { t } = useI18n();
  return (
    <div data-testid="interview-error" style={style}>
      <Alert
        type="error"
        showIcon
        title={errorText(t, error)}
        description={description}
        action={
          <Button size="small" className="bp-touch-target" onClick={onRetry}>
            {t("browserCommon.common.retry")}
          </Button>
        }
      />
    </div>
  );
}
