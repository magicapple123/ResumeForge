// SPDX-License-Identifier: Apache-2.0
/**
 * 「本次采集结果」：一次采集采到的东西先陈列在这里，**勾选后才进岗位广场/投递队列**。
 *
 * 为什么不让采集直接入库：采集条件（关键词 + 城市）本来就宽，噪声是常态。直接入库的代价是
 * 用户只能去岗位广场一条条删；"先陈列、再挑选"把这个决定权交还给用户，也让"这次到底采到了
 * 什么"有个地方可看。
 *
 * ISSUE-005：去向是两条可独立勾选的复选框——「导入岗位广场」「加入投递队列」，默认只勾后者
 * （仅入队）。仅入队的新建岗位标为 `queue_only`，不进岗位广场可见清单；两条都不勾时主按钮禁用。
 *
 * 导入结果是**逐条**反馈的，而且用常驻提示而不是一条飘过的 toast：勾了 10 条、其中 3 条
 * 岗位广场里已经有了——用户需要知道是哪 3 条、以及为什么，否则他只会看到"导入了 7 条"，
 * 然后去岗位广场里数不出来。
 */
import { LinkOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Checkbox, Space, Table, Tag, Typography } from "antd";
import EmptyState from "../../components/common/EmptyState";
import type { TableColumnsType } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { importCandidateJobs, listCandidateJobs } from "../../api/candidateJob";
import { useApi } from "../../hooks/useApi";
import { bulkEnqueueJobs, bulkEnqueueSummary } from "./queue/bulkEnqueue";
import PageSkeleton from "../../components/common/PageSkeleton";
import type { CandidateJob, CandidateJobImportResult } from "../../types";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  /** 要展示的采集批次；为空表示还没采过，整块不渲染。 */
  taskId: number | null;
  /** 采集/投递正在跑时禁用导入。 */
  disabled?: boolean;
  /** 同一批次的状态或完成时间变化时重新拉取，避免启动时的空结果一直留在页面上。 */
  refreshKey?: string | number;
  /** 导入完成后通知外层（例如让采集记录里的计数跟着更新）。 */
  onImported?: (result: CandidateJobImportResult) => void;
}

/**
 * 导入结果的 outcome（协议值）→ 说明文案的 key。
 *
 * 键是后端返回的**协议值**，不翻译（`isProblemOutcome` 与入队过滤都靠它们判定）；
 * 值是文案 key，由使用处 `t()`——模块作用域里调 `t()` 会把语言固定在模块求值那一刻。
 */
const OUTCOME_LABEL_KEYS: Record<string, MessageKey> = {
  duplicate: "collectResult.outcome.duplicate",
  trashed: "collectResult.outcome.trashed",
  invalid: "collectResult.outcome.invalid",
  missing: "collectResult.outcome.missing",
};

/**
 * 一条导入结果算不算「没有建成岗位」。
 *
 * 提示语与下面的清单必须用同一份判定：两边各写一遍 `!== "imported"`，提示说 3 个、
 * 清单列 2 条这种事迟早会发生。
 */
function isProblemOutcome(item: { outcome: string }): boolean {
  return item.outcome !== "imported";
}

