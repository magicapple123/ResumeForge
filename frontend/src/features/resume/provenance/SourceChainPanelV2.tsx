// SPDX-License-Identifier: Apache-2.0
/**
 * 来源核对页签（v2 制作台左栏）：跟随中栏选中，展示唯一状态卡与锁定保护。
 * 关联、手动来源、更新写回与锁定保护复用既有 provenance API；不展示内部路径/指纹/修订。
 */
import { Alert, Space } from "antd";
import type { SelectProps } from "antd";
import { useMemo } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { pt } from "./i18n";
import { fieldCatalogLabelResolver } from "../document/fieldCatalog";
import { useFieldPlacementCatalog } from "../../profile/library/fieldPlacement";
import { sourceKindKey } from "./helpers";
import {
  groupSelectionOptions,
  sectionMessageKey,
  selectionKey,
  selectionOptions,
} from "./panelSelection";
import type { ResumeDocument } from "../../../types/resumeDocument";
import { useLocale } from "../../../i18n/i18nContext";
import { useToast } from "../../../hooks/useToast";
import SourceLinkModal from "./SourceLinkModal";
import SourceAdoptModal from "./SourceAdoptModal";
import FactLockPanel from "./FactLockPanel";
import FactLockToggle from "./FactLockToggle";
import UnresolvedLinksCard from "./UnresolvedLinksCard";
import type { LinkTargetInput } from "./linkInput";
import { useFactLocks } from "./useFactLocks";
import { textAtIdentity, textAtPath } from "./sourceChainText";
import { useSourceChainData } from "./useSourceChainData";
import { useSourceLinkActions } from "./useSourceLinkActions";
import { SourceCoverageHeader, SourceSelectionSection, SourceStateCard } from "./SourceChainParts";

interface Props {
  resumeId: number;
  resumeTitle?: string;
  document: ResumeDocument;
  revision: number | null;
  selectedPath?: string | null;
  onApplyDocument?: (document: ResumeDocument) => void;
  onAdoptDocument?: (document: ResumeDocument, revision: number) => void;
  disabled?: boolean;
  hasUnsavedChanges?: boolean;
  onAdoptFlowChange?: (active: boolean) => void;
}

