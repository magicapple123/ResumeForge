// SPDX-License-Identifier: Apache-2.0
/** Browser-preview header actions composed into the shared desktop actions row. */
import {
  ArrowUpOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  GithubOutlined,
} from "@ant-design/icons";
import { Button, Select, Tag, Tooltip } from "antd";
import { GITHUB_REPO } from "../../config";
import { useI18n } from "../../i18n/i18nContext";
import { LOCALE_ENDONYM } from "../../i18n/localeTypes";
import type { Locale } from "../../i18n/localeTypes";
import type { DatasetSummary, SaveStatus } from "../core/model";
import type { PwaPort, VersionPort } from "../platform/contracts";
import { InstallButton, VersionBadge } from "../features/pwa";
import { HeaderActionsView } from "../../features/shell/AppHeaderActions";
import ThemeSwitch from "../../features/theme/ThemeSwitch";

export interface BrowserHeaderActionsProps {
  datasets: DatasetSummary[];
  activeId: string;
  switching: boolean;
  onSwitchDataset: (id: string) => void;
  saveStatus: SaveStatus;
  version: VersionPort;
  locale: Locale;
  onToggleLocale: () => void;
  pwa: PwaPort;
  desktopReleasesUrl: string;
  showScrollTop: boolean;
  onScrollTop: () => void;
  onOpenVersion: () => void;
}

export default function BrowserHeaderActions({
  datasets,
  activeId,
  switching,
  onSwitchDataset,
  saveStatus,
  version,
  locale,
  onToggleLocale,
  pwa,
  desktopReleasesUrl,
  showScrollTop,
  onScrollTop,
  onOpenVersion,
}: BrowserHeaderActionsProps) {
  const { t } = useI18n();
  const saveColor =
    saveStatus.status === "error"
      ? "error"
      : saveStatus.status === "saved"
        ? "success"
        : saveStatus.status === "saving"
          ? "processing"
          : "default";
  const datasetSelect = (
    <div className="app-dataset-chip bp-dataset-chip">
      <DatabaseOutlined aria-hidden="true" />
      <Select
        aria-label={t("browserCommon.shell.datasetLabel")}
        data-testid="dataset-select"
        className="bp-dataset-select"
        variant="borderless"
        size="small"
        value={activeId}
        loading={switching}
        disabled={switching || undefined}
        onChange={(value) => onSwitchDataset(String(value))}
        options={datasets.map((item) => ({ value: item.id, label: item.name }))}
        popupMatchSelectWidth={false}
      />
    </div>
  );

  return (
    <HeaderActionsView
      theme={<ThemeSwitch />}
      context={<div className="app-header-context">{datasetSelect}</div>}
      notifications={
        <>
          <Tooltip title={t(`browserCommon.save.${saveStatus.status}` as const)}>
            <Tag
              color={saveColor}
              className="bp-save-pill"
              data-testid="save-status"
              data-status={saveStatus.status}
            >
              {t(`browserCommon.save.${saveStatus.status}` as const)}
            </Tag>
          </Tooltip>
          <VersionBadge version={version} onOpen={onOpenVersion} />
        </>
      }
      trailing={
        <>
          {showScrollTop ? (
            <Button
              type="text"
              icon={<ArrowUpOutlined />}
              aria-label={t("browserCommon.shell.backToTop")}
              className="bp-scroll-top-button bp-touch-target"
              data-testid="scroll-top-button"
              onClick={onScrollTop}
            />
          ) : null}
          <Button
            type="text"
            className="bp-header-icon-button"
            onClick={onToggleLocale}
            data-testid="language-toggle"
            aria-label={`${t("browserCommon.shell.language")}: ${LOCALE_ENDONYM[locale]}`}
          >
            {LOCALE_ENDONYM[locale]}
          </Button>
          <InstallButton pwa={pwa} size="small" testId="install-button" />
          <Tooltip title={t("browserCommon.shell.downloadDesktop")}>
            <Button
              type="text"
              className="app-repo-button"
              icon={<DownloadOutlined />}
              href={desktopReleasesUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("browserCommon.shell.downloadDesktop")}
              data-testid="download-desktop-button"
            />
          </Tooltip>
          {GITHUB_REPO ? (
            <Tooltip title={t("appConfig.header.repoTooltip")}>
              <Button
                className="app-repo-button"
                type="text"
                icon={<GithubOutlined />}
                href={GITHUB_REPO}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("appConfig.header.repoAria", { name: t("appConfig.brand.name") })}
                data-testid="repo-link"
              />
            </Tooltip>
          ) : null}
        </>
      }
    />
  );
}