export default function CollectResultPanel({
  taskId,
  disabled = false,
  refreshKey = 0,
  onImported,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [importing, setImporting] = useState(false);
  const [lastResult, setLastResult] = useState<CandidateJobImportResult | null>(null);
  // ISSUE-005：两条去向。默认仅入队（toQueue 勾、toSquare 不勾）。
  const [toSquare, setToSquare] = useState(false);
  const [toQueue, setToQueue] = useState(true);

  const { data, loading, error, reload } = useApi<CandidateJob[]>(
    () =>
      taskId
        ? listCandidateJobs({ collectTaskId: taskId, status: "pending" })
        : Promise.resolve([]),
    [taskId, refreshKey],
  );

  // 切换批次时不能保留上一批的候选 id、导入反馈或去向选择，否则可能误导入旧批次条目。
  // Compiler 规范：随 taskId 变化的重置用渲染期守卫式调整（哨兵 null 覆盖挂载场景）。
  const [prevTaskId, setPrevTaskId] = useState(taskId);
  if (prevTaskId !== taskId) {
    setPrevTaskId(taskId);
    setSelectedIds([]);
    setLastResult(null);
    setToSquare(false);
    setToQueue(true);
  }

  if (!taskId) return null;

  const candidates = data ?? [];

  /** 导入按钮的文案/无障碍名称：带上选中数量，用户不必去数勾了几个。 */
  const importLabel = (count: number): string =>
    count > 0
      ? t("collectResult.import.labelWithCount", { count })
      : t("collectResult.import.label");

  /** 主按钮文案随两条去向组合变化。 */
  const submitLabel = (): string => {
    if (toSquare && toQueue) return t("collectResult.queue.label");
    if (toSquare) return importLabel(selectedIds.length);
    return t("collectResult.submit.toQueueOnly");
  };

  const submitDisabled =
    disabled || importing || selectedIds.length === 0 || (!toSquare && !toQueue);

  const doSubmit = async () => {
    if (selectedIds.length === 0 || (!toSquare && !toQueue)) return;
    setImporting(true);
    try {
      // 不进岗位广场的条目标为仅入队（queue_only=True）；进广场的保持可见。
      const result = await importCandidateJobs(selectedIds, { queueOnly: !toSquare });
      setLastResult(result);
      const jobIds = (result.results ?? [])
        .filter(
          (item) => (item.outcome === "imported" || item.outcome === "duplicate") && item.job_id,
        )
        .map((item) => item.job_id as number);

      if (toQueue) {
        if (jobIds.length === 0) {
          message.warning(t("collectResult.queue.nothingToQueue"));
          setSelectedIds([]);
          await reload();
          onImported?.(result);
          return;
        }
        const outcome = await bulkEnqueueJobs(jobIds);
        if (toSquare) {
          // 两条都勾：现有「导入并加入投递队列」提示。
          const summary = t("collectResult.queue.success", {
            count: result.imported,
            summary: bulkEnqueueSummary(outcome),
          });
          message.success({
            content: (
              <span>
                {summary}
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  onClick={() => navigate("/apply?tab=queue")}
                >
                  {t("collectResult.queue.successAction")}
                </Button>
              </span>
            ),
            duration: 6,
          });
        } else {
          // 仅入队：新建岗位不进岗位广场，成功提示如实标明。
          const summary = bulkEnqueueSummary(outcome);
          message.success({
            content: (
              <span>
                {t("collectResult.queue.onlyQueueSuccess")}
                {summary ? t("collectResult.queue.onlyQueueSummary", { summary }) : ""}
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  onClick={() => navigate("/apply?tab=queue")}
                >
                  {t("collectResult.queue.successAction")}
                </Button>
              </span>
            ),
            duration: 6,
          });
        }
      } else {
        // 只进岗位广场：现有导入提示。
        if (result.imported > 0) {
          message.success({
            content: (
              <span>
                {t("collectResult.import.success", { count: result.imported })}
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  onClick={() => navigate("/jobs")}
                >
                  {t("collectResult.import.successAction")}
                </Button>
              </span>
            ),
            duration: 6,
          });
        } else {
          message.warning(
            t("collectResult.import.noneAdded", {
              count: result.results.filter(isProblemOutcome).length,
            }),
          );
        }
      }
      setSelectedIds([]);
      await reload();
      onImported?.(result);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("collectResult.import.failed"));
    } finally {
      setImporting(false);
    }
  };

  const columns: TableColumnsType<CandidateJob> = [
    {
      title: t("collectResult.column.title"),
      dataIndex: "title",
      render: (value: string, row) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{value || t("collectResult.row.unknownTitle")}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.company || t("collectResult.row.unknownCompany")}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t("collectResult.column.location"),
      dataIndex: "location",
      width: 140,
      render: (value: string) => value || "—",
    },
    {
      title: t("collectResult.column.salary"),
      dataIndex: "salary",
      width: 130,
      render: (value: string) => value || "—",
    },
    {
      title: t("collectResult.column.source"),
      dataIndex: "source_url",
      width: 90,
      render: (value: string, row) =>
        value ? (
          <Typography.Link href={value} target="_blank" rel="noopener noreferrer">
            <LinkOutlined /> {t("collectResult.action.openSource")}
          </Typography.Link>
        ) : (
          <Tag>{row.source}</Tag>
        ),
    },
  ];

  const problemResults = (lastResult?.results ?? []).filter(isProblemOutcome);

  return (
    <div className="apply-collect-result">
      <Space orientation="vertical" size={8} style={{ width: "100%" }}>
        <Space size={8} wrap>
          <Typography.Text strong>{t("collectResult.title")}</Typography.Text>
          <Typography.Text type="secondary">{t("collectResult.hint")}</Typography.Text>
        </Space>

        {error && <Alert type="error" showIcon title={error} />}

        {lastResult && problemResults.length > 0 && (
          <Alert
            type="warning"
            showIcon
            closable
            onClose={() => setLastResult(null)}
            title={t("collectResult.problem.title", { count: problemResults.length })}
            description={
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {problemResults.map((item) => {
                  // 未知 outcome（后端将来新增的取值）原样显示，不显示成空字符串。
                  const labelKey: MessageKey | undefined = OUTCOME_LABEL_KEYS[item.outcome];
                  return (
                    <li key={item.candidate_id}>
                      <Typography.Text strong>
                        {item.title || `#${item.candidate_id}`}
                      </Typography.Text>
                      {" — "}
                      {labelKey ? t(labelKey) : item.outcome}
                    </li>
                  );
                })}
              </ul>
            }
          />
        )}

        {loading && !data ? (
          <PageSkeleton rows={4} card={false} />
        ) : candidates.length === 0 ? (
          <EmptyState description={t("collectResult.empty")} />
        ) : (
          <>
            <Table
              className="apply-collect-table"
              rowKey="id"
              size="small"
              columns={columns}
              dataSource={candidates}
              // 单批采集上限 200 条，不加翻页会把整个页签塞满（其余主列表的分页排查见
              // deliverables/pagination-audit-2026-10-09.md）。
              pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
              rowSelection={{
                selectedRowKeys: selectedIds,
                onChange: (keys) => setSelectedIds(keys as number[]),
              }}
            />
            <Space size={8} wrap>
              <Checkbox checked={toSquare} onChange={(event) => setToSquare(event.target.checked)}>
                {t("collectResult.toSquare.label")}
              </Checkbox>
              <Checkbox checked={toQueue} onChange={(event) => setToQueue(event.target.checked)}>
                {t("collectResult.toQueue.label")}
              </Checkbox>
              <Button
                type="primary"
                icon={<UploadOutlined />}
                loading={importing}
                disabled={submitDisabled}
                // 显式 aria-label：antd 会把图标名（"upload"）并进无障碍名称，两字中文按钮
                // 还会被自动插入空格（"全 选"）。不写死名称，界面与测试都容易踩到这两个坑。
                aria-label={submitLabel()}
                onClick={() => void doSubmit()}
              >
                {submitLabel()}
              </Button>
              <Button
                aria-label={t("collectResult.action.selectAll")}
                disabled={disabled || importing}
                onClick={() => setSelectedIds(candidates.map((item) => item.id))}
              >
                {t("collectResult.action.selectAll")}
              </Button>
              <Button
                aria-label={t("collectResult.action.clearSelection")}
                disabled={disabled || importing || selectedIds.length === 0}
                onClick={() => setSelectedIds([])}
              >
                {t("collectResult.action.clearSelection")}
              </Button>
              <Typography.Text type="secondary">{t("collectResult.queue.tooltip")}</Typography.Text>
              <Typography.Text type="secondary">{t("collectResult.footnote")}</Typography.Text>
            </Space>
          </>
        )}
      </Space>
    </div>
  );
}
