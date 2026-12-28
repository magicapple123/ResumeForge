// SPDX-License-Identifier: Apache-2.0
/** Explanation page for desktop-only destinations: purpose, concrete browser limit, alternatives, download. */
import { DownloadOutlined, HomeOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Space, Tag } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import type { MessageKey } from "../../i18n";
import { useI18n } from "../../i18n/i18nContext";
import { navigationPageLabelKey } from "../../features/shell/navigationConfig";
import { useVersionInfo } from "../features/pwa";
import { useBrowserPlatform } from "../platform/context";
import PageHeader from "./PageHeader";

type InfoKey =
  | "apply"
  | "webform"
  | "mail"
  | "analytics"
  | "research"
  | "assistant"
  | "knowledge"
  | "skills"
  | "claims"
  | "drill"
  | "externalResumes";

interface RouteInfo {
  key: InfoKey;
  alternatives: { to: string; labelKey: MessageKey }[];
}

const ROUTE_INFO: Record<string, RouteInfo> = {
  "/apply": {
    key: "apply",
    alternatives: [
      { to: "/tracker", labelKey: "navigation.item.tracker" },
      { to: "/jobs", labelKey: "navigation.item.jobs" },
      { to: "/resumes", labelKey: "navigation.item.resumes" },
    ],
  },
  "/webform": {
    key: "webform",
    alternatives: [
      { to: "/profile", labelKey: "navigation.item.profile" },
      { to: "/resumes", labelKey: "navigation.item.resumes" },
      { to: "/tracker", labelKey: "navigation.item.tracker" },
    ],
  },
  "/mail": {
    key: "mail",
    alternatives: [
      { to: "/tracker", labelKey: "navigation.item.tracker" },
      { to: "/materials", labelKey: "navigation.item.materials" },
      { to: "/resumes", labelKey: "navigation.item.resumes" },
    ],
  },
  "/analytics": {
    key: "analytics",
    alternatives: [
      { to: "/tracker", labelKey: "navigation.item.tracker" },
      { to: "/", labelKey: "navigation.item.home" },
    ],
  },
  "/research": {
    key: "research",
    alternatives: [
      { to: "/ai", labelKey: "browserCommon.nav.ai" },
      { to: "/jobs", labelKey: "navigation.item.jobs" },
      { to: "/interview", labelKey: "navigation.item.interview" },
    ],
  },
  "/assistant": {
    key: "assistant",
    alternatives: [
      { to: "/ai", labelKey: "browserCommon.nav.ai" },
      { to: "/search", labelKey: "browserCommon.nav.search" },
      { to: "/jobs", labelKey: "navigation.item.jobs" },
    ],
  },
  "/knowledge": {
    key: "knowledge",
    alternatives: [
      { to: "/materials", labelKey: "navigation.item.materials" },
      { to: "/search", labelKey: "browserCommon.nav.search" },
      { to: "/profile", labelKey: "navigation.item.profile" },
    ],
  },
  "/skills": {
    key: "skills",
    alternatives: [
      { to: "/ai", labelKey: "browserCommon.nav.ai" },
      { to: "/materials", labelKey: "navigation.item.materials" },
      { to: "/profile", labelKey: "navigation.item.profile" },
    ],
  },
  "/claims": {
    key: "claims",
    alternatives: [
      { to: "/profile", labelKey: "navigation.item.profile" },
      { to: "/resumes", labelKey: "navigation.item.resumes" },
    ],
  },
  "/claims/drill": {
    key: "drill",
    alternatives: [
      { to: "/interview", labelKey: "navigation.item.interview" },
      { to: "/ai", labelKey: "browserCommon.nav.ai" },
    ],
  },
  "/resumes/external": {
    key: "externalResumes",
    alternatives: [
      { to: "/materials", labelKey: "navigation.item.materials" },
      { to: "/resumes", labelKey: "navigation.item.resumes" },
    ],
  },
};

function infoFor(pathname: string): RouteInfo {
  if (ROUTE_INFO[pathname]) return ROUTE_INFO[pathname];
  const match = Object.keys(ROUTE_INFO)
    .sort((left, right) => right.length - left.length)
    .find((key) => pathname.startsWith(`${key}/`));
  return match ? ROUTE_INFO[match] : ROUTE_INFO["/apply"];
}

export default function UnavailablePage() {
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const platform = useBrowserPlatform();
  const version = useVersionInfo(platform.version);
  const info = infoFor(location.pathname);
  const pageTitle = t(navigationPageLabelKey(location.pathname));
  const releaseLabel = version.info?.latestDesktopRelease;
  const downloadUrl = version.info?.desktopReleaseUrl || platform.version.desktopReleasesUrl;

  return (
    <div className="bp-page" data-testid="unavailable-page">
      <PageHeader
        title={pageTitle}
        description={t("browserCommon.unavailable.pageDescription")}
        extra={
          <Space wrap>
            <Tag color="blue">{t("browserCommon.unavailable.onlyDesktop")}</Tag>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              href={downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="unavailable-desktop-download-top"
            >
              {releaseLabel
                ? `${t("browserCommon.unavailable.downloadNow")} (${releaseLabel})`
                : t("browserCommon.unavailable.downloadNow")}
            </Button>
          </Space>
        }
      />
      <Alert
        type="info"
        showIcon
        title={t("browserCommon.unavailable.title")}
        description={t("browserCommon.unavailable.body")}
        data-testid="unavailable-explanation"
      />
      <Card
        title={t("browserCommon.unavailable.section.purpose")}
        data-testid="unavailable-purpose"
      >
        <p style={{ margin: 0 }}>
          {t(`browserCommon.unavailable.purpose.${info.key}` as MessageKey)}
        </p>
      </Card>
      <Card
        title={t("browserCommon.unavailable.section.limitation")}
        data-testid="unavailable-limitation"
      >
        <p style={{ margin: 0 }}>
          {t(`browserCommon.unavailable.limitation.${info.key}` as MessageKey)}
        </p>
      </Card>
      <Card
        title={t("browserCommon.unavailable.section.alternative")}
        data-testid="unavailable-alternatives"
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <p style={{ margin: 0 }}>
            {t(`browserCommon.unavailable.alternative.${info.key}` as MessageKey)}
          </p>
          <Space wrap>
            {info.alternatives.map((item, index) => (
              <Button
                key={item.to}
                onClick={() => navigate(item.to)}
                data-testid={`unavailable-alternative-${index}`}
              >
                {t(item.labelKey)}
              </Button>
            ))}
          </Space>
        </Space>
      </Card>
      <Card title={t("browserCommon.unavailable.downloadTitle")} data-testid="unavailable-download">
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Alert
            type="info"
            showIcon
            title={t("browserCommon.unavailable.dataPreserved")}
            data-testid="unavailable-data-preserved"
          />
          <p style={{ margin: 0 }}>{t("browserCommon.unavailable.downloadBody")}</p>
          <Space wrap>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              href={downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="unavailable-desktop-download"
            >
              {releaseLabel
                ? `${t("browserCommon.unavailable.downloadNow")} (${releaseLabel})`
                : t("browserCommon.unavailable.downloadNow")}
            </Button>
            <Button
              icon={<HomeOutlined />}
              onClick={() => navigate("/")}
              data-testid="unavailable-home"
            >
              {t("browserCommon.unavailable.returnHome")}
            </Button>
          </Space>
        </Space>
      </Card>
    </div>
  );
}
