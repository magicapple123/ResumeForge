// SPDX-License-Identifier: Apache-2.0
/**
 * 「常用表达」页签（v2 制作台左栏）：列表 + 新建/编辑/删除 + 插入到当前简历（服务端落库）。
 *
 * P0 防丢草稿：宿主把工作台脏标记传进 hasUnsavedChanges，dirty 时插入/收藏全部禁用并
 * 说明原因；中栏右键收藏在宿主入口拦。插入目标只来自 4 个要点板块的可见条目，按
 * selectedPath 跟随，用户下拉改选后记住本次选择、外部选中变化时恢复跟随。
 */
import { useEffect, useMemo, useState } from "react";
import { Select } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { useToast } from "../../../hooks/useToast";
import { copyText } from "../../../utils/clipboard";
import { stripMarkers } from "../preview/richText";
import { restoreTrashItem } from "../../../api/trash";
import { at } from "./i18n";
import { usePhraseLibrary } from "./usePhraseLibrary";
import type {
  PhraseEditorPayload,
  PhraseInsertOut,
  PhraseInsertPayload,
  PhraseUpdatePayload,
  ResumePhrase,
} from "./types";
import type { ResumeDocument } from "../../../types/resumeDocument";
import {
  collectInsertTargets,
  findTargetByKey,
  resolveInsertSelection,
  type InsertTarget,
} from "./insertTarget";
import PhraseLibraryPanel from "./PhraseLibraryPanel";
import PhraseEditorModal from "./PhraseEditorModal";
import PhraseInsertPreviewModal from "./PhraseInsertPreviewModal";

function isConflict(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { status?: number }).status === 409
  );
}

interface ResumePayload {
  content?: ResumeDocument;
  revision?: number;
}

interface PendingInsert {
  phrase: ResumePhrase;
  target: InsertTarget;
  pointIndex: number | null;
}

interface Props {
  resumeId: number;
  document: ResumeDocument;
  /** 版式（宿主重排用；本组件不读，保留在契约里与工作台一致）。 */
  layout: unknown;
  revision: number | null;
  selectedPath?: string | null;
  /** 工作台正文/版式有未保存修改：插入与收藏都要先拦。 */
  hasUnsavedChanges?: boolean;
  /** 插入成功：服务端已落库 → 宿主替换文档并重排。 */
  onInsertDocument: (document: ResumeDocument, revision: number) => void;
  /** 插入后的新 item 由宿主选中并高亮。 */
  onSelectPath?: (path: string) => void;
  onApplyDocument?: (document: ResumeDocument) => void;
  disabled?: boolean;
  /** 宿主侧收藏成功后的递增序号：变化即重载列表（#19 右键/头部两个入口共用）。 */
  refreshToken?: number;
}

