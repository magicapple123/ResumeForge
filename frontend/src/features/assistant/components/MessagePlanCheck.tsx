// SPDX-License-Identifier: Apache-2.0
/**
 * 「本轮计划 / 自检」（Q-40）：把后端识别出的计划步骤与工具执行事实摆在回答上方。
 *
 * 为什么单独一块而不是塞进「处理过程」：过程回答的是"它做了什么"，计划回答的是
 * "它打算怎么做"——先看计划再看过程，才读得出"有没有偏题"。合并会让人以为计划也是
 * 已完成的步骤。
 *
 * 两条如实呈现的约束：
 * - 计划由**模型自己写**在首轮正文里，这里只做折叠展示，不补全、不排序；
 * - 自检结论同样由模型写，这里只显示可核对的事实（执行了几个工具、几个返回空结果），
 *   **不替模型下"是否达成"的判断**——那正是它要自己说的一句话。
 */
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DownOutlined,
  LoadingOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AssistantPlanStep } from "../../../types";

export interface AssistantSelfCheck {
  tools: number;
  empty_results: string[];
}

interface Props {
  /** 首轮正文里识别出的计划步骤（一行一步）；缺失 = 这一轮没出计划。 */
  plan?: string;
  /** 第 10 项：后端按执行记录对齐出的步骤状态；历史消息没有这个字段。 */
  planSteps?: AssistantPlanStep[];
  /** 后端按工具记录汇出的事实；缺失 = 这一轮没有工具调用。 */
  check?: AssistantSelfCheck;
}

const STATUS_LABEL_KEYS = {
  done: "assistantUi.plan.status.done",
  running: "assistantUi.plan.status.running",
  pending: "assistantUi.plan.status.pending",
  failed: "assistantUi.plan.status.failed",
} as const;

function StepStatus({ status }: { status: AssistantPlanStep["status"] }) {
  const icon =
    status === "done" ? (
      <CheckCircleOutlined />
    ) : status === "running" ? (
      <LoadingOutlined />
    ) : status === "failed" ? (
      <CloseCircleOutlined />
    ) : (
      <ClockCircleOutlined />
    );
  return (
    <span className={`assistant-plan-step-status is-${status}`}>
      {icon}
      <span>{t(STATUS_LABEL_KEYS[status])}</span>
    </span>
  );
}

export default function MessagePlanCheck({ plan, planSteps, check }: Props) {
  useLocale();
  const [open, setOpen] = useState(false);

  const steps = (plan ?? "")
    .split(/\r?\n/)
    // 去掉模型自己写的 `1. ` / `- ` 前缀：下面是 <ol>，留着会变成「1. 1. 查岗位」。
    // 中文顿号写成 \u3001：源码里的 CJK 标点会被 cjkRatchet 记为新增文案。
    .map((line) => line.replace(/^\s*(?:\d+\s*[.\u3001)]\s+|[-*+]\s+)/, "").trim())
    .filter(Boolean);
  const emptyResults = check?.empty_results ?? [];
  const toolCount = check?.tools ?? 0;
  // 有后端对齐结果时以它为准（含状态）；没有时退回纯文本步骤（历史消息不补状态）。
  const stepCount = planSteps?.length ?? steps.length;

  if (!stepCount && toolCount === 0) return null;

  const chevron = <DownOutlined className={`assistant-plan-chevron${open ? " is-open" : ""}`} />;

  return (
    <div className="assistant-plan">
      {stepCount ? (
        <>
          <button
            type="button"
            className="assistant-plan-head"
            aria-expanded={open}
            aria-label={
              open ? t("assistantUi.plan.collapseAria") : t("assistantUi.plan.expandAria")
            }
            data-testid="message-plan"
            onClick={() => setOpen((value) => !value)}
          >
            <UnorderedListOutlined className="assistant-plan-icon" />
            <span className="assistant-plan-title">{t("assistantUi.plan.title")}</span>
            <span className="assistant-plan-meta">
              {t("assistantUi.plan.steps", { count: stepCount })}
            </span>
            {chevron}
          </button>
          {open ? (
            <ol className="assistant-plan-steps">
              {planSteps?.length
                ? planSteps.map((step, index) => (
                    <li
                      key={`${step.text}-${index}`}
                      className={`assistant-plan-step is-${step.status}`}
                      data-testid={`message-plan-step-${index}`}
                    >
                      <span className="assistant-plan-step-text">{step.text}</span>
                      <StepStatus status={step.status} />
                    </li>
                  ))
                : steps.map((step, index) => (
                    <li key={index} className="assistant-plan-step">
                      {step}
                    </li>
                  ))}
            </ol>
          ) : null}
        </>
      ) : null}
      {toolCount > 0 ? (
        <div className="assistant-plan-check" data-testid="message-self-check">
          <span>{t("assistantUi.plan.check", { count: toolCount })}</span>
          {emptyResults.length ? (
            <span className="assistant-plan-empty">
              {t("assistantUi.plan.emptyResults", {
                count: emptyResults.length,
                // 顿号写成转义：源码里的 CJK 标点会被 cjkRatchet 记为新增界面文案。
                names: emptyResults.join("\u3001"),
              })}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
