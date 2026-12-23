// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历详情里的「目标岗位」入口（#16）：单值外键的 chip + 选择弹层。
 *
 * 基数事实：`external_resume.job_id` 是**单个可空外键**（一份简历最多一个岗位），所以
 * 控件形态是 chip / 常驻入口，不是可多选的搜索下拉；弹层里也写明"选择新的会替换当前的"，
 * 消掉"一份简历能挂多个岗位"的误读。
 *
 * - 已关联：Tag 显示岗位名；岗位被删（标题空串）时回落「目标岗位 #id（可能已删除）」，
 *   不留空白 chip；`×` 立即解绑（`job_id: null`），可重新关联。
 * - 未关联：虚线小按钮常驻，点开弹层选择；选择即 PATCH，成功后回传最新详情并关弹层。
 * - 弹层不用 antd `Select`：自绘 `Input` + 选项列表，避开 Select 弹窗宽度 / 空态内边距 /
 *   放大镜后缀三件旧问题。打开时 `reload()` 拉首页 50 条，输入走 hook 内置 300ms 防抖。
 *
 * #9 之后这里是**唯一的**选岗位实现：建议页空态那颗「选择目标岗位」只发一个请求
 * （`autoOpen`），由本组件的 Popover 来选——同一个功能只留一套 UI 与一条写入路径。
 */
import { CloseOutlined } from "@ant-design/icons";
import { Button, Input, Popover, Tag, Typography } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { updateExternalResume } from "../../api/externalResumes";
import type { ExternalResumeDetail } from "../../api/externalResumes";
import { useJobSearchSelect } from "../../hooks/remoteSearchOptions";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface ExternalResumeJobLinkProps {
  record: ExternalResumeDetail;
  /** 写操作成功后回传最新详情；抽屉据此更新缓存并打脏列表。 */
  onRecordChange: (next: ExternalResumeDetail) => void;
  /**
   * #21 / #9：目标岗位弹层是否该自动展开。按**上升沿**生效（`false → true` 展开一次），
   * 不是"整个生命周期只开一次"，所以可以反复请求。
   */
  autoOpen?: boolean;
  /** 自动展开完成后的一次性回调：外层据此清掉 focus 意图。 */
  onAutoOpened?: () => void;
}

export function ExternalResumeJobLink({
  record,
  onRecordChange,
  autoOpen = false,
  onAutoOpened,
}: ExternalResumeJobLinkProps) {
  useLocale();
  const toast = useToast();
  const navigate = useNavigate();
  const jobSelect = useJobSearchSelect();
  const [open, setOpen] = useState(false);
  /** 写请求在飞行中：选择与解绑都禁用，防连点发出两个方向相反的请求。 */
  const [busy, setBusy] = useState(false);
  /**
   * 上一次的 `autoOpen`（**边沿检测**，不是"只开一次"的锁）。
   *
   * 改前用 `autoOpenedRef` 钉死："开过一次就再也不开"。于是第二次请求（#9：关掉弹层后
   * 再点建议页空态的「选择目标岗位」）完全没有反应——标志位还立在 true 上。
   * 现在只看**上升沿**：`false → true` 才展开并回调；回到 false 时把状态记下来，
   * 下一次再变 true 又是一次新的上升沿。父级在 `onAutoOpened` 里把请求清成 false，
   * 所以"点一次 → 开 → 关 → 再点"这条路每次都能打开。
   */
  const lastAutoOpen = useRef(false);
  useEffect(() => {
    if (autoOpen && !lastAutoOpen.current) {
      setOpen(true);
      onAutoOpened?.();
    }
    lastAutoOpen.current = autoOpen;
  }, [autoOpen, onAutoOpened]);

  // 每次打开拉首页候选；挂在 open 状态上而不是 onOpenChange 回调里：弹层开合回调可能连触发，
  // 状态没变 effect 不会重跑，候选只拉一次。reload 闭包随 hook 每次渲染变，用 ref 固定依赖。
  const reloadRef = useRef(jobSelect.reload);
  useEffect(() => {
    reloadRef.current = jobSelect.reload;
  });
  useEffect(() => {
    if (open) void reloadRef.current();
  }, [open]);

  const handleOpenChange = useCallback((next: boolean) => setOpen(next), []);

  const linkJob = useCallback(
    (jobId: number) => {
      setBusy(true);
      void updateExternalResume(record.id, { job_id: jobId })
        .then((updated) => {
          onRecordChange(updated);
          setOpen(false);
        })
        .catch(() => toast.error(t("resumesPage.external.jobLink.failed")))
        .finally(() => setBusy(false));
    },
    [record.id, onRecordChange, toast],
  );

  const unlinkJob = useCallback(() => {
    setBusy(true);
    void updateExternalResume(record.id, { job_id: null })
      .then((updated) => onRecordChange(updated))
      .catch(() => toast.error(t("resumesPage.external.jobLink.failed")))
      .finally(() => setBusy(false));
  }, [record.id, onRecordChange, toast]);

  const title = record.job_title?.trim() ?? "";
  const company = record.job_company?.trim() ?? "";
  const chipLabel = title
    ? company
      ? `${title} · ${company}`
      : title
    : t("resumesPage.external.jobLink.fallbackTitle", { id: record.job_id ?? 0 });

  const trigger =
    record.job_id != null ? (
      <Tag
        className="rf-ext-job-chip"
        data-testid="external-job-chip"
        title={chipLabel}
        closable
        closeIcon={<CloseOutlined />}
        onClose={unlinkJob}
      >
        {chipLabel}
      </Tag>
    ) : (
      <Button
        type="dashed"
        size="small"
        data-testid="external-job-set"
        onClick={() => handleOpenChange(true)}
      >
        {t("resumesPage.external.jobLink.set")}
      </Button>
    );

  return (
    <div className="rf-ext-job-link">
      <Popover
        open={open}
        onOpenChange={handleOpenChange}
        trigger="click"
        placement="bottomLeft"
        styles={{ root: { width: 320, maxWidth: "calc(100vw - 24px)" } }}
        content={
          <div className="rf-ext-job-pop">
            <Typography.Text strong>
              {t("resumesPage.external.jobLink.popoverTitle")}
            </Typography.Text>
            <Typography.Paragraph type="secondary" style={{ margin: "4px 0" }}>
              {t("resumesPage.external.jobLink.popoverHint")}
            </Typography.Paragraph>
            <Typography.Paragraph type="secondary" style={{ margin: "0 0 8px" }}>
              {t("resumesPage.external.jobLink.singleValueHint")}
            </Typography.Paragraph>
            <Input
              autoFocus
              allowClear
              placeholder={t("resumesPage.external.jobLink.searchPlaceholder")}
              onChange={(event) => jobSelect.selectProps.onSearch(event.target.value)}
              onPressEnter={() => {
                const first = jobSelect.options[0];
                if (first && !busy) linkJob(first.value);
              }}
            />
            <div className="rf-ext-job-options" data-testid="external-job-options">
              {jobSelect.options.length === 0 ? (
                <Typography.Text type="secondary">
                  {t("resumesPage.external.jobLink.empty")}
                </Typography.Text>
              ) : (
                jobSelect.options.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busy}
                    className="rf-ext-job-option"
                    title={option.label}
                    onClick={() => linkJob(option.value)}
                  >
                    {option.label}
                  </button>
                ))
              )}
            </div>
            <Button type="link" size="small" onClick={() => navigate("/jobs")}>
              {t("resumesPage.external.jobLink.goJobs")}
            </Button>
          </div>
        }
      >
        {trigger}
      </Popover>
    </div>
  );
}

export default ExternalResumeJobLink;