export default function PhraseLibraryPanelV2({
  resumeId,
  document,
  revision,
  selectedPath = null,
  hasUnsavedChanges = false,
  onInsertDocument,
  onSelectPath,
  onApplyDocument,
  disabled = false,
  refreshToken = 0,
}: Props) {
  useLocale();
  const toast = useToast();
  const library = usePhraseLibrary();
  const reload = library.reload;
  const [editing, setEditing] = useState<ResumePhrase | null>(null);
  const [creating, setCreating] = useState(false);
  const [savingModal, setSavingModal] = useState(false);
  const [pendingInsert, setPendingInsert] = useState<PendingInsert | null>(null);
  const [inserting, setInserting] = useState(false);
  const [manual, setManual] = useState<{ path: string | null; key: string } | null>(null);
  const selectedPathValue = selectedPath ?? null;

  const targets = useMemo(() => collectInsertTargets(document), [document]);
  const followed = useMemo(
    () => resolveInsertSelection(document, selectedPathValue),
    [document, selectedPathValue],
  );
  // 外部选中真正变化时恢复跟随：即使之后又回到旧路径，也不复活上次手动选择。
  // 这里是对外部 prop 变化做状态复位（不是派生计算），React 的推荐做法就是 effect 里清空。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setManual(null);
  }, [selectedPathValue]);
  const manualTarget =
    manual && manual.path === selectedPathValue ? findTargetByKey(targets, manual.key) : null;
  const selectedTarget = manualTarget ?? followed?.target ?? null;
  const pointIndex = manualTarget ? null : (followed?.pointIndex ?? null);
  const canInsert =
    !disabled &&
    !hasUnsavedChanges &&
    Boolean(resumeId) &&
    targets.length > 0 &&
    selectedTarget !== null;
  const insertDisabledReason =
    disabled || hasUnsavedChanges
      ? at("assets.insert.locked")
      : targets.length === 0
        ? at("assets.insert.noEntries")
        : !selectedTarget
          ? at("assets.insert.foreignSelection")
          : at("assets.insert.noTarget");
  const canCollect = !disabled && !hasUnsavedChanges && Boolean(selectedPath);
  const collectDisabledReason =
    disabled || hasUnsavedChanges
      ? at("assets.collect.locked")
      : at("assets.collect.needSelection");

  // #19：右键「收藏当前要点」成功 → 宿主递增 refreshToken → 列表重载（含新的使用次数）。
  useEffect(() => {
    if (refreshToken > 0) void reload();
  }, [refreshToken, reload]);

  const targetHint =
    targets.length === 0
      ? at("assets.insert.noEntries")
      : !selectedTarget
        ? at("assets.insert.foreignSelection")
        : pointIndex !== null
          ? at("assets.insert.modeBelow")
          : at("assets.insert.modeAppend");

  const targetToolbar = (
    <div className="resume-assets-insert-target">
      <div className="resume-assets-insert-target-row">
        <span className="resume-assets-insert-target-label">{at("assets.insert.target")}</span>
        <Select
          className="resume-assets-insert-target-select"
          size="small"
          value={selectedTarget?.key ?? undefined}
          disabled={targets.length === 0 || undefined}
          placeholder={at("assets.insert.targetPlaceholder")}
          aria-label={at("assets.insert.target")}
          options={targets.map((item) => ({ value: item.key, label: item.label }))}
          onChange={(key) => setManual({ path: selectedPathValue, key })}
        />
      </div>
      <div
        className={[
          "resume-assets-insert-target-hint",
          !selectedTarget || targets.length === 0 ? "is-warning" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {targetHint}
      </div>
    </div>
  );

  const confirmInsert = async () => {
    const pending = pendingInsert;
    if (!pending) return;
    setPendingInsert(null);
    setInserting(true);
    try {
      const payload: PhraseInsertPayload = {
        resume_id: resumeId,
        section: pending.target.section,
        entry_id: pending.target.entryId,
        expected_revision: revision,
      };
      if (pending.pointIndex !== null) payload.point_index = pending.pointIndex;
      const result: PhraseInsertOut = await library.insert(pending.phrase.id, payload);
      const resume = result.resume as ResumePayload | null;
      if (resume?.content) onInsertDocument(resume.content, resume.revision ?? revision ?? 0);
      if (result.inserted_point_id) {
        onSelectPath?.(
          `${pending.target.section}.${pending.target.entryId}.${result.inserted_point_id}`,
        );
      } else if (onApplyDocument) onApplyDocument({} as ResumeDocument);
      toast.success(at("assets.insert.done"));
    } catch (error) {
      toast.error(isConflict(error) ? at("assets.insert.conflict") : at("assets.insert.failed"));
    } finally {
      setInserting(false);
    }
  };

  const saveEdit = async (payload: PhraseEditorPayload) => {
    if (!editing) return;
    setSavingModal(true);
    try {
      await library.update(editing.id, payload as PhraseUpdatePayload);
      toast.success(at("assets.editor.saved"));
      setEditing(null);
    } catch {
      toast.error(at("assets.editor.saveFailed"));
    } finally {
      setSavingModal(false);
    }
  };

  const createPhrase = async (payload: PhraseEditorPayload) => {
    setSavingModal(true);
    try {
      await library.create({ text: payload.text, job_tags: payload.job_tags });
      toast.success(at("assets.create.done"));
      setCreating(false);
    } catch {
      toast.error(at("assets.create.failed"));
    } finally {
      setSavingModal(false);
    }
  };

  const removePhrase = async (phrase: ResumePhrase) => {
    try {
      await library.remove(phrase.id);
      toast.undo(at("assets.delete.done"), {
        label: t("toast.undo.label"),
        onClick: async () => {
          await restoreTrashItem("phrase", phrase.id);
          await library.reload();
        },
      });
    } catch {
      toast.error(at("assets.delete.failed"));
    }
  };

  const collectCurrent = async () => {
    if (!selectedPath) return;
    try {
      await library.collect(resumeId, selectedPath);
      toast.success(at("assets.collect.done"));
    } catch {
      toast.error(at("assets.collect.failed"));
    }
  };

  return (
    <div data-phrase-library-v2="1">
      <PhraseLibraryPanel
        phrases={library.phrases}
        loading={library.loading}
        error={library.error}
        retrying={library.loading}
        onRetry={() => void library.reload()}
        insertEnabled={canInsert}
        onInsert={(phrase) => {
          if (!selectedTarget) return;
          setPendingInsert({ phrase, target: selectedTarget, pointIndex });
        }}
        onEdit={(phrase) => setEditing(phrase)}
        onCreate={() => setCreating(true)}
        onRequestDelete={(phrase) => void removePhrase(phrase)}
        onCopy={(phrase) => void copyText(stripMarkers(phrase.text))}
        onCollectCurrent={() => void collectCurrent()}
        collectEnabled={canCollect}
        collectDisabledReason={collectDisabledReason}
        hasUnsavedChanges={hasUnsavedChanges}
        insertDisabledReason={insertDisabledReason}
        targetToolbar={targetToolbar}
      />
      {creating ? (
        <PhraseEditorModal
          key="create"
          open
          mode="create"
          saving={savingModal}
          onCancel={() => setCreating(false)}
          onSave={(payload) => void createPhrase(payload)}
        />
      ) : null}
      {editing ? (
        <PhraseEditorModal
          key={editing.id}
          open
          phrase={editing}
          saving={savingModal}
          onCancel={() => setEditing(null)}
          onSave={(payload) => void saveEdit(payload)}
        />
      ) : null}
      <PhraseInsertPreviewModal
        open={pendingInsert !== null}
        phrase={pendingInsert?.phrase ?? null}
        targetLabel={pendingInsert?.target.label ?? ""}
        mode={pendingInsert?.pointIndex != null ? "below" : "append"}
        inserting={inserting}
        onCancel={() => setPendingInsert(null)}
        onConfirm={() => void confirmInsert()}
      />
    </div>
  );
}
