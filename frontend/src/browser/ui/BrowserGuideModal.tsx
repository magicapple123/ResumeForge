// SPDX-License-Identifier: Apache-2.0
/** First-run notice and reusable browser-edition guide (local data, AI, backup, desktop links). */
import { DownloadOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Modal, Space } from "antd";
import { useI18n } from "../../i18n/i18nContext";

export interface BrowserGuideModalProps {
  open: boolean;
  firstRun: boolean;
  checked: boolean;
  accepting: boolean;
  desktopReleasesUrl: string;
  releaseLabel?: string;
  onCheckedChange: (checked: boolean) => void;
  onAccept: () => void;
  onClose: () => void;
}

export default function BrowserGuideModal({
  open,
  firstRun,
  checked,
  accepting,
  desktopReleasesUrl,
  releaseLabel,
  onCheckedChange,
  onAccept,
  onClose,
}: BrowserGuideModalProps) {
  const { t } = useI18n();
  const title = firstRun ? t("browserHome.onboardingTitle") : t("browserCommon.guide.title");
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      closable={!firstRun}
      mask={{ closable: !firstRun }}
      footer={
        firstRun
          ? [
              <Button
                key="accept"
                type="primary"
                disabled={!checked || accepting || undefined}
                loading={accepting || undefined}
                onClick={onAccept}
                data-testid="onboarding-accept-button"
              >
                {t("browserHome.onboardingAccept")}
              </Button>,
            ]
          : null
      }
      width={640}
      styles={{
        body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
      }}
      data-testid={firstRun ? "onboarding-modal" : "browser-guide-modal"}
    >
      <Space
        direction="vertical"
        size={12}
        style={{ width: "100%" }}
        data-testid="onboarding-content"
      >
        <p style={{ margin: 0 }}>{t("browserHome.onboardingIntro")}</p>
        <ul className="bp-onboarding-list">
          {[1, 2, 3, 4, 5, 6].map((index) => (
            <li key={index}>
              {t(`browserHome.onboardingPoint${index}` as "browserHome.onboardingPoint1")}
            </li>
          ))}
        </ul>
        <Alert type="info" showIcon title={t("browserCommon.guide.desktopHint")} />
        <div>
          <Button
            href={desktopReleasesUrl}
            target="_blank"
            rel="noopener noreferrer"
            icon={<DownloadOutlined />}
            data-testid="guide-desktop-download"
          >
            {releaseLabel
              ? `${t("browserCommon.shell.downloadDesktop")} (${releaseLabel})`
              : t("browserCommon.shell.downloadDesktop")}
          </Button>
        </div>
        {firstRun ? (
          <Checkbox
            checked={checked}
            onChange={(event) => onCheckedChange(event.target.checked)}
            data-testid="onboarding-accept-checkbox"
          >
            {t("browserHome.onboardingCheck")}
          </Checkbox>
        ) : null}
      </Space>
    </Modal>
  );
}
