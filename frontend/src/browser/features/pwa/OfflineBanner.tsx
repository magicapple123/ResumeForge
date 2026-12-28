// SPDX-License-Identifier: Apache-2.0
/** Offline state banner driven by PwaPort. Renders nothing while online. */
import { Alert } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { PwaPort } from "../../platform/contracts";
import { usePwaUi } from "./usePwaUi";
import "./pwa.css";

export interface OfflineBannerProps {
  pwa: PwaPort;
}

export function OfflineBanner({ pwa }: OfflineBannerProps) {
  const { t } = useI18n();
  const { offline: isOffline } = usePwaUi(pwa);
  if (!isOffline) return null;
  return (
    <div className="bp-pwa-offline" data-testid="offline-banner">
      <Alert type="warning" showIcon banner title={t("browserPwa.offline.banner")} />
    </div>
  );
}
