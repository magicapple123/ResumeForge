// SPDX-License-Identifier: Apache-2.0
/** Prominent browser-preview marker; optionally loads and shows the current browser build. */
import { Button, Tag } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserVersionInfo, VersionPort } from "../../platform/contracts";
import { useVersionInfo } from "./useVersionInfo";
import "./pwa.css";

export interface VersionBadgeProps {
  info?: BrowserVersionInfo | null;
  version?: VersionPort;
  onOpen?: () => void;
}

export function VersionBadge({ info, version, onOpen }: VersionBadgeProps) {
  const { t } = useI18n();
  const loaded = useVersionInfo(info === undefined ? (version ?? null) : null);
  const resolved = info ?? loaded.info;
  const buildLabel = resolved?.browserVersion?.trim() ?? "";
  const content = (
    <>
      <Tag color="blue" bordered={false} className="bp-pwa-preview-tag">
        {t("browserPwa.previewBadge")}
      </Tag>
      <span className="bp-pwa-badge-version">{buildLabel}</span>
    </>
  );
  if (!onOpen) {
    return (
      <span className="bp-pwa-badge" data-testid="version-badge">
        {content}
      </span>
    );
  }
  return (
    <Button
      type="text"
      size="small"
      className="bp-pwa-badge"
      data-testid="version-badge"
      onClick={onOpen}
      aria-label={t("browserPwa.badge.aria")}
    >
      {content}
    </Button>
  );
}
