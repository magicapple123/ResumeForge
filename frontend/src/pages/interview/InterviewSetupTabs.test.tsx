// SPDX-License-Identifier: Apache-2.0
/**
 * 模拟面试页签的 URL 深链（Q-35）：`?tab=session|bank|experiences|review` 直达对应页签；
 * 未知值回落默认的「模拟会话」并清掉非法 query。
 *
 * 子面板全部桩掉：这里只钉页签与 URL 的双向同步，面板各自有自己的测试。
 */
import { App as AntdApp, Form } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import InterviewSetupTabs from "./InterviewSetupTabs";
import { t } from "../../i18n";
import type { SetupForm } from "./SetupTab";
import type { BatchSelection } from "../../hooks/useBatchSelection";

vi.mock("./SetupTab", () => ({ SetupTab: () => <div>panel-setup</div> }));
vi.mock("./HistoryCard", () => ({ HistoryCard: () => <div>panel-history</div> }));
vi.mock("../../features/questionbank/QuestionBankPanel", () => ({
  default: () => <div>panel-bank</div>,
}));
vi.mock("../../features/interview/InterviewExperiencePanel", () => ({
  default: () => <div>panel-experience</div>,
}));
vi.mock("../../features/interview/InterviewReviewPanel", () => ({
  default: () => <div>panel-review</div>,
}));

/** 子面板全桩掉，批选择只需要一个满足类型的空壳（不会进到真实 HistoryCard）。 */
const emptyBatch: BatchSelection<number> = {
  selecting: false,
  selectedIds: new Set(),
  selectedCount: 0,
  isSelected: () => false,
  toggle: () => {},
  toggleAll: () => {},
  setSelected: () => {},
  selectPage: () => {},
  enterSelecting: () => {},
  exitSelecting: () => {},
};

function UrlProbe() {
  const [params] = useSearchParams();
  return <span data-testid="tab-param">{params.get("tab") ?? ""}</span>;
}

function TabsHarness() {
  const [form] = Form.useForm<SetupForm>();
  const [activeTab, setActiveTab] = useState("session");
  return (
    <>
      <InterviewSetupTabs
        activeTab={activeTab}
        onActiveTabChange={setActiveTab}
        form={form}
        linkedJobId={undefined}
        initialResumeMaterial={undefined}
        starting={false}
        onStart={() => {}}
        sessions={[]}
        batch={emptyBatch}
        loadingList={false}
        onOpen={async () => {}}
        onRemove={async () => {}}
        onRemoveSelected={() => {}}
        onStartFromBank={async () => {}}
        bankRecord={null}
        onOpenBankRecord={() => {}}
        onCloseBankRecord={() => {}}
        reviewRecord={null}
        onOpenReviewRecord={() => {}}
        onCloseReviewRecord={() => {}}
        onGoToResume={() => {}}
      />
      <UrlProbe />
    </>
  );
}

function renderTabs(initialEntry: string) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[initialEntry]}>
        <TabsHarness />
      </MemoryRouter>
    </AntdApp>,
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("InterviewSetupTabs 深链", () => {
  it("?tab=bank 直达题库页签，URL 保留 bank", () => {
    renderTabs("/interview?tab=bank");
    expect(screen.getByText("panel-bank")).toBeInTheDocument();
    expect(screen.getByTestId("tab-param")).toHaveTextContent("bank");
  });

  it("?tab=review 直达复盘页签", () => {
    renderTabs("/interview?tab=review");
    expect(screen.getByText("panel-review")).toBeInTheDocument();
    expect(screen.getByTestId("tab-param")).toHaveTextContent("review");
  });

  it("未知 ?tab= 值回落默认会话页签，并清掉非法 query", () => {
    renderTabs("/interview?tab=bogus");
    expect(screen.getByText("panel-setup")).toBeInTheDocument();
    expect(screen.getByTestId("tab-param")).toHaveTextContent("");
  });

  it("点击页签写回 URL 对应参数", () => {
    renderTabs("/interview");
    const experienceTab = screen.getByRole("tab", { name: t("interview.tab.experiences") });
    fireEvent.click(experienceTab);
    expect(screen.getByText("panel-experience")).toBeInTheDocument();
    expect(screen.getByTestId("tab-param")).toHaveTextContent("experiences");
  });
});
