// SPDX-License-Identifier: Apache-2.0
/** Non-blocking prompt shown while a new service worker waits; never forces a reload over dirty edits. */
import { Alert, Button, Space } from "antd";
import { useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import type { PwaPort } from "../../platform/contracts";
import { usePwaUi } from "./usePwaUi";
import { useUpdateActions } from "./useUpdateActions";
import { isWarningNotice } from "./updateStatus";
import type { UnsavedChangesInput } from "./updateGuard";
import "./pwa.css";

export interface UpdatePromptProps {
  pwa: PwaPort;
  hasUnsavedChanges?: UnsavedChangesInput;
  onSaveBeforeUpdate?: () => boolean | Promise<boolean>;
  otherTabUnsafe?: () => boolean | Promise<boolean>;
  onOpenVersion?: () => void;
}

export function UpdatePrompt({
  pwa,
  hasUnsavedChanges,
  onSaveBeforeUpdate,
  otherTabUnsafe,
  onOpenVersion,
}: UpdatePromptProps) {
  const { t } = useI18n();
  const { update } = usePwaUi(pwa);
  const actions = useUpdateActions({
    pwa,
    hasUnsavedChanges,
    saveBeforeUpdate: onSaveBeforeUpdate,
    otherTabUnsafe,
  });
  const [dismissed, setDismissed] = useState(false);
  if (!update.updateAvailable || dismissed) return null;

  const activating = Boolean(update.activating);
  const noticeType = isWarningNotice(actions.noticeKey) ? "warning" : "error";
  return (
    <div
      className="bp-pwa-update"
      role="region"
      aria-label={t("browserPwa.update.prompt.title")}
      data-testid="update-banner"
    >
      <Alert
        type="info"
        showIcon
        title={t(
          activating ? "browserPwa.update.status.activating" : "browserPwa.update.prompt.title",
        )}
        description={t(
          activating ? "browserPwa.update.activatingHint" : "browserPwa.update.prompt.body",
        )}
        action={
          <Space size={8} wrap>
            <Button
              type="primary"
              size="small"
              data-testid="update-banner-now"
              loading={actions.applying || activating}
              onClick={() => void actions.apply()}
            >
              {t("browserPwa.update.apply")}
            </Button>
            {activating ? null : (
              <Button
                size="small"
                autoInsertSpace={false}
                data-testid="update-banner-later"
                onClick={() => setDismissed(true)}
              >
                {t("browserPwa.update.later")}
              </Button>
            )}
            {onOpenVersion ? (
              <Button
                size="small"
                type="link"
                data-testid="update-banner-details"
                onClick={onOpenVersion}
              >
                {t("browserPwa.update.details")}
              </Button>
            ) : null}
          </Space>
        }
      />
      {actions.noticeKey ? (
        <Alert
          className="bp-pwa-update-notice"
          type={noticeType}
          showIcon
          title={t(actions.noticeKey)}
        />
      ) : null}
    </div>
  );
}