export default function SourceChainPanelV2({
  resumeId,
  resumeTitle = "",
  document,
  revision,
  selectedPath = null,
  onAdoptDocument,
  disabled = false,
  hasUnsavedChanges = false,
  onAdoptFlowChange,
}: Props) {
  useLocale();
  const toast = useToast();
  const { catalog: fieldCatalog } = useFieldPlacementCatalog();
  const resolveFieldLabel = useMemo(() => fieldCatalogLabelResolver(fieldCatalog), [fieldCatalog]);
  const { data, loading, error, reloadKey, reload, selectedKey, handleSelect } = useSourceChainData(
    { resumeId, revision, disabled, selectedPath },
  );
  const { locks, locksLoading, lockSaving, lockError, handleCreateLock, handleDeleteLock } =
    useFactLocks({ resumeId, disabled, revision, reloadKey });

  const selectedObject = useMemo(
    () => data?.objects.find((object) => selectionKey(object) === selectedKey) ?? null,
    [data, selectedKey],
  );
  const selectedLink = selectedObject?.link ?? null;
  const selectedSource = selectedLink
    ? (data?.sources.find((source) => source.id === selectedLink.source_id) ?? null)
    : null;
  const { object_id, point_id, path, field } = selectedObject ?? {};
  const target = selectedObject
    ? ({ object_id, point_id, path, field } satisfies LinkTargetInput)
    : null;
  const currentText = selectedObject
    ? textAtIdentity(document, selectedObject.object_id, selectedObject.point_id) ||
      textAtPath(document, selectedObject.path)
    : "";
  const targetDisplayLabel = selectedObject
    ? Array.from(
        new Set(
          [pt(sectionMessageKey(selectedObject.field)), selectedObject.label].filter(Boolean),
        ),
      ).join(" · ")
    : "";
  const {
    linkOpen,
    initialSourceId,
    adoptEntry,
    closeLinkModal,
    openLinkModal,
    handleUnlink,
    handleDeleteUnresolved,
    handleRelinkUnresolved,
    handleLinked,
    handleRelink,
    closeAdopt,
    handleAdopted,
  } = useSourceLinkActions({
    resumeId,
    resumeTitle,
    hasUnsavedChanges,
    selectedObject,
    sources: data?.sources ?? [],
    reload,
    toast,
    onAdoptDocument,
    onAdoptFlowChange,
  });

  const selectOptions: SelectProps["options"] = groupSelectionOptions(
    selectionOptions(data, resolveFieldLabel),
  ).map((group) => ({
    label: pt(sectionMessageKey(group.section)),
    options: group.options.map((option) => ({
      value: option.value,
      label: option.field
        ? pt("provenance.option", { label: option.label, field: option.field })
        : option.label,
    })),
  }));

  if (!resumeId || disabled) {
    return <EmptyState inline description={pt("provenance.panel.hint")} />;
  }
  if (loading) return <LoadingBlock tip={pt("provenance.panel.title")} />;
  if (error) return <ErrorState description={error} onRetry={reload} />;
  if (!data) return null;
  if (
    data.sources.length === 0 &&
    data.objects.length === 0 &&
    (data.unresolved_links ?? []).length === 0
  ) {
    return <EmptyState inline description={pt("provenance.chain.empty")} />;
  }

  const stale = Boolean(selectedLink && selectedLink.status === "stale");
  const state = selectedLink ? (stale ? "stale" : "linked") : "unlinked";
  // 锁定保护单开关：并入状态行右侧；工作台未保存时禁用并提示先保存。
  const lockToggle = selectedObject ? (
    <FactLockToggle
      locks={locks}
      selection={target ? { ...target, label: currentText } : undefined}
      currentText={currentText}
      saving={lockSaving}
      disabled={hasUnsavedChanges}
      onCreate={(payload) => void handleCreateLock(payload)}
      onDelete={(lock) => void handleDeleteLock(lock)}
    />
  ) : null;

  return (
    <div data-source-chain-v2="1">
      <Space orientation="vertical" size={8} style={{ width: "100%" }}>
        <SourceCoverageHeader
          linked={data.coverage.linked}
          total={data.coverage.total}
          onRefresh={reload}
        />
        <SourceSelectionSection
          value={selectedKey}
          options={selectOptions}
          hasSelection={Boolean(selectedObject)}
          onChange={handleSelect}
        />
        <UnresolvedLinksCard
          items={data.unresolved_links ?? []}
          canRelink={Boolean(selectedObject)}
          onDelete={(item) => void handleDeleteUnresolved(item)}
          onRelink={handleRelinkUnresolved}
          disabled={hasUnsavedChanges || undefined}
        />
        {selectedObject ? (
          <SourceStateCard
            state={state}
            dirty={hasUnsavedChanges}
            sourceTitle={selectedSource?.title || "-"}
            sourceKind={pt(sourceKindKey(selectedSource?.kind || "manual"))}
            lockToggle={lockToggle}
            onLink={openLinkModal}
            onRelink={() => handleRelink(selectedLink)}
            onUnlink={() => void handleUnlink(selectedLink!)}
          />
        ) : null}
        {lockError ? <Alert type="error" showIcon title={lockError} /> : null}
        {selectedObject || locks.length > 0 ? (
          <FactLockPanel
            locks={locks}
            showToggle={false}
            dirty={hasUnsavedChanges}
            selection={target ? { ...target, label: currentText } : undefined}
            currentText={currentText}
            loading={locksLoading}
            saving={lockSaving}
            onCreate={(payload) => void handleCreateLock(payload)}
            onDelete={(lock) => void handleDeleteLock(lock)}
          />
        ) : null}
      </Space>
      <SourceLinkModal
        open={linkOpen}
        resumeId={resumeId}
        target={target}
        initialSourceId={initialSourceId}
        targetLabelText={targetDisplayLabel}
        onClose={closeLinkModal}
        onLinked={() => void handleLinked()}
      />
      <SourceAdoptModal
        open={adoptEntry !== null}
        entry={adoptEntry}
        expectedRevision={revision ?? undefined}
        disabled={hasUnsavedChanges || undefined}
        targetDisplayLabel={targetDisplayLabel}
        onCancel={closeAdopt}
        onAdoptedResult={handleAdopted}
      />
    </div>
  );
}
