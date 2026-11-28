// SPDX-License-Identifier: Apache-2.0
/**
 * 首页「任务」卡里的一行：标题 + 状态标签 + **[来源徽标]** + 进度 + 操作按钮 + 可展开的步骤清单。
 *
 * 按钮口径按任务状态给，**不按分区猜**：
 * - draft → 开始；paused → 继续；waiting_approval → 去确认（展开步骤给用户看等哪一步）；
 * - running/draft/paused/waiting_approval → 取消任务；终态不提供任何操作。
 *
 * 展开状态由卡片层持有（T03 手风琴：同一时间只展开一条），本组件只消费 `expanded` 与
 * `onToggleExpanded`。展开后给「当前这步」加粗并在后面加「当前」标签。
 *
 * 来源徽标（T26 收尾）：提醒到期自动生成的任务卡没有会话归属，用户需要知道它是不是
 * 自己刚建的。`manual` 不加徽标，其余来源由 `sourceBadgeKey` 决定。
 *
 * 跟进巡检卡（T06）是另一种形态：一张卡最多 5 个沉默岗位，每个岗位三选一、整卡一次
 * 提交。它没有"开始/继续/取消"这些通用任务动作，步骤也不藏在展开里（最多 5 条，直接
 * 铺开），所以整行交给 `FollowupCard`，通用按钮一个都不留——「确认状态」桶更不该出现
 * 任何"发跟进"类动作（长期没更新时先请用户确认状态）。
 */
import { Button, Popconfirm, Space, Tag, Typography } from "antd";
import type { AgentTask } from "../../../api/agentTasks";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import FollowupCard from "../../followup/FollowupCard";
import { isFollowupTask } from "../../followup/followupDecisions";
import ReminderTaskRow from "./ReminderTaskRow";
import {
  AGENT_TASK_SOURCE_REMINDER,
  STATUS_LABEL_KEYS,
  STATUS_TAG_COLORS,
  STEP_STATUS_LABEL_KEYS,
  bucketOf,
  currentStepIndex,
  progressOf,
  sourceBadgeKey,
  taskLanding,
  type TaskLandingKind,
} from "./agentTaskView";

interface Props {
  task: AgentTask;
  expanded: boolean;
  onToggleExpanded: () => void;
  onStart: (taskId: number) => void;
  onResume: (taskId: number) => void;
  onCancel: (taskId: number) => void;
  /** 可选：传了才显示「暂停」（助手页任务条用它；首页任务卡不传，行为不变）。 */
  onPause?: (taskId: number) => void;
  /** #27：审批步骤的「确认写入」（确认后执行器继续到 apply 步骤）。 */
  onApprove?: (taskId: number, stepIndex: number) => void;
}

interface PreviewItem {
  item_id?: string;
  before?: string;
  after?: string;
}

interface PanelReport {
  average: number;
  roles: number;
  missing: string[];
  conflicts: Array<{ topic?: string }>;
}

/** 落点文案：产物落在哪个模块（L-02c）。报告面板无跨页链接，只给标签。 */
const LANDING_LABEL_KEYS: Record<TaskLandingKind, MessageKey> = {
  knowledge: "assistantBreadth.tasks.landing.knowledge",
  review: "assistantBreadth.tasks.landing.review",
  panel: "assistantBreadth.tasks.landing.panel",
};

/** 有跨页链接的落点才配动作文案；报告面板的产物就在行内，没有出口链接。 */
const LANDING_ACTION_KEYS: Partial<Record<TaskLandingKind, MessageKey>> = {
  knowledge: "assistantBreadth.tasks.landing.knowledgeAction",
  review: "assistantBreadth.tasks.landing.reviewAction",
};

/** `panel_review` 的合并步骤产物（`output_ref.summary/conflicts/missing_roles`）。 */
function panelReport(task: AgentTask): PanelReport | null {
  if (task.status !== "done") return null;
  const last = task.steps[task.steps.length - 1];
  const raw = last?.output_ref;
  if (!raw || typeof raw !== "object") return null;
  const summary = (raw as { summary?: unknown }).summary;
  if (!summary || typeof summary !== "object") return null;
  const average = Number((summary as { average_score?: unknown }).average_score);
  const roles = Number((summary as { roles?: unknown }).roles);
  if (!Number.isFinite(average)) return null;
  const missing = (raw as { missing_roles?: unknown }).missing_roles;
  const conflicts = (raw as { conflicts?: unknown }).conflicts;
  return {
    average,
    roles: Number.isFinite(roles) ? roles : 0,
    missing: Array.isArray(missing) ? missing.map(String) : [],
    conflicts: Array.isArray(conflicts) ? (conflicts as Array<{ topic?: string }>) : [],
  };
}

/** 审批步骤的结构化 diff（后端 `output_ref.preview`）；没有就返回 null（老卡退回展开步骤）。 */
function approvalPreview(task: AgentTask): { items: PreviewItem[]; count: number } | null {
  const step = task.steps.find((item) => item.step_index === currentStepIndex(task));
  const raw = step?.output_ref?.preview;
  if (!raw || typeof raw !== "object") return null;
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const count = Number((raw as { count?: unknown }).count);
  return { items: items as PreviewItem[], count: Number.isFinite(count) ? count : items.length };
}

