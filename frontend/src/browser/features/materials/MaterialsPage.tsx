// SPDX-License-Identifier: Apache-2.0
/** Attachments page: manages user_file rows plus their bytes in platform.files for the active dataset. */
import { SearchOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Input } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useSearchParams } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import { downloadBlob } from "../../ui/download";
import { errorText } from "../../ui/errorText";
import PageHeader from "../../ui/PageHeader";
import DeleteMaterialModal from "./DeleteMaterialModal";
import type { UploadResultLine } from "./display";
import { MaterialFileError, materialErrorText } from "./errors";
import MaterialRow from "./MaterialRow";
import OrphanCleanupCard from "./OrphanCleanupCard";
import { checkUploadSize } from "./naming";
import {
  deleteMaterialRecord,
  loadMaterials,
  readMaterialBytes,
  removeMaterialAsset,
  uploadMaterialFile,
  type MaterialAsset,
  type MaterialRecord,
} from "./repository";
import UploadSummary from "./UploadSummary";
import "./materials.css";

interface ActionError {
  title: string;
  message: string;
  detail?: string;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; records: MaterialRecord[]; orphans: MaterialAsset[] }
  | { status: "error"; error: unknown };

export default function MaterialsPage() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  const datasetId = useMemo(() => platform.datasets.activeId(), [platform]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState(urlQuery);
  const [uploading, setUploading] = useState(false);
  const [uploadResults, setUploadResults] = useState<UploadResultLine[] | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaterialRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cleaningName, setCleaningName] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);

  useEffect(() => {
    setFilter(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    let cancelled = false;
    loadMaterials(platform, datasetId)
      .then((data) => {
        if (!cancelled) {
          setLoadState({ status: "ready", records: data.records, orphans: data.orphans });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadState({ status: "error", error });
      });
    return () => {
      cancelled = true;
    };
  }, [platform, datasetId, reloadKey]);

  const reload = useCallback(() => {
    // Keep the current list on screen while refreshing after upload/delete; only show the
    // loading block when there is no ready data yet (e.g. retry after an initial failure).
    setLoadState((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    setReloadKey((key) => key + 1);
  }, []);

  const records = useMemo(
    () => (loadState.status === "ready" ? loadState.records : []),
    [loadState],
  );
  const orphans = loadState.status === "ready" ? loadState.orphans : [];
  const normalizedFilter = filter.trim().toLowerCase();
  const visibleRecords = useMemo(
    () =>
      normalizedFilter
        ? records.filter((row) => row.originalName.toLowerCase().includes(normalizedFilter))
        : records,
    [records, normalizedFilter],
  );

  const openFilePicker = () => {
    if (!uploading) fileInputRef.current?.click();
  };

  const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || uploading) return;
    setUploading(true);
    setActionError(null);
    const lines: UploadResultLine[] = [];
    let uploadedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;
    for (const [index, file] of files.entries()) {
      const displayName = file.name || t("browserMaterials.upload.unnamed");
      try {
        const sizeProblem = checkUploadSize(file.size);
        if (sizeProblem) throw new MaterialFileError(sizeProblem, displayName);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const outcome = await uploadMaterialFile(platform, {
          name: file.name,
          mime: file.type || "",
          bytes,
        });
        const lineName = outcome.record.originalName || displayName;
        if (outcome.status === "duplicate") {
          duplicateCount += 1;
          lines.push({ key: `${index}-${file.name}`, status: "duplicate", name: lineName });
        } else {
          uploadedCount += 1;
          lines.push({ key: `${index}-${file.name}`, status: "uploaded", name: lineName });
        }
      } catch (error) {
        failedCount += 1;
        lines.push({
          key: `${index}-${file.name}`,
          status: "failed",
          name: displayName,
          message: materialErrorText(t, error),
        });
      }
    }
    setUploadResults(lines);
    setUploading(false);
    if (failedCount > 0) message.warning(t("browserMaterials.toast.uploadPartial"));
    else if (uploadedCount > 0)
      message.success(t("browserMaterials.toast.uploaded", { count: uploadedCount }));
    else if (duplicateCount > 0) message.info(t("browserMaterials.toast.allDuplicate"));
    if (uploadedCount > 0) reload();
  };

  const handleDownload = async (row: MaterialRecord) => {
    if (downloadingId !== null) return;
    setActionError(null);
    setDownloadingId(row.id);
    try {
      const bytes = await readMaterialBytes(platform, datasetId, row.diskName);
      if (!bytes) throw new MaterialFileError("missing", row.originalName || row.diskName);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: row.mime || "application/octet-stream",
      });
      downloadBlob(blob, row.originalName || row.diskName);
    } catch (error) {
      const detail = materialErrorText(t, error);
      message.error(detail);
      setActionError({
        title: t("browserMaterials.actionError.downloadTitle", {
          name: row.originalName || row.diskName,
        }),
        message: detail,
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const openDeleteModal = (row: MaterialRecord) => {
    setActionError(null);
    setDeleteTarget(row);
  };

  const closeDeleteModal = () => {
    if (!deleting) setDeleteTarget(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    let failed = false;
    try {
      const outcome = await deleteMaterialRecord(platform, target.id);
      if (!outcome.removed) {
        message.info(t("browserMaterials.toast.alreadyRemoved", { name: target.originalName }));
      } else if (outcome.referencesRemaining > 0) {
        message.success(t("browserMaterials.toast.removedShared", { name: target.originalName }));
      } else {
        try {
          await removeMaterialAsset(platform, datasetId, outcome.diskName);
          message.success(t("browserMaterials.toast.deleted", { name: target.originalName }));
        } catch (error) {
          message.warning(
            t("browserMaterials.toast.recordDeletedBytesFailed", { name: target.originalName }),
          );
          setActionError({
            title: t("browserMaterials.actionError.bytesTitle", { name: target.originalName }),
            message: t("browserMaterials.actionError.bytesBody", { name: target.originalName }),
            detail: errorText(t, error),
          });
        }
      }
    } catch (error) {
      failed = true;
      const detail = errorText(t, error);
      message.error(detail);
      setActionError({
        title: t("browserMaterials.actionError.deleteTitle", { name: target.originalName }),
        message: detail,
      });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
      if (!failed) reload();
    }
  };

  const handleCleanupOrphan = async (asset: MaterialAsset) => {
    if (cleaningName) return;
    setActionError(null);
    setCleaningName(asset.name);
    try {
      await removeMaterialAsset(platform, datasetId, asset.name);
      message.success(t("browserMaterials.toast.bytesCleaned", { name: asset.name }));
      reload();
    } catch (error) {
      const detail = errorText(t, error);
      message.error(detail);
      setActionError({
        title: t("browserMaterials.actionError.orphanTitle", { name: asset.name }),
        message: detail,
      });
    } finally {
      setCleaningName(null);
    }
  };

  const sharedWithTarget = deleteTarget
    ? records.filter((row) => row.id !== deleteTarget.id && row.diskName === deleteTarget.diskName)
        .length
    : 0;
  const countLabel =
    loadState.status === "ready"
      ? normalizedFilter
        ? t("browserMaterials.countFiltered", {
            shown: visibleRecords.length,
            total: records.length,
          })
        : t("browserMaterials.count", { count: records.length })
      : "";

  return (
    <div className="bp-page browser-materials-page" data-testid="materials-page">
      <PageHeader
        title={t("browserMaterials.title")}
        description={t("browserMaterials.description")}
        extra={
          <Button
            type="primary"
            icon={<UploadOutlined />}
            loading={uploading}
            onClick={openFilePicker}
            className="bp-touch-target"
            data-testid="materials-upload-button"
          >
            {uploading
              ? t("browserMaterials.upload.uploading")
              : t("browserMaterials.upload.button")}
          </Button>
        }
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label={t("browserMaterials.upload.inputAria")}
        onChange={(event) => {
          void handleFilesSelected(event);
        }}
        style={{ display: "none" }}
        data-testid="materials-upload-input"
      />
      <Alert
        type="info"
        showIcon
        title={t("browserMaterials.notice.title")}
        description={t("browserMaterials.notice.body")}
        data-testid="materials-notice"
      />
      {actionError ? (
        <Alert
          type="error"
          showIcon
          title={actionError.title}
          description={
            <div>
              <div>{actionError.message}</div>
              {actionError.detail ? <div className="bp-muted">{actionError.detail}</div> : null}
            </div>
          }
          action={
            <Button
              size="small"
              onClick={() => setActionError(null)}
              data-testid="materials-action-error-dismiss"
            >
              {t("browserMaterials.actionError.dismiss")}
            </Button>
          }
          data-testid="materials-action-error"
        />
      ) : null}
      {uploadResults ? <UploadSummary lines={uploadResults} t={t} /> : null}
      {loadState.status === "loading" ? (
        <div data-testid="materials-loading">
          <LoadingBlock tip={t("browserMaterials.loading")} minHeight={180} />
        </div>
      ) : null}
      {loadState.status === "error" ? (
        <div data-testid="materials-error">
          <ErrorState
            description={errorText(t, loadState.error)}
            onRetry={reload}
            retryLabel={t("browserMaterials.retry")}
          />
        </div>
      ) : null}
      {loadState.status === "ready" ? (
        <>
          <div className="browser-materials-toolbar">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={t("browserMaterials.search.placeholder")}
              aria-label={t("browserMaterials.search.aria")}
              className="browser-materials-search"
              data-testid="materials-search"
            />
            <span className="bp-muted browser-materials-count" data-testid="materials-count">
              {countLabel}
            </span>
          </div>
          <p className="browser-materials-hint">{t("browserMaterials.upload.hint")}</p>
          {records.length === 0 ? (
            <div data-testid="materials-empty">
              <EmptyState description={t("browserMaterials.empty.description")}>
                <Button
                  type="primary"
                  icon={<UploadOutlined />}
                  onClick={openFilePicker}
                  className="bp-touch-target"
                  data-testid="materials-empty-upload"
                >
                  {t("browserMaterials.empty.action")}
                </Button>
              </EmptyState>
            </div>
          ) : visibleRecords.length === 0 ? (
            <div data-testid="materials-empty">
              <EmptyState
                description={t("browserMaterials.emptyFiltered.description", {
                  term: filter.trim(),
                })}
              >
                <Button
                  onClick={() => setFilter("")}
                  className="bp-touch-target"
                  data-testid="materials-empty-clear"
                >
                  {t("browserMaterials.emptyFiltered.action")}
                </Button>
              </EmptyState>
            </div>
          ) : (
            <div className="browser-materials-list">
              {visibleRecords.map((row) => (
                <MaterialRow
                  key={row.id}
                  row={row}
                  t={t}
                  locale={locale}
                  downloading={downloadingId === row.id}
                  downloadDisabled={downloadingId !== null && downloadingId !== row.id}
                  deleteDisabled={deleting}
                  onDownload={(target) => {
                    void handleDownload(target);
                  }}
                  onDelete={openDeleteModal}
                />
              ))}
            </div>
          )}
        </>
      ) : null}
      {loadState.status === "ready" && orphans.length > 0 ? (
        <OrphanCleanupCard
          orphans={orphans}
          t={t}
          cleaningName={cleaningName}
          onCleanup={(asset) => {
            void handleCleanupOrphan(asset);
          }}
        />
      ) : null}
      <DeleteMaterialModal
        target={deleteTarget}
        sharedCount={sharedWithTarget}
        deleting={deleting}
        t={t}
        onCancel={closeDeleteModal}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </div>
  );
}
