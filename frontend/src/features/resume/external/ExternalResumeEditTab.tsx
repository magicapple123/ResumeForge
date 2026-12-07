// SPDX-License-Identifier: Apache-2.0
/**
 * 详情弹层「编辑」页签（R9-5 / R11）：取块 → 左栏选段 → 右栏改字 → 应用 → 出成功条。
 *
 * ## 版面：左清单 / 右表单，PDF 只在「原件」页
 *
 * 旧版左栏是"PDF 上盖热区"，字小、还被色块压住。现在左栏是段落清单（序号 / 摘要 /
 * 页内位置 / 标题·正文·锁定），右栏是灰底原文 + 新文输入；PDF 画布只留在「原件」页签。
 *
 * ## 为什么"刷新"是从服务端重取，而不是前端合成预览
 *
 * 前端合成 = 第二套排版（断行、字距、行距、字体替换各写一遍），与后端产物必然不一致，
 * 用户看到的和下载到的就是两份东西。应用后重新拉 `blocks`（几何可能变了），并让外层
 * 记录换成服务端返回的 `resume`（`file_id` 变了 → 原件页的 URL 跟着变）。
 *
 * ## 成功条（R11）
 *
 * 「改完看不到结果」的原因是：改完之后没有任何入口指向新版本。所以应用成功后在右栏下方
 * 出一条成功条：版本号 + 字数 + 两个入口（查看修改后的原件 / 查看文本），两个入口都
 * 由外层切页签，进去看到的就是刚存下的那一版。
 *
 * ## 能力探测失败怎么办
 *
 * 422 = 这份文件不能在线编辑（扫描件 / 转曲 / 加密 / 表单 / 旋转页）。这时不装作能改：
 * 把后端给的原因原样展示，并给「下载原件」+"用本地工具改完再上传"的引导。
 */
import { DownloadOutlined } from "@ant-design/icons";
import { Alert, Button, Space, Typography } from "antd";
import { useEffect, useState } from "react";
import { ApiError } from "../../../api/client";
import {
  editExternalResumeBlock,
  externalResumeFileUrl,
  getExternalResumeBlocks,
  listExternalResumeRevisions,
} from "../../../api/externalResumes";
import type {
  ExternalResumeBlock,
  ExternalResumeBlocks,
  ExternalResumeDetail,
} from "../../../api/externalResumes";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { ExternalBlockPreview } from "./ExternalBlockPreview";
import { ExternalResumeEditor } from "./ExternalResumeEditor";
import { ExternalResumeEditorPanel } from "./ExternalResumeEditorPanel";
import { matchBlockByFragment } from "./blockGeometry";
import "./externalPreview.css";
import "./externalEditLayout.css";

export interface ExternalResumeEditTabProps {
  resumeId: number;
  /** 当前详情：`file_id` 一变（= 又存了一版），预览与字节都要跟着换。 */
  record: ExternalResumeDetail;
  /** 这次改字产生了新版本：外层用它替换详情（不动别的 tab 的状态）。 */
  onRecordChange: (next: ExternalResumeDetail) => void;
  /** 成功条上的两个入口：切到「原件」/「文本」页签并看到新内容（由外层实现）。 */
  onGotoTab?: (tab: "original" | "text" | "revisions") => void;
  /**
   * 建议页签点「去修改」带来的原文片段：块清单到手后定位到对应块、选中并滚到可视区。
   * 定位不到不瞎选中（`matchBlockByFragment` 返回 `null`）。
   */
  locateFragment?: string;
  /**
   * 当前是否在「看某一版历史版本」（外层传 `viewing?.revisionId`）。
   *
   * 编辑永远作用在**当前版本**上（块清单也来自当前文件），所以这里只给一条提示，
   * 不让用户把"我改的是那一版"当成本来就成立的事。
   */
  viewingRevision?: number;
  /**
   * 历史版本实验开关是否开启（Q4-C）。关闭时隐藏跳转到「历史版本」的动作按钮，
   * 不删除任何版本数据；告警正文照常提示。
   */
  revisionsEnabled?: boolean;
}

