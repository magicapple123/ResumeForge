// SPDX-License-Identifier: Apache-2.0
/** Mock interview module: settings/room, question bank and review tabs. */
import { Segmented } from "antd";
import { useSearchParams } from "react-router-dom";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import LiteBankTab from "./LiteBankTab";
import LiteReviewTab from "./LiteReviewTab";
import LiteSessionRoom from "./LiteSessionRoom";
import LiteSessionTab from "./LiteSessionTab";

type TabKey = "session" | "bank" | "review";

const ALIASES: Record<string, TabKey> = {
  [V3.lite_iv_tab_session]: "session",
  [V3.lite_iv_tab_bank]: "bank",
  [V3.lite_iv_tab_review]: "review",
  prep: "session",
  records: "session",
  reviews: "review",
};

function normalizeTab(raw: string | null): TabKey {
  if (!raw) return "session";
  if (raw === "session" || raw === "bank" || raw === "review") return raw;
  return ALIASES[raw] ?? "session";
}

export default function InterviewPage() {
  const [params, setParams] = useSearchParams();
  const tab = normalizeTab(params.get("tab"));
  const sessionId = params.get("session");
  const isNewReview = params.get("new") === "1";
  const jobParam = Number(params.get("job"));
  const initialJobId = Number.isFinite(jobParam) && jobParam > 0 ? jobParam : null;

  const switchTab = (next: string) => {
    const nextParams = new URLSearchParams();
    nextParams.set("tab", normalizeTab(next));
    setParams(nextParams);
  };

  const tabBar = (
    <div className="row between wrap responsive-tabs">
      <Segmented
        options={[
          { label: V3.lite_iv_tab_session, value: "session" },
          { label: V3.lite_iv_tab_bank, value: "bank" },
          { label: V3.lite_iv_tab_review, value: "review" },
        ]}
        value={tab}
        onChange={switchTab}
      />
    </div>
  );

  if (tab === "session" && sessionId) {
    return (
      <div className="stack">
        {tabBar}
        <LiteSessionTab initialJobId={initialJobId} />
        <LiteSessionRoom
          key={sessionId}
          sessionId={Number(sessionId)}
          onExit={() => setParams({ tab: "session" })}
          onReview={(id) => setParams({ tab: "review", new: "1", session: String(id) })}
        />
      </div>
    );
  }

  return (
    <div className="stack">
      {tabBar}
      {tab === "session" ? <LiteSessionTab initialJobId={initialJobId} /> : null}
      {tab === "bank" ? <LiteBankTab initialJobId={initialJobId} /> : null}
      {tab === "review" ? (
        <LiteReviewTab
          initialNew={isNewReview}
          initialSessionId={sessionId ? Number(sessionId) : null}
        />
      ) : null}
    </div>
  );
}