export default function AgentTaskRow({
  task,
  expanded,
  onToggleExpanded,
  onStart,
  onResume,
  onCancel,
  onPause,
  onApprove,
}: Props) {
  useLocale();
  // 提醒到期卡（CR-20）：只有一个确认步骤，交给专门行——不显示进度与步骤折叠，
  // 未结束时「知道了」= 取消这张卡（提醒本身不受影响）。
  if ((task.source || "").trim() === AGENT_TASK_SOURCE_REMINDER) {
    return <ReminderTaskRow task={task} onAcknowledge={onCancel} />;
  }
  // 跟进巡检卡：整行交给 FollowupCard（决策按钮 + 整卡提交），不渲染通用任务动作。
  if (isFollowupTask(task)) {
    return (
      <li data-testid={`agent-task-${task.id}`} style={{ display: "grid", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span
            title={task.title}
            style={{
              flex: "1 1 160px",
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {task.title}
          </span>
          <Tag data-testid={`agent-task-source-${task.id}`}>{t("followupSweep.sourceBadge")}</Tag>
        </div>
        <FollowupCard task={task} />
      </li>
    );
  }
  const { current, total } = progressOf(task);
  const waiting = task.status === "waiting_approval";
  const preview = waiting ? approvalPreview(task) : null;
  const report = panelReport(task);
  const landing = taskLanding(task);
  const landingActionKey = landing ? LANDING_ACTION_KEYS[landing.kind] : undefined;
  const approvalStepIndex = currentStepIndex(task);
  const cost = task.params?.cost;
  const sourceKey = sourceBadgeKey(task);
  // T03：第一个未完成的步骤就是"当前这步"；全部完成时不高亮任何一步。
  const activeStepIndex = currentStepIndex(task);

  return (
    <li data-testid={`agent-task-${task.id}`} style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span
          title={task.title}
          style={{
            flex: "1 1 160px",
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {task.title}
        </span>
        <Tag color={STATUS_TAG_COLORS[task.status]}>{t(STATUS_LABEL_KEYS[task.status])}</Tag>
        {sourceKey ? (
          <Tag data-testid={`agent-task-source-${task.id}`}>
            {t(sourceKey, { source: task.source })}
          </Tag>
        ) : null}
        <Typography.Text type="secondary">
          {t("assistantUi.tasks.progress", { current, total })}
        </Typography.Text>
        <Space size={4}>
          {task.status === "draft" ? (
            <Button size="small" onClick={() => onStart(task.id)}>
              {t("assistantUi.tasks.action.start")}
            </Button>
          ) : null}
          {task.status === "paused" ? (
            <Button size="small" onClick={() => onResume(task.id)}>
              {t("assistantUi.tasks.action.resume")}
            </Button>
          ) : null}
          {/* 后台执行器正在推进：按钮只作状态指示，禁用避免重复 start。 */}
          {task.status === "running" ? (
            <Button size="small" disabled>
              {t("assistantUi.tasks.status.running")}
            </Button>
          ) : null}
          {task.status === "running" && onPause ? (
            <Button size="small" onClick={() => onPause(task.id)}>
              {t("assistantBreadth.tasks.pause")}
            </Button>
          ) : null}
          {waiting && preview && onApprove ? (
            <>
              <Button
                size="small"
                type="primary"
                data-testid={`agent-task-approve-${task.id}`}
                onClick={() => onApprove(task.id, approvalStepIndex ?? 0)}
              >
                {t("assistantUi.tasks.approval.approve")}
              </Button>
              <Popconfirm
                title={t("assistantUi.tasks.confirm.cancelTitle")}
                description={t("assistantUi.tasks.approval.hint")}
                okText={t("assistantUi.tasks.approval.abandon")}
                cancelText={t("common.action.cancel")}
                okButtonProps={{ danger: true }}
                onConfirm={() => onCancel(task.id)}
              >
                <Button size="small" danger data-testid={`agent-task-abandon-${task.id}`}>
                  {t("assistantUi.tasks.approval.abandon")}
                </Button>
              </Popconfirm>
            </>
          ) : null}
          {waiting && !(preview && onApprove) ? (
            <Button size="small" type="primary" onClick={onToggleExpanded}>
              {t("assistantUi.tasks.action.review")}
            </Button>
          ) : null}
          {bucketOf(task.status) !== "finished" && !(preview && onApprove) ? (
            // 取消不可恢复：二次确认写清"已完成保留、其余不再执行"，不写"确定/取消"。
            <Popconfirm
              title={t("assistantUi.tasks.confirm.cancelTitle")}
              description={t("assistantUi.tasks.confirm.cancelContent", {
                done: current,
                rest: total - current,
              })}
              okText={t("assistantUi.tasks.action.cancelConfirm")}
              cancelText={t("common.action.cancel")}
              okButtonProps={{ danger: true }}
              onConfirm={() => onCancel(task.id)}
            >
              <Button size="small" danger>
                {t("assistantUi.tasks.action.cancel")}
              </Button>
            </Popconfirm>
          ) : null}
          <Button size="small" type="link" onClick={onToggleExpanded}>
            {t(expanded ? "assistantUi.tasks.action.hideSteps" : "assistantUi.tasks.action.steps")}
          </Button>
        </Space>
      </div>
      {cost ? (
        <Typography.Text type="secondary" data-testid={`agent-task-cost-${task.id}`}>
          {t("assistantUi.tasks.cost", { calls: cost.model_calls, chars: cost.est_chars })}
        </Typography.Text>
      ) : null}
      {landing ? (
        <div
          data-testid={`agent-task-landing-${task.id}`}
          style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
        >
          <Typography.Text type="secondary">{t(LANDING_LABEL_KEYS[landing.kind])}</Typography.Text>
          {landing.href && landingActionKey ? (
            <Typography.Link
              href={landing.href}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`agent-task-landing-link-${task.id}`}
            >
              {t(landingActionKey)}
            </Typography.Link>
          ) : null}
        </div>
      ) : null}
      {report ? (
        <div data-testid={`agent-task-report-${task.id}`} style={{ display: "grid", gap: 2 }}>
          <Typography.Text strong>{t("assistantUi.tasks.panel.title")}</Typography.Text>
          <Typography.Text>
            {t("assistantUi.tasks.panel.average", {
              score: report.average,
              roles: report.roles,
            })}
          </Typography.Text>
          {report.missing.length > 0 ? (
            <Typography.Text type="warning">
              {t("assistantUi.tasks.panel.missing", { roles: report.missing.join(" / ") })}
            </Typography.Text>
          ) : null}
          {report.conflicts.length > 0 ? (
            <Typography.Text type="secondary">
              {t("assistantUi.tasks.panel.conflicts", { count: report.conflicts.length })}
            </Typography.Text>
          ) : null}
          {report.conflicts.slice(0, 3).map((conflict, index) => (
            <Typography.Text key={index} type="secondary" style={{ fontSize: 12 }}>
              · {conflict.topic}
            </Typography.Text>
          ))}
        </div>
      ) : null}
      {waiting ? (
        <Typography.Text type="secondary">{t("assistantUi.tasks.waitingHint")}</Typography.Text>
      ) : null}
      {preview ? (
        <div data-testid={`agent-task-preview-${task.id}`} style={{ display: "grid", gap: 4 }}>
          <Typography.Text strong>{t("assistantUi.tasks.approval.title")}</Typography.Text>
          <Typography.Text type="secondary">{t("assistantUi.tasks.approval.hint")}</Typography.Text>
          {preview.items.slice(0, 5).map((item, index) => (
            <div key={item.item_id || index} style={{ display: "grid", gap: 1, fontSize: 12 }}>
              <Typography.Text delete type="secondary" ellipsis>
                {item.before}
              </Typography.Text>
              <Typography.Text type="success" ellipsis>
                {item.after}
              </Typography.Text>
            </div>
          ))}
          {preview.count > 5 ? (
            <Typography.Text type="secondary">
              {t("assistantUi.tasks.approval.more", { count: preview.count - 5 })}
            </Typography.Text>
          ) : null}
        </div>
      ) : null}
      {/* 失败原因直接铺在行内：用户不必展开步骤才知道为什么失败。 */}
      {task.status === "failed" && task.error ? (
        <Typography.Text type="danger" data-testid={`agent-task-error-${task.id}`}>
          {t("assistantUi.tasks.failedReason", { error: task.error })}
        </Typography.Text>
      ) : null}
      {expanded ? (
        <ol
          aria-label={t("assistantUi.tasks.steps")}
          style={{ margin: "4px 0 0", paddingLeft: 20, display: "grid", gap: 2 }}
        >
          {task.steps.map((step) => {
            const isCurrent = step.step_index === activeStepIndex;
            return (
              <li key={step.step_index} data-current-step={isCurrent || undefined}>
                <Typography.Text type="secondary">{step.step_index + 1}. </Typography.Text>
                {/* CR-19：步骤指向的岗位给一个出口，新标签打开以免打断当前任务。
                    链接参数是 `job_id`（后端从 `track_id` 批查询补出），补不出来就只显示文字。 */}
                {step.job_id ? (
                  <a
                    href={`/tracker?job_id=${step.job_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`agent-task-step-job-${task.id}-${step.step_index}`}
                  >
                    <Typography.Text strong={isCurrent}>{step.title}</Typography.Text>
                  </a>
                ) : (
                  <Typography.Text strong={isCurrent}>{step.title}</Typography.Text>
                )}
                {isCurrent ? (
                  <Tag
                    color="processing"
                    style={{ marginLeft: 6 }}
                    data-testid={`agent-task-current-${task.id}`}
                  >
                    {t("assistantUi.tasks.current")}
                  </Tag>
                ) : null}
                <Tag style={{ marginLeft: 6 }}>{t(STEP_STATUS_LABEL_KEYS[step.status])}</Tag>
                {step.status === "failed" && step.error ? (
                  <Typography.Text type="danger" style={{ marginLeft: 6 }}>
                    {step.error}
                  </Typography.Text>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </li>
  );
}
