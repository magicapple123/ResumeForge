// SPDX-License-Identifier: Apache-2.0
/** 模拟面试未进房间时的四个 tab：面试设置 + 历史、题库、面经、复盘。 */
import { Tabs } from "antd";
import type { FormInstance } from "antd";
import type { ComponentProps } from "react";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import InterviewExperiencePanel from "../../features/interview/InterviewExperiencePanel";
import InterviewReviewPanel from "../../features/interview/InterviewReviewPanel";
import QuestionBankPanel from "../../features/questionbank/QuestionBankPanel";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { InterviewBrief, InterviewReviewRecord, QuestionBankRecord } from "../../types";
import { HistoryCard } from "./HistoryCard";
import { SetupTab, type SetupForm } from "./SetupTab";

const TAB_KEYS = ["session", "bank", "experiences", "review"] as const;
type InterviewTabKey = (typeof TAB_KEYS)[number];

/** 本组件消费的 URL 深链参数（与 utils/deepLinks.ts 注册表双向比对）。 */
export const DEEP_LINK_PARAMS = ["tab"];

const DEFAULT_TAB: InterviewTabKey = "session";

/** 解析 URL 上的 `?tab=`：合法值原样返回，其余一律回落默认页签。 */
function resolveTab(raw: string | null): InterviewTabKey {
  return TAB_KEYS.includes(raw as InterviewTabKey) ? (raw as InterviewTabKey) : DEFAULT_TAB;
}

interface Props {
  activeTab: string;
  onActiveTabChange: (tab: string) => void;
  form: FormInstance<SetupForm>;
  /** 岗位详情「模拟面试」深链带来的预填岗位。 */
  linkedJobId: ComponentProps<typeof SetupTab>["initialJobId"];
  initialResumeMaterial: ComponentProps<typeof SetupTab>["initialResumeMaterial"];
  starting: boolean;
  onStart: (values: SetupForm) => void;
  sessions: InterviewBrief[];
  batch: ComponentProps<typeof HistoryCard>["batch"];
  loadingList: boolean;
  onOpen: (id: number) => Promise<void>;
  onRemove: (session: InterviewBrief) => Promise<void>;
  onRemoveSelected: () => void;
  onStartFromBank: ComponentProps<typeof QuestionBankPanel>["onStartSession"];
  bankRecord: QuestionBankRecord | null;
  onOpenBankRecord: (record: QuestionBankRecord | null) => void;
  onCloseBankRecord: () => void;
  reviewRecord: InterviewReviewRecord | null;
  onOpenReviewRecord: (record: InterviewReviewRecord | null) => void;
  onCloseReviewRecord: () => void;
  onGoToResume: () => void;
}

export default function InterviewSetupTabs({
  activeTab,
  onActiveTabChange,
  form,
  linkedJobId,
  initialResumeMaterial,
  starting,
  onStart,
  sessions,
  batch,
  loadingList,
  onOpen,
  onRemove,
  onRemoveSelected,
  onStartFromBank,
  bankRecord,
  onOpenBankRecord,
  onCloseBankRecord,
  reviewRecord,
  onOpenReviewRecord,
  onCloseReviewRecord,
  onGoToResume,
}: Props) {
  useLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const urlTab = resolveTab(rawTab);
  const tabIsValid = rawTab !== null && TAB_KEYS.includes(rawTab as InterviewTabKey);

  // 挂载 / 外部深链进入：URL 合法则把页签落到父级状态；非法 query 一并清掉。
  // 只跑一次，避免与下面的父级→URL 镜像在同一提交里互相覆盖。
  const didInitSync = useRef(false);
  useEffect(() => {
    if (didInitSync.current) return;
    didInitSync.current = true;
    if (tabIsValid) {
      if (activeTab !== urlTab) onActiveTabChange(urlTab);
    } else {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("tab");
          return next;
        },
        { replace: true },
      );
    }
    // 首次挂载只读一次 URL，后续页签切换走 handleChange。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 父级状态变化（含题库「带着材料开始面试」切回会话）时把 URL 镜像到同一页签；
  // URL 合法且尚未与父级对齐前先不回写，等上面的初始同步落定。
  useEffect(() => {
    if (tabIsValid && resolveTab(activeTab) !== urlTab) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const nextTab = resolveTab(activeTab);
        if (nextTab === DEFAULT_TAB) next.delete("tab");
        else next.set("tab", nextTab);
        return next;
      },
      { replace: true },
    );
  }, [activeTab, urlTab, tabIsValid, setSearchParams]);

  const handleChange = (key: string) => {
    onActiveTabChange(key);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const nextTab = resolveTab(key);
        if (nextTab === DEFAULT_TAB) next.delete("tab");
        else next.set("tab", nextTab);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <Tabs
      activeKey={activeTab}
      onChange={handleChange}
      items={[
        {
          key: "session",
          label: t("interview.tab.interview"),
          children: (
            <div className="interview-setup">
              <SetupTab
                form={form}
                initialJobId={linkedJobId}
                initialResumeMaterial={initialResumeMaterial}
                starting={starting}
                onStart={onStart}
              />

              <HistoryCard
                sessions={sessions}
                batch={batch}
                loadingList={loadingList}
                onOpen={onOpen}
                onRemove={onRemove}
                onRemoveSelected={onRemoveSelected}
              />
            </div>
          ),
        },
        {
          key: "bank",
          label: t("interview.tab.questionBank"),
          children: (
            <QuestionBankPanel
              onStartSession={onStartFromBank}
              record={bankRecord}
              onOpenRecord={onOpenBankRecord}
              onCloseRecord={onCloseBankRecord}
            />
          ),
        },
        {
          key: "experiences",
          label: t("interview.tab.experiences"),
          children: <InterviewExperiencePanel />,
        },
        {
          key: "review",
          label: t("interview.tab.review"),
          children: (
            <InterviewReviewPanel
              onGoToResume={onGoToResume}
              record={reviewRecord}
              onOpenRecord={onOpenReviewRecord}
              onCloseRecord={onCloseReviewRecord}
            />
          ),
        },
      ]}
    />
  );
}
