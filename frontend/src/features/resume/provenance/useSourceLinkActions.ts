// SPDX-License-Identifier: Apache-2.0
/** 来源核对页签的关联、解绑、旧关联与写回动作，集中维护 dirty 拦截与 toast。 */
import { useState } from "react";
import { pt } from "./i18n";
import { deleteBlockLink } from "./api";
import type {
  AdoptLinkOut,
  BlockLinkOut,
  ResumeProvenanceOut,
  SourceImpactEntryOut,
  UnresolvedLinkOut,
} from "./types";
import { isResumeDocument } from "./sourceChainText";
import type { ResumeDocument } from "../../../types/resumeDocument";

interface Args {
  resumeId: number;
  resumeTitle: string;
  hasUnsavedChanges: boolean;
  selectedObject: ResumeProvenanceOut["objects"][number] | null;
  sources: ResumeProvenanceOut["sources"];
  reload: () => void;
  toast: {
    success: (message: string) => unknown;
    warning: (message: string) => unknown;
    error: (message: string) => unknown;
  };
  onAdoptDocument?: (document: ResumeDocument, revision: number) => void;
  onAdoptFlowChange?: (active: boolean) => void;
}

export function useSourceLinkActions({
  resumeId,
  resumeTitle,
  hasUnsavedChanges,
  selectedObject,
  sources,
  reload,
  toast,
  onAdoptDocument,
  onAdoptFlowChange,
}: Args) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [initialSourceId, setInitialSourceId] = useState<number | null>(null);
  const [pendingUnresolvedId, setPendingUnresolvedId] = useState<number | null>(null);
  const [adoptEntry, setAdoptEntry] = useState<SourceImpactEntryOut | null>(null);

  const closeLinkModal = () => {
    setLinkOpen(false);
    setInitialSourceId(null);
    setPendingUnresolvedId(null);
  };

  const handleUnlink = async (link: { link_id: number }) => {
    try {
      await deleteBlockLink(resumeId, link.link_id);
      reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : pt("provenance.link.failed"));
    }
  };

  const openLinkModal = () => {
    if (hasUnsavedChanges) {
      toast.warning(pt("provenance.adopt.dirty"));
      return;
    }
    setInitialSourceId(null);
    setPendingUnresolvedId(null);
    setLinkOpen(true);
  };

  const handleDeleteUnresolved = async (item: UnresolvedLinkOut) => {
    try {
      await deleteBlockLink(resumeId, item.link_id);
      toast.success(pt("provenance.unresolved.deleted"));
      reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : pt("provenance.link.failed"));
    }
  };

  const handleRelinkUnresolved = (item: UnresolvedLinkOut) => {
    if (!selectedObject) {
      toast.warning(pt("provenance.unresolved.relinkHint"));
      return;
    }
    if (hasUnsavedChanges) {
      toast.warning(pt("provenance.adopt.dirty"));
      return;
    }
    setInitialSourceId(item.source_id);
    setPendingUnresolvedId(item.link_id);
    setLinkOpen(true);
  };

  const handleLinked = async () => {
    const brokenLinkId = pendingUnresolvedId;
    closeLinkModal();
    if (brokenLinkId !== null) {
      try {
        await deleteBlockLink(resumeId, brokenLinkId);
        toast.success(pt("provenance.unresolved.relinked"));
      } catch {
        toast.warning(pt("provenance.unresolved.removeOldFailed"));
      }
    }
    reload();
  };

  const handleRelink = (link: SourceImpactEntryOut | BlockLinkOut | null) => {
    if (!link) return;
    if (hasUnsavedChanges) {
      toast.warning(pt("provenance.adopt.dirty"));
      return;
    }
    const source = sources.find((item) => item.id === link.source_id);
    if (!source) return;
    const entry: SourceImpactEntryOut = {
      resume_id: resumeId,
      resume_title: resumeTitle,
      link_id: link.link_id,
      source_id: link.source_id,
      object_id: link.object_id,
      point_id: link.point_id,
      path: link.path,
      field: link.field,
      linked_fingerprint:
        "source_fingerprint" in link ? link.source_fingerprint : link.linked_fingerprint,
      current_fingerprint: source.current_fingerprint,
      stale: true,
      resume_deleted: false,
    };
    onAdoptFlowChange?.(true);
    setAdoptEntry(entry);
  };

  const closeAdopt = () => {
    onAdoptFlowChange?.(false);
    setAdoptEntry(null);
  };

  const handleAdopted = (result: AdoptLinkOut) => {
    if (!isResumeDocument(result.content)) {
      toast.error(pt("provenance.adopt.failed"));
      return;
    }
    if (hasUnsavedChanges) {
      toast.warning(pt("provenance.adopt.dirty"));
      return;
    }
    onAdoptDocument?.(result.content, result.revision);
    toast.success(pt("provenance.adopt.success"));
    closeAdopt();
    reload();
  };

  return {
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
  };
}