/** 成功条里的那点信息：第几版（拿不到时留空）+ 当前总字数 + 这次顺带发生了什么。 */
interface ApplySuccess {
  version: number | null;
  chars: number;
  warnings: string[];
}

/** 加载失败要分三种：不支持（422）、原件文件没了（404）、临时读不到（其它状态 / 网络）。 */
interface LoadFailure {
  message: string;
  status: number | undefined;
}

type LoadFailureKind = "unsupported" | "missing" | "transient";

function failureKindOf(status: number | undefined): LoadFailureKind {
  if (status === 422) return "unsupported";
  if (status === 404) return "missing";
  return "transient";
}

/** 标题文案：三种失败各一句，不共用一句"没能读到"。 */
function failureTitleKey(kind: LoadFailureKind): MessageKey {
  if (kind === "unsupported") return "externalEdit.unsupported.title";
  if (kind === "missing") return "externalEdit.blocksMissingTitle";
  return "externalEdit.blocksFailed";
}

/** 下方说明：只有 `transient` 才允许说"原件不受影响"。 */
function failureHintKey(kind: LoadFailureKind): MessageKey {
  if (kind === "unsupported") return "externalEdit.unsupported.hint";
  if (kind === "missing") return "externalEdit.blocksMissingHint";
  return "externalEdit.blocksFailedHint";
}

/** 块的读法（与左栏清单同一口径）。 */
function labelOf(blocks: readonly ExternalResumeBlock[], block: ExternalResumeBlock): string {
  const index = blocks.indexOf(block);
  return block.page > 0
    ? t("externalEdit.block.label", { page: block.page, index: index + 1 })
    : t("externalEdit.block.labelNoPage", { index: index + 1 });
}

