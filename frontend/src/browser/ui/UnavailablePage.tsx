// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Space, Tag } from "antd";
import { Link, useLocation } from "react-router-dom";
import { useI18n } from "../../i18n/i18nContext";
import PageHeader from "./PageHeader";

const PAGE_KEYS: Record<string, string> = {
  "/apply": "browserCommon.unavailable.page.apply",
  "/webform": "browserCommon.unavailable.page.webform",
  "/mail": "browserCommon.unavailable.page.mail",
  "/analytics": "browserCommon.unavailable.page.analytics",
  "/research": "browserCommon.unavailable.page.research",
  "/assistant": "browserCommon.unavailable.page.assistant",
  "/knowledge": "browserCommon.unavailable.page.knowledge",
  "/skills": "browserCommon.unavailable.page.skills",
  "/claims": "browserCommon.unavailable.page.claims",
  "/claims/drill": "browserCommon.unavailable.page.drill",
  "/resumes/external": "browserCommon.unavailable.page.externalResumes",
};

export default function UnavailablePage() {
  const { t } = useI18n();
  const location = useLocation();
  const pageKey =
    PAGE_KEYS[location.pathname] ??
    PAGE_KEYS[Object.keys(PAGE_KEYS).find((key) => location.pathname.startsWith(key)) ?? ""];
  const alternatives: { to: string; key: string; testId: string }[] = [
    { to: "/ai", key: "browserCommon.unavailable.openAi", testId: "unavailable-ai" },
    { to: "/jobs", key: "browserCommon.unavailable.alternativeJobs", testId: "unavailable-jobs" },
    {
      to: "/resumes",
      key: "browserCommon.unavailable.alternativeResumes",
      testId: "unavailable-resumes",
    },
    {
      to: "/tracker",
      key: "browserCommon.unavailable.alternativeTracker",
      testId: "unavailable-tracker",
    },
    {
      to: "/interview",
      key: "browserCommon.unavailable.alternativeInterview",
      testId: "unavailable-interview",
    },
    {
      to: "/materials",
      key: "browserCommon.unavailable.alternativeMaterials",
      testId: "unavailable-materials",
    },
    {
      to: "/settings",
      key: "browserCommon.unavailable.alternativeSettings",
      testId: "unavailable-settings",
    },
  ];
  return (
    <div className="bp-page" data-testid="unavailable-page">
      <PageHeader
        title={
          pageKey
            ? t(pageKey as "browserCommon.unavailable.page.apply")
            : t("browserCommon.previewBadge")
        }
        description={t("browserCommon.unavailable.title")}
        extra={<Tag color="blue">{t("browserCommon.previewBadge")}</Tag>}
      />
      <Card className="bp-card">
        <Space direction="vertical" size={14} style={{ width: "100%" }}>
          <Alert
            type="info"
            showIcon
            title={t("browserCommon.unavailable.title")}
            description={t("browserCommon.unavailable.body")}
          />
          <p className="bp-muted" style={{ margin: 0 }}>
            {t("browserCommon.unavailable.desktopNote")}
          </p>
          <div>
            <strong>{t("browserCommon.unavailable.alternatives")}</strong>
            <div className="bp-actions" style={{ marginTop: 10 }}>
              {alternatives.map((item) => (
                <Button
                  key={item.to}
                  onClick={() => {
                    window.location.assign(
                      `${import.meta.env.BASE_URL.replace(/\/+$/, "")}${item.to}`,
                    );
                  }}
                  data-testid={item.testId}
                >
                  {t(item.key as "browserCommon.unavailable.openAi")}
                </Button>
              ))}
            </div>
          </div>
          <div>
            <Link to="/" data-testid="unavailable-home">
              {t("browserCommon.unavailable.backHome")}
            </Link>
          </div>
        </Space>
      </Card>
    </div>
  );
}
