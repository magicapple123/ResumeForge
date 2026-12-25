// SPDX-License-Identifier: Apache-2.0
/**
 * 选择来源弹窗：默认只有「资料来源」搜索下拉，可展开「手动添加新出处」。
 * 手动出处只填名称（kind=manual、external_ref=null、payload=null，保持旧契约）；
 * 固定关联最新版（revision_id: null），底部唯一主按钮「关联到简历」。
 */
import { Alert, Button, Input, Modal, Select, Space, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { pt } from "./i18n";
import { createManualSource, createSourceLink, listProvenanceSources } from "./api";
import {
  buildSourceLinkRequest,
  hasLinkTarget,
  targetLabel,
  type LinkTargetInput,
} from "./linkInput";
import type { BlockLinkOut, ProvenanceSourceBriefOut } from "./types";
import { sourceKindKey } from "./helpers";
import { useLocale } from "../../../i18n/i18nContext";
import { useToast } from "../../../hooks/useToast";

interface Props {
  open: boolean;
  resumeId?: number | null;
  /** 要关联的目标块（object_id/point_id/path 至少一项）。 */
  target: LinkTargetInput | null;
  /** 打开时预选的来源（重新关联把失效旧关联的来源带回来；不自动选块）。 */
  initialSourceId?: number | null;
  /** 目标块的人可读名字；缺省时退回内部 path。 */
  targetLabelText?: string;
  onClose: () => void;
  onLinked?: (link: BlockLinkOut) => void;
}

function sourceTitle(source: ProvenanceSourceBriefOut): string {
  return source.title || source.kind + " #" + source.id;
}

export default function SourceLinkModal({
  open,
  resumeId,
  target,
  initialSourceId = null,
  targetLabelText = "",
  onClose,
  onLinked,
}: Props) {
  useLocale();
  const toast = useToast();
  const [sources, setSources] = useState<ProvenanceSourceBriefOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<number | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadSources = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSourceId(null);
    setManualOpen(false);
    setManualTitle("");
    try {
      const data = await listProvenanceSources();
      const items = data.items ?? [];
      setSources(items);
      if (initialSourceId !== null && items.some((item) => item.id === initialSourceId)) {
        setSourceId(initialSourceId);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "");
    } finally {
      setLoading(false);
    }
  }, [initialSourceId]);

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => void loadSources());
  }, [open, loadSources]);

  const submit = async () => {
    if (!resumeId || !hasLinkTarget(target)) return;
    if (sourceId === null && !manualTitle.trim()) {
      setError(pt("provenance.link.titleRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let chosenId = sourceId;
      if (chosenId === null) {
        const created = await createManualSource({
          title: manualTitle.trim(),
          kind: "manual",
          external_ref: null,
          payload: null,
        });
        // 本地插入刚建的来源并选中，避免重拉列表造成闪空。
        const brief: ProvenanceSourceBriefOut = {
          id: created.id,
          kind: created.kind,
          external_ref: created.external_ref ?? null,
          title: created.title,
          current_fingerprint: "",
          metadata: {},
          latest_revision_no: created.revision.revision_no,
          created_at: null,
          updated_at: null,
        };
        setSources((previous) =>
          previous.some((item) => item.id === brief.id) ? previous : [...previous, brief],
        );
        chosenId = created.id;
      }
      const link = await createSourceLink(
        buildSourceLinkRequest(resumeId, chosenId, target as LinkTargetInput, null),
      );
      toast.success(pt("provenance.link.success"));
      onLinked?.(link);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "");
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = Boolean(
    resumeId && hasLinkTarget(target) && (sourceId !== null || manualTitle.trim()),
  );

  return (
    <Modal
      open={open}
      title={pt("provenance.link.title")}
      onCancel={onClose}
      mask={{ closable: false }}
      destroyOnHidden
      width={560}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={submitting || undefined}>
          {pt("provenance.link.cancel")}
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={submitting || undefined}
          disabled={!canSubmit || undefined}
          onClick={() => void submit()}
        >
          {pt("provenance.link.submit")}
        </Button>,
      ]}
    >
      <Space orientation="vertical" size={10} style={{ width: "100%" }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {pt("provenance.link.targetPath", {
            path: targetLabelText || targetLabel(target) || "-",
          })}
        </Typography.Text>
        {error ? <Alert type="error" showIcon title={error} /> : null}
        <label>
          <Typography.Text style={{ fontSize: 12 }}>{pt("provenance.link.source")}</Typography.Text>
          <Select
            showSearch
            allowClear
            optionFilterProp="label"
            loading={loading}
            value={sourceId ?? undefined}
            placeholder={pt("provenance.link.sourcePlaceholder")}
            aria-label={pt("provenance.link.source")}
            style={{ width: "100%" }}
            options={sources.map((source) => ({
              value: source.id,
              label: sourceTitle(source) + " · " + pt(sourceKindKey(source.kind)),
            }))}
            onChange={(value) => setSourceId(value ?? null)}
          />
        </label>
        {sources.length === 0 && !loading ? (
          <Alert type="info" showIcon title={pt("provenance.link.noSources")} />
        ) : null}
        <Button
          type="link"
          size="small"
          style={{ paddingInline: 0 }}
          onClick={() => setManualOpen((value) => !value)}
          aria-expanded={manualOpen}
        >
          {pt("provenance.link.manualToggle")}
        </Button>
        {manualOpen ? (
          <Space orientation="vertical" size={6} style={{ width: "100%" }}>
            <label>
              <Typography.Text style={{ fontSize: 12 }}>
                {pt("provenance.link.sourceTitle")}
              </Typography.Text>
              <Input
                value={manualTitle}
                placeholder={pt("provenance.link.sourceTitlePlaceholder")}
                aria-label={pt("provenance.link.sourceTitle")}
                maxLength={120}
                onChange={(event) => {
                  setManualTitle(event.target.value);
                  if (event.target.value.trim()) setSourceId(null);
                }}
              />
            </label>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {pt("provenance.link.manualNote")}
            </Typography.Text>
          </Space>
        ) : null}
      </Space>
    </Modal>
  );
}
