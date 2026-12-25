// SPDX-License-Identifier: Apache-2.0
/**
 * 双语版本工作区（v2 原生）：一键生成译文、可撤销；预览译文走只读弹窗，固定译法走术语弹窗。
 *
 * 挂载：制作台左栏「双语版本」页签。组件自己发请求（变体 / 翻译 / 采纳 / 术语），失败自己提示。
 * 译文只写目标语言变体，不回写主稿正文与 revision。
 */
import { Alert, Button, Flex, Space, Tag, Typography } from "antd";
import { useMemo, useState } from "react";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useFieldPlacementCatalog } from "../../profile/library/fieldPlacement";
import { buildPairLabels } from "./bilingualPairLabels";
import { bt } from "./i18n";
import type { ResumeDocument } from "../../../types/resumeDocument";
import type { ResumeLayout } from "../../../types";
import type { LanguageCode } from "./bilingualWorkspaceSupport";
import { useBilingualQuickTranslate } from "./useBilingualQuickTranslate";
import VariantOverwriteButton from "./VariantOverwriteButton";
import VariantReadOnlyPreviewDrawer from "./VariantReadOnlyPreviewDrawer";
import GlossaryModal from "./GlossaryModal";

export interface BilingualWorkspaceV2Props {
  resumeId: number;
  /** 当前工作台文档（未保存的也算）：翻译的主稿来源。 */
  document: ResumeDocument;
  layout: ResumeLayout;
  /** 条件写 expected_revision；null = 只读（不能创建/翻译/采纳）。 */
  revision: number | null;
  /** 契约保留：本组件不回写主稿（译文只写变体），不再调用宿主替换主文档。 */
  onAdoptDocument?: (document: ResumeDocument, revision: number) => void;
  /** 工作台正文有未保存改动：生成译文前先保存。 */
  hasUnsavedChanges?: boolean;
  /** 打开设置模型页（宿主注入导航；不传则按钮不提供跳转）。 */
  onOpenSettings?: () => void;
  disabled?: boolean;
  className?: string;
}

function reasonLabel(reason?: "glossary" | "lock"): string {
  return reason === "glossary"
    ? bt("bilingual.candidate.glossaryBlocked")
    : bt("bilingual.candidate.lockBlocked");
}

export default function BilingualWorkspaceV2({
  resumeId,
  document,
  layout,
  revision,
  hasUnsavedChanges = false,
  onOpenSettings,
  disabled = false,
  className,
}: BilingualWorkspaceV2Props) {
  const { catalog } = useFieldPlacementCatalog();
  const readonly = revision === null || disabled;
  const sourceLanguage: LanguageCode = document.language === "en-US" ? "en-US" : "zh-CN";
  const targetLanguage: LanguageCode = sourceLanguage === "zh-CN" ? "en-US" : "zh-CN";
  const labels = useMemo(() => buildPairLabels(catalog), [catalog]);

  const {
    detail,
    busy,
    loaded,
    banner,
    canUndo,
    modelMissing,
    error,
    clearError,
    generate,
    undo,
    afterOverwrite,
  } = useBilingualQuickTranslate({
    resumeId,
    sourceLanguage,
    targetLanguage,
    document,
    labels,
    hasUnsavedChanges,
    revision,
  });

  const [previewOpen, setPreviewOpen] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);

  const targetLabel =
    targetLanguage === "en-US" ? bt("bilingual.variant.en") : bt("bilingual.variant.zh");
  const kept = banner?.kept ?? [];
  const primaryDisabled = readonly || busy || hasUnsavedChanges;

  if (error && !loaded) {
    return <ErrorState description={error} onRetry={() => window.location.reload()} />;
  }
  if (!loaded) {
    return <LoadingBlock tip={bt("bilingual.workspace.loading")} />;
  }

  return (
    <div
      className={["bilingual-workspace", className].filter(Boolean).join(" ")}
      data-bilingual-workspace="1"
    >
      <Flex justify="space-between" align="center" wrap="wrap">
        <Typography.Text strong>{targetLabel}</Typography.Text>
        <Typography.Text type="secondary">
          {detail ? bt("bilingual.variant.statusGenerated") : bt("bilingual.variant.statusPending")}
        </Typography.Text>
      </Flex>

      <Button
        type="primary"
        block
        loading={busy || undefined}
        disabled={primaryDisabled || undefined}
        onClick={() => void generate()}
      >
        {bt("bilingual.workspace.translate")}
      </Button>
      <Typography.Text type="secondary" className="bilingual-toolbar__note">
        {bt("bilingual.workspace.translateHint")}
      </Typography.Text>

      {hasUnsavedChanges && !readonly ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 8 }}
          title={bt("bilingual.workspace.dirtyBlocked")}
        />
      ) : null}
      {modelMissing ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 8 }}
          title={bt("bilingual.workspace.modelMissing")}
          action={
            onOpenSettings ? (
              <Button size="small" onClick={onOpenSettings}>
                {bt("bilingual.workspace.goSettings")}
              </Button>
            ) : null
          }
        />
      ) : null}
      {error ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={clearError}
          style={{ marginTop: 8 }}
          title={error}
        />
      ) : null}

      <Space size={8} wrap style={{ marginTop: 8 }}>
        <Button
          size="small"
          disabled={!detail || readonly || undefined}
          onClick={() => setPreviewOpen(true)}
        >
          {bt("bilingual.v2.openInWorkbench")}
        </Button>
        <Button size="small" disabled={readonly || undefined} onClick={() => setGlossaryOpen(true)}>
          {bt("bilingual.glossary.title")}
        </Button>
        {detail ? (
          <VariantOverwriteButton
            resumeId={resumeId}
            variantId={detail.id}
            disabled={readonly || busy}
            onOverwritten={afterOverwrite}
          />
        ) : null}
      </Space>

      {banner ? (
        <div role="status" style={{ marginTop: 12 }}>
          <Flex justify="space-between" align="center" wrap="wrap">
            <Typography.Text>
              {banner.written > 0
                ? bt("bilingual.workspace.writtenBanner", { count: banner.written })
                : bt("bilingual.workspace.nothingToWrite")}
            </Typography.Text>
            {canUndo ? (
              <Button size="small" type="text" onClick={() => void undo()}>
                {bt("bilingual.workspace.undo")}
              </Button>
            ) : null}
          </Flex>
          {kept.length > 0 ? (
            <div style={{ marginTop: 4 }}>
              <Typography.Text type="secondary">
                {bt("bilingual.workspace.keptBack", { count: kept.length })}
              </Typography.Text>
              <Button size="small" type="text" onClick={() => setShowBlocked((value) => !value)}>
                {bt("bilingual.workspace.viewBlocked")}
              </Button>
              {showBlocked ? (
                <Space direction="vertical" size={4} style={{ marginTop: 4 }}>
                  {kept.map((candidate) => (
                    <Flex key={candidate.path} align="center" gap={8}>
                      <Typography.Text>{candidate.label}</Typography.Text>
                      <Tag>{reasonLabel(candidate.blockedReason)}</Tag>
                    </Flex>
                  ))}
                </Space>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <VariantReadOnlyPreviewDrawer
        open={previewOpen}
        resumeId={resumeId}
        variantId={detail?.id ?? null}
        fallbackLayout={layout}
        onClose={() => setPreviewOpen(false)}
      />
      <GlossaryModal
        open={glossaryOpen}
        sourceLanguage={sourceLanguage}
        targetLanguage={targetLanguage}
        readOnly={readonly}
        onClose={() => setGlossaryOpen(false)}
      />
    </div>
  );
}