export function ExternalResumeEditTab({
  resumeId,
  record,
  onRecordChange,
  onGotoTab,
  locateFragment,
  viewingRevision,
  revisionsEnabled = true,
}: ExternalResumeEditTabProps) {
  useLocale();
  const [blocks, setBlocks] = useState<ExternalResumeBlocks | null>(null);
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [success, setSuccess] = useState<ApplySuccess | null>(null);
  /** 上一次改字**超时**（不是明确失败）：后端可能已经写成了新版本（#13）。 */
  const [timedOut, setTimedOut] = useState(false);
  /** 每次「重试」+1：只服务于加载失败后的重取。改字成功后**不再**靠它刷新。 */
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void getExternalResumeBlocks(resumeId)
      .then((next) => {
        if (cancelled) return;
        setBlocks(next);
        setFailure(null);
        // 建议跳转：片段定位到哪块就选中哪块；定位不到则回落到"旧选中有效则保留"。
        const matched = locateFragment ? matchBlockByFragment(next.blocks, locateFragment) : null;
        setSelectedId((current) => {
          if (matched !== null) return matched.block_id;
          // 新版本可能改了段落顺序 / 数量：旧选中不在清单里就清空，右栏不残留上一版的文字。
          return current !== null && next.blocks.some((block) => block.block_id === current)
            ? current
            : null;
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setBlocks(null);
        setFailure({
          message: error instanceof Error ? error.message : t("externalEdit.blocksFailed"),
          status: error instanceof ApiError ? error.status : undefined,
        });
      });
    return () => {
      cancelled = true;
    };
    // `record.file_id` 必须在依赖里：编辑 / 恢复只换详情（`file_id` 变），本页签不会被
    // 重新挂载。少了它，恢复旧版后左栏还是上一版（甚至已不存在）的块清单。
    // `locateFragment`：建议页签跳转后改片段定位。
  }, [resumeId, record.file_id, refreshToken, locateFragment]);

  // 选中块（含建议定位选中）后滚到可视区：列表在左栏，选中项不能落在折叠的滚动区外。
  useEffect(() => {
    if (selectedId === null) return;
    const element = document.querySelector(`[data-testid="external-block-${selectedId}"]`);
    // `scrollIntoView` 在 jsdom 里不存在（单测环境没有布局），先探一下再做——与
    // `ExternalBlockPreview.tsx` 同一个口径；任何缺少布局引擎的宿主都会走到这里。
    if (element === null || typeof element.scrollIntoView !== "function") return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedId]);

  /** 应用一次改字。`shiftBelow` 只在用户在溢出确认里选「下移并保存」时非 0。 */
  const apply = async (block: ExternalResumeBlock, text: string, shiftBelow = 0): Promise<void> => {
    setSubmitting(true);
    setApplyError("");
    setTimedOut(false);
    try {
      const result = await editExternalResumeBlock(resumeId, {
        block_id: block.block_id,
        text,
        shift_below: shiftBelow,
      });
      // 不再保留"编辑结果"态：刷新后的 `block.text` 已是新文字，缩放 / 下移的说明
      // 改由成功条展示（`warnings`），避免历史提示跟当前输入状态混在一起（#11）。
      onRecordChange(result.resume);
      // 不在这里 bump `refreshToken`：`record.file_id` 一变就会重取 blocks（见上面的依赖）。
      // 两处都触发会多打一次 `/blocks`，而且第二次回来时选中状态已经被清过一轮。
      // 先出条（版本号未知就先不写第几版），拿到版本总数后再补上「第 N 版」。
      setSuccess({ version: null, chars: result.resume.text_chars, warnings: result.warnings });
      void listExternalResumeRevisions(resumeId)
        .then((list) => {
          setSuccess((current) =>
            current === null ? current : { ...current, version: list.total },
          );
        })
        .catch(() => {
          // 版本号只是锦上添花：拿不到就沿用「已生成新版本」那句，不影响去哪看结果。
        });
    } catch (error: unknown) {
      const isTimeout = error instanceof ApiError && error.code === "timeout";
      setApplyError(error instanceof Error ? error.message : t("externalEdit.applyFailed"));
      if (isTimeout) {
        // 超时 ≠ 失败：后端可能已经写完，只是响应没回来。必须重读块清单与历史版本，
        // 不能停在"界面说失败、数据已变"（2026-11-28 的事故就是这个形态）。
        setTimedOut(true);
        setRefreshToken((value) => value + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  // 加载态由数据本身表达：既没有块、也没有失败原因 = 第一次请求还在飞。
  // 不在 effect 里同步 `setLoading(true)`（那会触发级联渲染，eslint 的
  // `set-state-in-effect` 会红）；重试时旧失败原因还在，失败提示持续可见。
  const loading = blocks === null && failure === null;
  const fileUrl = `${externalResumeFileUrl(record.id)}?v=${record.file_id}`;

  if (loading) return <LoadingBlock tip={t("externalEdit.blocksLoading")} />;

  if (failure !== null) {
    const kind = failureKindOf(failure.status);
    return (
      <Space
        orientation="vertical"
        size={12}
        style={{ width: "100%" }}
        data-testid="external-edit-failed"
      >
        <Alert
          data-testid={`external-edit-failure-${kind}`}
          type={kind === "unsupported" ? "warning" : "error"}
          showIcon
          title={t(failureTitleKey(kind))}
          description={failure.message}
          action={
            // 原件已不在本机时，「下载原件」也会 404：不给一个必然失败的按钮。
            kind === "missing" ? null : (
              <Button
                size="small"
                icon={<DownloadOutlined />}
                href={fileUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t("externalEdit.download")}
              </Button>
            )
          }
        />
        <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
          {t(failureHintKey(kind))}
        </Typography.Paragraph>
        {kind === "transient" ? (
          <Button
            size="small"
            data-testid="external-retry"
            onClick={() => setRefreshToken((value) => value + 1)}
          >
            {t("common.retry")}
          </Button>
        ) : null}
      </Space>
    );
  }

  if (blocks === null) return <ErrorState description={t("externalEdit.blocksFailed")} />;

  const selected = blocks.blocks.find((block) => block.block_id === selectedId) ?? null;

  return (
    <div className="rf-ext-edit">
      {/* 第一栏：选中那一段所在的页（只读、不可点，选块仍只在清单里进行）。 */}
      <div className="rf-ext-edit-origin" data-testid="external-edit-origin">
        <Typography.Text strong className="rf-ext-edit-origin-title">
          {t("externalEdit.blockPreview.title")}
        </Typography.Text>
        <div className="rf-ext-edit-origin-body">
          <ExternalBlockPreview
            record={record}
            block={selected}
            pageWidth={blocks.page_width}
            pageHeight={blocks.page_height}
          />
        </div>
      </div>
      <div className="rf-ext-edit-blocks">
        {locateFragment !== undefined &&
        selected === null &&
        blocks.blocks.length > 0 &&
        matchBlockByFragment(blocks.blocks, locateFragment) === null ? (
          <Alert
            data-testid="external-locate-failed"
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title={t("externalEdit.suggestions.locateFailed")}
          />
        ) : null}
        {blocks.warnings.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title={t("externalEdit.blockWarnings")}
            description={blocks.warnings.join(" ")}
          />
        ) : null}
        {blocks.health !== undefined && blocks.health !== null && blocks.health.ok === false ? (
          <Alert
            data-testid="external-health-damaged"
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title={t("externalEdit.health.damagedTitle")}
            description={t("externalEdit.health.damagedHint")}
            action={
              revisionsEnabled ? (
                <Button size="small" onClick={() => onGotoTab?.("revisions")}>
                  {t("externalEdit.health.restore")}
                </Button>
              ) : undefined
            }
          />
        ) : null}
        <ExternalResumeEditor
          blocks={blocks}
          selectedId={selectedId}
          onSelect={(blockId) => {
            setSelectedId(blockId);
            setApplyError("");
          }}
        />
      </div>
      <div className="rf-ext-edit-panel">
        {timedOut ? (
          <Alert
            data-testid="external-edit-timeout"
            type="warning"
            showIcon
            style={{ marginBottom: 8 }}
            title={t("externalEdit.timeout.title")}
            description={t("externalEdit.timeout.hint")}
            action={
              revisionsEnabled ? (
                <Button size="small" onClick={() => onGotoTab?.("revisions")}>
                  {t("externalEdit.timeout.openHistory")}
                </Button>
              ) : undefined
            }
          />
        ) : null}
        {viewingRevision === undefined ? null : (
          <Alert
            data-testid="external-edit-current-version-hint"
            type="info"
            showIcon
            style={{ marginBottom: 8 }}
            title={t("externalEdit.editCurrentVersionHint")}
          />
        )}
        {/* 表单自己滚，成功条钉在右下角：改完"怎么去看结果"永远看得见（R11）。 */}
        <div className="rf-ext-edit-form">
          <ExternalResumeEditorPanel
            // 换块 / 换版本（`file_id` 变）都要重建：初值必须是**这一版**的原文。
            key={`${selectedId ?? "none"}-${record.file_id}`}
            resumeId={resumeId}
            block={selected}
            blockLabel={selected === null ? "" : labelOf(blocks.blocks, selected)}
            budgetEnabled={blocks.kind === "pdf"}
            submitting={submitting}
            error={applyError}
            onApply={(text, shiftBelow = 0) => {
              if (selected !== null) void apply(selected, text, shiftBelow);
            }}
          />
        </div>
        {success === null ? null : (
          <div className="rf-ext-success" data-testid="external-apply-success">
            <Typography.Text strong>
              {success.version === null
                ? t("externalEdit.success.titleNoVersion", { chars: success.chars })
                : t("externalEdit.success.title", {
                    version: success.version,
                    chars: success.chars,
                  })}
            </Typography.Text>
            <Typography.Text type="secondary">{t("externalEdit.success.hint")}</Typography.Text>
            {success.warnings.length > 0 ? (
              <Typography.Text type="secondary" data-testid="external-success-warnings">
                {success.warnings.join(" ")}
              </Typography.Text>
            ) : null}
            <Space size={8} wrap>
              <Button
                size="small"
                data-testid="external-success-original"
                onClick={() => onGotoTab?.("original")}
              >
                {t("externalEdit.success.viewOriginal")}
              </Button>
              <Button
                size="small"
                data-testid="external-success-text"
                onClick={() => onGotoTab?.("text")}
              >
                {t("externalEdit.success.viewText")}
              </Button>
            </Space>
          </div>
        )}
      </div>
    </div>
  );
}

export default ExternalResumeEditTab;
