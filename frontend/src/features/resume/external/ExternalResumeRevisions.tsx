// SPDX-License-Identifier: Apache-2.0
/**
 * 详情弹层「历史版本」页签（T12 / R9-6 / R11 / #19）。
 *
 * ## 恢复的语义必须是"再写一条"，不是"回到过去删掉后来"
 *
 * 恢复 = 后端以那条版本的字节再存一份新 `user_file` + 一条 `source=restore` 的版本。
 * 历史本身不改写，所以列表会**变长**（多一条"恢复到第 N 版"）。因为是写操作，先在
 * 对比预览里看清差异，再二次确认；确认框说明"会新增一条版本、历史不消失"。
 *
 * ## 列表排布（#19）
 *
 * - 当前版本单独置顶成一条横幅，不混在历史列表里；
 * - 历史按今天 / 昨天 / 更早分组，行内只留「时间 · 动作来源 · 字数」；
 * - 预览 / 对比 / 恢复收进行内操作（悬停显现、触屏常驻）；
 * - 连续的无变化版本折叠成一行「N 个无变化版本」。
 */
import { Alert, App, Button, Space, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import {
  cleanupExternalResumeRevisions,
  listExternalResumeRevisions,
  restoreExternalResumeRevision,
} from "../../../api/externalResumes";
import type {
  ExternalResumeDetail,
  ExternalResumeRevision,
  ExternalResumeRevisions as RevisionList,
} from "../../../api/externalResumes";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { formatBytes, formatDateTime } from "../../../utils/format";
import { groupRevisionsByDate, foldUnchangedRuns } from "./revisionGroups";
import { pickFirstUploaded } from "./revisionLabels";
import { RevisionRow } from "./RevisionRow";
import "./externalPreview.css";
import "./externalRevisionDiff.css";

export interface ExternalResumeRevisionsProps {
  resumeId: number;
  /** 当前详情：预览某一版时要借它的文件名与格式判断怎么渲染。 */
  record: ExternalResumeDetail;
  /** 外部变更信号（如 `record.file_id`）：编辑后新版本要立刻出现在首位并标「当前」。 */
  refreshKey?: string | number;
  /** 恢复成功：外层用返回的详情替换当前记录（`file_id` 变了）。 */
  onRestored: (next: ExternalResumeDetail) => void;
  /**
   * 选中某一版（T12）：外层据此把「原件」页签的预览与「文本」页签的内容都切到这一版，
   * 并在详情顶部出一条"正在看历史版本"的提示。不传时只是本页签内的预览。
   */
  onViewVersion?: (revision: ExternalResumeRevision) => void;
  /** 从外部指定要展开的那一版（深链 / 恢复后保持定位）。 */
  initialRevisionId?: number;
}

/** 行下展开的那块面板：一次只开一个，两种形态（原件预览 / 正文对比）。 */
type OpenPane = { kind: "preview" | "compare"; id: number } | null;

/** 行内只显示时分：日期由上方的日期色带承担。 */
function formatTimeOnly(iso: string | undefined): string {
  if (!iso) return "-";
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const date = new Date(hasTimezone ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ExternalResumeRevisions({
  resumeId,
  record,
  refreshKey,
  onRestored,
  onViewVersion,
  initialRevisionId,
}: ExternalResumeRevisionsProps) {
  useLocale();
  const [revisions, setRevisions] = useState<RevisionList | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [restored, setRestored] = useState(false);
  const [pane, setPane] = useState<OpenPane>(
    initialRevisionId === undefined ? null : { kind: "preview", id: initialRevisionId },
  );
  const [refreshToken, setRefreshToken] = useState(0);
  // #36：手动清理旧版本——勾选可删的历史版本，二次确认后只删版本行。
  const [cleanupMode, setCleanupMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(new Set());
  const [cleaning, setCleaning] = useState(false);
  const { message, modal } = App.useApp();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void listExternalResumeRevisions(resumeId)
      .then((next) => {
        if (cancelled) return;
        setRevisions(next);
        setError("");
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setRevisions(null);
        setError(caught instanceof Error ? caught.message : t("externalEdit.revisions.failed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `refreshKey` 必须在依赖里：编辑/恢复只改 record.file_id，面板又不会重新挂载。
  }, [resumeId, refreshKey, refreshToken]);

  const restore = useCallback(
    async (revision: ExternalResumeRevision) => {
      setRestoringId(revision.id);
      setActionError("");
      setRestored(false);
      try {
        const result = await restoreExternalResumeRevision(resumeId, revision.id);
        onRestored(result.resume);
        setRestored(true);
        setRefreshToken((value) => value + 1);
      } catch (caught: unknown) {
        setActionError(
          caught instanceof Error ? caught.message : t("externalEdit.revisions.restoreFailed"),
        );
      } finally {
        setRestoringId(null);
      }
    },
    [resumeId, onRestored],
  );

  const toggleRevision = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const enterCleanup = useCallback(() => {
    setSelectedIds(new Set());
    setCleanupMode(true);
  }, []);

  const exitCleanup = useCallback(() => {
    setSelectedIds(new Set());
    setCleanupMode(false);
  }, []);

  const confirmCleanup = () => {
    const ids = [...selectedIds];
    modal.confirm({
      title: t("externalEdit.revisions.cleanupConfirmTitle"),
      content: t("externalEdit.revisions.cleanupConfirmBody", { count: ids.length }),
      okText: t("externalEdit.revisions.cleanupOk"),
      cancelText: t("externalEdit.revisions.confirmCancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        setCleaning(true);
        setActionError("");
        try {
          await cleanupExternalResumeRevisions(resumeId, ids);
          message.success(t("externalEdit.revisions.cleanupDone", { count: ids.length }));
          exitCleanup();
          setRefreshToken((value) => value + 1);
        } catch (caught) {
          setActionError(
            caught instanceof Error ? caught.message : t("externalEdit.revisions.cleanupFailed"),
          );
          throw caught;
        } finally {
          setCleaning(false);
        }
      },
    });
  };

  if (loading && revisions === null)
    return <LoadingBlock tip={t("externalEdit.revisions.loading")} />;
  if (error) {
    return (
      <ErrorState
        description={error}
        onRetry={() => setRefreshToken((value) => value + 1)}
        retryLabel={t("common.retry")}
      />
    );
  }
  if (revisions === null || revisions.items.length === 0) {
    return (
      <Alert
        data-testid="external-revisions-empty"
        type="info"
        showIcon
        title={t("externalEdit.revisions.empty")}
      />
    );
  }

  /** 横幅上的当前版本：后端按 `file_id` 判 `current`；列表新在前，取第一条即可。 */
  const currentItem = revisions.items.find((item) => item.current) ?? revisions.items[0];
  const history = revisions.items.filter((item) => item.id !== currentItem.id);
  const groups = groupRevisionsByDate(history);
  const deletableCount = revisions.items.filter((item) => item.deletable !== false).length;

  /**
   * 「恢复初版」目标：复用 `pickFirstUploaded` 从尾部找 `source=upload`，
   * 不按 `created_at` 取最早一条；最初那份被清理（回落到最早可用版）时按钮禁用。
   */
  const initialPick = pickFirstUploaded(revisions.items);
  const initialRevision = initialPick.revision;
  const initialMissing = initialRevision === null || initialPick.fellBack;
  const initialIsCurrent =
    initialRevision !== null && initialRevision.file_id === record.file_id;
  const initialDisabled =
    initialMissing || initialIsCurrent || restoringId !== null || cleaning;
  const initialTitle = initialMissing
    ? t("externalEdit.revisions.restoreInitialMissing")
    : initialIsCurrent
      ? t("externalEdit.revisions.restoreInitialCurrent")
      : undefined;

  const confirmRestoreInitial = () => {
    if (!initialRevision || initialPick.fellBack) return;
    modal.confirm({
      title: t("externalEdit.revisions.restoreInitialConfirmTitle"),
      content: t("externalEdit.revisions.restoreInitialConfirmBody"),
      okText: t("externalEdit.revisions.restoreInitialOk"),
      cancelText: t("externalEdit.revisions.confirmCancel"),
      onOk: async () => {
        await restore(initialRevision);
      },
    });
  };

  /** 清理模式下不折叠：每个旧版都要能单独勾选，折叠行会把可勾选项藏起来。 */
  const runsFor = (items: ExternalResumeRevision[]) =>
    cleanupMode
      ? items.map((revision) => ({ kind: "single" as const, revisions: [revision] }))
      : foldUnchangedRuns(items);

  /** 打开行下面板：一次只开一个；点同一行的同一个按钮 = 收起。 */
  const togglePane = (kind: "preview" | "compare", id: number) => {
    setPane((current) => (current?.kind === kind && current.id === id ? null : { kind, id }));
  };

  /**
   * 「预览」同时通知外层把「原件 / 文本」两个页签切到这一版（T12）。
   * 不通知的话，"预览"只是本页签里的一小块，"内容"仍停在当前版本上。
   */
  const openPreview = (revision: ExternalResumeRevision) => {
    togglePane("preview", revision.id);
    onViewVersion?.(revision);
  };

  const restoreRequest = (revision: ExternalResumeRevision) => {
    // 先展开这一版与当前版本的 diff 预览，确认按钮在预览面板里。
    togglePane("compare", revision.id);
  };

  return (
    <Space
      orientation="vertical"
      size={8}
      style={{ width: "100%" }}
      data-testid="external-revisions"
    >
      {restored ? (
        <Alert
          data-testid="external-restored"
          type="success"
          showIcon
          title={t("externalEdit.revisions.restored")}
        />
      ) : null}
      {actionError ? (
        <Alert
          data-testid="external-restore-error"
          type="error"
          showIcon
          title={t("externalEdit.revisions.restoreFailed")}
          description={actionError}
        />
      ) : null}

      {/* section 头：标题 + 汇总在左，清理入口在右。 */}
      <div className="rf-ext-revision-head">
        <Space size={8} wrap align="center">
          <Typography.Text strong>{t("externalEdit.tab.revisions")}</Typography.Text>
          <Typography.Text type="secondary" data-testid="external-revisions-summary">
            {t("externalEdit.revisions.summary", {
              count: revisions.total,
              size: formatBytes(revisions.total_bytes ?? 0),
            })}
          </Typography.Text>
        </Space>
        {cleanupMode ? (
          <Space size={8}>
            <Typography.Text type="secondary">
              {t("externalEdit.revisions.cleanupSelected", { count: selectedIds.size })}
            </Typography.Text>
            <Button onClick={exitCleanup} disabled={cleaning}>
              {t("externalEdit.revisions.confirmCancel")}
            </Button>
            <Button
              danger
              type="primary"
              loading={cleaning}
              disabled={selectedIds.size === 0}
              onClick={confirmCleanup}
              data-testid="external-cleanup-confirm"
            >
              {t("externalEdit.revisions.cleanupOk")}
            </Button>
          </Space>
        ) : (
          <Space size={8}>
            <Button
              data-testid="external-restore-initial"
              disabled={initialDisabled}
              title={initialTitle}
              onClick={confirmRestoreInitial}
            >
              {t("externalEdit.revisions.restoreInitial")}
            </Button>
            {deletableCount > 0 ? (
              <Button onClick={enterCleanup} data-testid="external-cleanup-enter">
                {t("externalEdit.revisions.cleanup")}
              </Button>
            ) : null}
          </Space>
        )}
      </div>

      {/* 当前版本：独立卡片，不混在历史列表里。 */}
      <div className="rf-ext-current-card" data-testid="external-revision-current">
        <Space size={8} wrap align="center">
          <Tag color="blue">{t("externalEdit.revisions.current")}</Tag>
          <Typography.Text strong>{formatDateTime(currentItem.created_at)}</Typography.Text>
          <Typography.Text type="secondary">
            {t("externalEdit.revisions.chars", { count: currentItem.text_chars })}
          </Typography.Text>
        </Space>
        <Typography.Text type="secondary" className="rf-ext-current-card-status">
          {t("externalEdit.revisions.currentActive")}
        </Typography.Text>
      </div>

      {/* 历史版本：单一容器内按日期色带分组。 */}
      <div className="rf-ext-revision-list">
        {groups.map((group) => (
          <div key={group.key} className="rf-ext-revision-group">
            <div className="rf-ext-revision-day">
              <Typography.Text className="rf-ext-revision-day-label">
                {group.dateLabel ? `${t(group.labelKey)} · ${group.dateLabel}` : t(group.labelKey)}
              </Typography.Text>
              <Typography.Text type="secondary" className="rf-ext-revision-day-count">
                {t("externalEdit.revisions.groupCount", { count: group.items.length })}
              </Typography.Text>
            </div>
            {runsFor(group.items).map((run) =>
              run.kind === "fold" ? (
                <div
                  key={`fold-${run.revisions[0].id}`}
                  className="rf-ext-revision-fold"
                  data-testid={`external-revision-fold-${run.revisions[0].id}`}
                >
                  <Typography.Text type="secondary">
                    {t("externalEdit.revisions.unchangedRun", {
                      count: run.revisions.length,
                      from: formatTimeOnly(run.revisions[0].created_at),
                      to: formatTimeOnly(run.revisions[run.revisions.length - 1].created_at),
                    })}
                  </Typography.Text>
                </div>
              ) : (
                <RevisionRow
                  key={run.revisions[0].id}
                  revision={run.revisions[0]}
                  resumeId={resumeId}
                  record={record}
                  restoring={restoringId === run.revisions[0].id}
                  pane={
                    pane?.kind === "preview" && pane.id === run.revisions[0].id
                      ? "preview"
                      : pane?.kind === "compare" && pane.id === run.revisions[0].id
                        ? "compare"
                        : null
                  }
                  onPreview={() => openPreview(run.revisions[0])}
                  onCompare={() => togglePane("compare", run.revisions[0].id)}
                  onRestoreRequest={() => restoreRequest(run.revisions[0])}
                  onRestoreConfirm={() => void restore(run.revisions[0])}
                  selectable={cleanupMode}
                  checked={selectedIds.has(run.revisions[0].id)}
                  onToggle={() => toggleRevision(run.revisions[0].id)}
                />
              ),
            )}
          </div>
        ))}
      </div>

      <Typography.Text type="secondary" className="rf-ext-revision-footnote">
        {t("externalEdit.revisions.previewHint")}
      </Typography.Text>
    </Space>
  );
}

export default ExternalResumeRevisions;
