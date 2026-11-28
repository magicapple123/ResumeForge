// SPDX-License-Identifier: Apache-2.0
/**
 * 助手任务条（18A）：本页只列**助手创建**的进行中 / 待确认任务，进度与暂停/取消复用
 * 首页任务卡同一套组件与轮询（useAgentTasks + AgentTaskPanel）。
 *
 * 为什么按 source 过滤：数据集级任务里还有提醒到期卡、跟进巡检卡，那些属于首页；
 * 助手页只展示"这次助手帮你排的批量活"，否则每页都会冒出一堆无关卡片。
 * 助手建的任务 conversation_id 为空（数据集级），所以轮询不按会话过滤、前端再过滤 source。
 */
import { RightOutlined, DownOutlined } from "@ant-design/icons";
import { Button, Card, Typography } from "antd";
import { useState } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import AgentTaskPanel from "./AgentTaskPanel";
import { bucketOf, taskArtifactRef, visibleCardTasks } from "./agentTaskView";
import { useAgentTasks } from "./useAgentTasks";

/** 与后端 task_tools.ASSISTANT_TASK_SOURCE 逐字一致。 */
export const ASSISTANT_TASK_SOURCE = "assistant";

export default function AssistantTaskStrip({ enabled = true }: { enabled?: boolean }) {
  useLocale();
  const [open, setOpen] = useState(true);
  const { tasks, error, start, resume, pause, cancel, approve } = useAgentTasks({ enabled });
  const assistantTasks = visibleCardTasks(tasks).filter(
    (task) => task.source === ASSISTANT_TASK_SOURCE,
  );
  if (!enabled) return null;
  // 没有进行中/待确认的助手任务时整条不渲染：完成的卡在首页任务区看，助手页保持干净。
  // 例外是带产物的终态任务（会诊报告 / 调研简报 / 面试复盘）：只读产物完成后仍要能被
  // 用户打开；只保留最近 3 条。
  const activeTasks = assistantTasks.filter((task) => bucketOf(task.status) !== "finished");
  const finishedArtifacts = assistantTasks
    .filter((task) => bucketOf(task.status) === "finished" && taskArtifactRef(task) !== null)
    .slice(0, 3);
  const shownTasks = [...activeTasks, ...finishedArtifacts];
  if (shownTasks.length === 0) return null;

  return (
    <Card
      size="small"
      className="assistant-task-strip"
      title={t("assistantBreadth.tasks.title")}
      extra={
        <Button
          type="text"
          size="small"
          icon={open ? <DownOutlined /> : <RightOutlined />}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {t(open ? "assistantBreadth.tasks.hide" : "assistantBreadth.tasks.show")}
        </Button>
      }
    >
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t("assistantBreadth.tasks.hint")}
      </Typography.Text>
      {open ? (
        <div style={{ marginTop: 8 }}>
          <AgentTaskPanel
            tasks={shownTasks}
            error={error}
            activeLimit={3}
            finishedPreviewLimit={finishedArtifacts.length > 0 ? 3 : 0}
            onStart={(id) => void start(id)}
            onResume={(id) => void resume(id)}
            onCancel={(id) => void cancel(id)}
            onApprove={(id, step) => void approve(id, step)}
            onPause={(id) => void pause(id)}
          />
        </div>
      ) : null}
    </Card>
  );
}
