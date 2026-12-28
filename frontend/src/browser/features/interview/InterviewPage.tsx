// SPDX-License-Identifier: Apache-2.0
/** /interview: prep sets, interview records and reviews; all data stays in the browser database. */
import { RobotOutlined } from "@ant-design/icons";
import { Button, Tabs } from "antd";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { buildAiPrepPath, normalizeTab, parsePositiveInt } from "./helpers";
import PrepPanel from "./PrepPanel";
import RecordPanel from "./RecordPanel";
import ReviewPanel from "./ReviewPanel";
import "./interview.css";

export default function InterviewPage() {
  const { t } = useI18n();
  const platform = useBrowserPlatform();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = normalizeTab(searchParams.get("tab"));
  // Deep-linkable AI prep job selection: /interview?tab=prep&jobId=123
  const aiJobId = parsePositiveInt(searchParams.get("jobId"));

  const updateParams = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams);
    mutate(next);
    setSearchParams(next, { replace: true });
  };

  const handleTabChange = (key: string) => {
    const nextTab = normalizeTab(key);
    updateParams((next) => {
      if (nextTab === "prep") next.delete("tab");
      else next.set("tab", nextTab);
    });
  };

  const handleAiJobChange = (jobId: number | null) => {
    updateParams((next) => {
      if (jobId == null) next.delete("jobId");
      else next.set("jobId", String(jobId));
    });
  };

  const items = [
    {
      key: "prep",
      label: <span data-testid="interview-tab-prep">{t("browserInterview.tab.prep")}</span>,
      children: <PrepPanel db={platform.db} aiJobId={aiJobId} onAiJobChange={handleAiJobChange} />,
    },
    {
      key: "records",
      label: <span data-testid="interview-tab-records">{t("browserInterview.tab.records")}</span>,
      children: <RecordPanel db={platform.db} />,
    },
    {
      key: "reviews",
      label: <span data-testid="interview-tab-reviews">{t("browserInterview.tab.reviews")}</span>,
      children: <ReviewPanel db={platform.db} />,
    },
  ];

  return (
    <div className="bp-page bp-interview-page" data-testid="interview-page">
      <PageHeader
        title={t("browserInterview.page.title")}
        description={t("browserInterview.page.description")}
        extra={
          <Button
            type="primary"
            icon={<RobotOutlined />}
            className="bp-touch-target"
            onClick={() => navigate(buildAiPrepPath(aiJobId))}
            data-testid="interview-ai-prep-button"
          >
            {t("browserInterview.page.aiPrep")}
          </Button>
        }
      />
      <Tabs
        className="bp-interview-tabs"
        activeKey={tab}
        onChange={handleTabChange}
        items={items}
      />
    </div>
  );
}
