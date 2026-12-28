// SPDX-License-Identifier: Apache-2.0
/** Install button; visible only while the browser has a deferred beforeinstallprompt event. */
import { DownloadOutlined } from "@ant-design/icons";
import { Button } from "antd";
import type { ButtonProps } from "antd";
import { useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import type { PwaPort } from "../../platform/contracts";
import { usePwaUi } from "./usePwaUi";
import "./pwa.css";

export interface InstallButtonProps {
  pwa: PwaPort;
  type?: ButtonProps["type"];
  size?: ButtonProps["size"];
  block?: boolean;
  testId?: string;
}

export function InstallButton({
  pwa,
  type = "default",
  size,
  block,
  testId = "install-button",
}: InstallButtonProps) {
  const { t } = useI18n();
  const { canInstall } = usePwaUi(pwa);
  const [installing, setInstalling] = useState(false);
  if (!canInstall) return null;

  const handleInstall = async () => {
    setInstalling(true);
    try {
      await pwa.promptInstall();
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Button
      className="bp-pwa-install"
      type={type}
      size={size}
      block={block}
      data-testid={testId}
      icon={<DownloadOutlined aria-hidden="true" />}
      loading={installing}
      onClick={() => void handleInstall()}
    >
      {t("browserPwa.install.button")}
    </Button>
  );
}
