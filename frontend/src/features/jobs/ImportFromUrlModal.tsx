// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场「从链接导入」弹窗（#16C + #17A-F）。
 *
 * 流程：
 * 1. 多行粘贴链接（每行一个，允许空行）→ 输入区就地校验（非法行给行号+原因，合法行照跑）；
 * 2. 前端队列逐链接抓取（全局 4 / 同域 1 / 浏览器 1），每条按序显示状态，先完成的可先审阅；
 * 3. 预览表里编辑、勾选、删除；可对任一结果「视觉重抓」（先说明截图会发给模型，结果待审阅）；
 * 4. 对勾选的行「补齐详情」（每批 ≤5 条、按来源分组），最后点「导入」才写库。
 *
 * 这个文件只负责把各块串起来：队列在 `importUrlQueue.ts` / `useUrlImportBatch.ts`，
 * 补详情在 `useDetailFill.ts`，视觉在 `useVisualRecapture.ts`，输入区/列表/底栏各一个组件。
 * 拆分前这里是 465 行（贴 500 行预算），改动只能继续堆进来。
 */
import { App, Button, Modal, Radio, Space, Typography } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { useRef, useState } from "react";
import EmptyState from "../../components/common/EmptyState";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { commitFromUrl } from "./importFromUrlApi";
import type { FetchEngine } from "./importFromUrlApi";
import { ImportFromUrlPreviewTable } from "./ImportFromUrlPreviewTable";
import { ImportUrlBatchList } from "./ImportUrlBatchList";
import { ImportUrlFooter } from "./ImportUrlFooter";
import { ImportUrlForm } from "./ImportUrlForm";
import { ImportUrlPreviewMeta } from "./ImportUrlPreviewMeta";
import { ImportUrlVisualReview } from "./ImportUrlVisualReview";
import { MAX_BATCH_LINKS, parseUrlLines } from "./importUrlQueue";
import type { ParsedUrlLine } from "./importUrlQueue";
import { useDetailFill, withoutLocalFields } from "./useDetailFill";
import { useUrlImportBatch } from "./useUrlImportBatch";
import { useVisualRecapture } from "./useVisualRecapture";

interface Props {
  open: boolean;
  onClose: () => void;
  /** 导入成功（哪怕部分失败）后刷新岗位列表。 */
  onImported: () => void;
}

export function ImportFromUrlModal({ open, onClose, onImported }: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const { message } = App.useApp();
  const [url, setUrl] = useState("");
  const [engine, setEngine] = useState<FetchEngine>("auto");
  const [limit, setLimit] = useState<number | null>(null);
  // #16 分页：默认只抓 1 页；只跟随页面自己给出的「下一页」，不猜 URL 模板。
  const [pages, setPages] = useState(1);
  const [invalid, setInvalid] = useState<ParsedUrlLine[]>([]);
  const [inputError, setInputError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [mergeMode, setMergeMode] = useState<"skip" | "fill_empty">("skip");
  const textareaRef = useRef<TextAreaRef | null>(null);

  const batch = useUrlImportBatch();
  const visual = useVisualRecapture();
  const detail = useDetailFill({
    rows: batch.rows,
    selectedKeys: batch.selectedKeys,
    items: batch.items,
    engine,
    fallbackUrl: url,
    replaceRows: batch.replaceRows,
  });
  const { items, rows, selectedKeys, setSelectedKeys } = batch;
  const busy = batch.running || importing || detail.progress !== null;

  const resetInput = () => {
    setUrl("");
    setLimit(null);
    setPages(1);
    setInvalid([]);
    setInputError(null);
    setMergeMode("skip");
  };

  const close = () => {
    if (busy) return;
    batch.reset();
    visual.clear();
    resetInput();
    onClose();
  };

  /** 输入期校验（#17A）：边写边标非法行，合法行照旧可以开跑。 */
  const changeUrl = (value: string) => {
    setUrl(value);
    setInputError(null);
    setInvalid(parseUrlLines(value).filter((line) => line.error !== null));
  };

  /** 开跑一批：非法行只列出来，合法行继续跑；一条都不能跑时聚焦输入框。 */
  const startBatch = (intent: "auto" | "job_detail" = "auto") => {
    setInputError(null);
    const result = batch.start(url, {
      engine,
      limit: limit ?? 0,
      pages: intent === "job_detail" ? 1 : pages,
      intent,
    });
    setInvalid(result.invalid);
    if (result.ok) return;
    setInputError(
      result.overflow
        ? t("jobsImport.error.tooMany", { max: MAX_BATCH_LINKS })
        : t("jobsImport.error.enterAtLeastOne"),
    );
    textareaRef.current?.focus();
  };

  const cancelBatch = () => {
    const stopped = batch.cancel();
    if (stopped > 0) message.info(t("jobsImport.progress.batchCancelled", { count: stopped }));
  };

  const hasExisting = rows.some((row) => row.existing_job_id != null);
  const succeededItems = items.filter((item) => item.preview !== null);

  /** 视觉重抓：调用方（Popconfirm）已确认"截图会发给当前配置的模型"，这里只发请求。 */
  const requestVisual = async (rowKey: number) => {
    const row = rows.find((candidate) => candidate.key === rowKey);
    if (!row) return;
    // 优先用这一行自己的来源链接；取不到才退回"它属于哪条输入链接"。
    const owner = items.find((candidate) => candidate.id === row.sourceItemId);
    const target = row.detail_url || row.data?.source_url || owner?.url || url.trim();
    if (!target) {
      message.warning(t("jobsImport.error.urlRequired"));
      return;
    }
    const fields: Record<string, string> = {};
    if (row.data?.title) fields.title = row.data.title;
    if (row.data?.company) fields.company = row.data.company;
    const outcome = await visual.request({
      rowKey,
      url: target,
      engine,
      fields,
      current: { ...(row.data ?? {}) },
    });
    if (!outcome.ok) message.error(outcome.error || t("jobsImport.visual.failed"));
  };

  const applyVisual = () => {
    const review = visual.review;
    if (!review) return;
    // 只传 `row.data`（"字段 → 值"）。**不要**图省事传整份 `review.result.row`：
    // `/visual` 的 `row` 是 `{data, field_states, evidence, detail_url, ...}` 的**整行**，
    // 平铺进草稿会把 `field_states` 这类键当成字段名写进 `data`，表格那一格于是既不是
    // 识别值、也不像「页面未提供」——2026-12-03 实机上就是这么被误读成"应用后行被清空"的。
    // `mergeRowData` 内部还有一层归一化兜底（见 `visualFieldsOf`），但正路是这里传对。
    batch.mergeRowData(review.rowKey, review.result.row.data);
    visual.clear();
    message.success(t("jobsImport.visual.applied"));
  };

  const discardVisual = () => {
    visual.clear();
    message.info(t("jobsImport.visual.discarded"));
  };

  const doImport = async () => {
    const selected = rows.filter((row) => selectedKeys.includes(row.key));
    if (selected.length === 0) {
      message.warning(t("jobsImport.error.selectFirst"));
      return;
    }
    setImporting(true);
    try {
      const result = await commitFromUrl(
        selected.map(withoutLocalFields),
        mergeMode === "fill_empty",
      );
      if (result.imported > 0) {
        message.success(t("jobsImport.toast.imported", { count: result.imported }));
      }
      if (result.updated > 0) {
        message.success(t("jobsImport.toast.updated", { count: result.updated }));
      }
      if (result.skipped.length > 0) {
        message.info(t("jobsImport.toast.skipped", { count: result.skipped.length }));
      }
      if (result.failed.length > 0) {
        // 有失败就留在预览里：用户能看清哪几条失败，改完再导。
        message.warning(t("jobsImport.toast.failed", { count: result.failed.length }));
        return;
      }
      if (result.imported > 0 || result.updated > 0) onImported();
      batch.reset();
      visual.clear();
      resetInput();
      onClose();
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
    }
  };

  // 单链接时保持今天的体验：不额外出现"逐链接进度"面板（成功一行 → 只有结果）。
  const showBatchList =
    items.length > 1 ||
    items.some((item) => item.status !== "success" && item.status !== "duplicate");
  const failedCount = items.filter((item) => item.status === "failed").length;

  return (
    <Modal
      title={t("jobsImport.title")}
      open={open}
      width={1080}
      onCancel={close}
      mask={{ closable: false }}
      footer={
        <ImportUrlFooter
          selectedCount={selectedKeys.length}
          pendingCount={detail.pendingRows.length}
          detailProgress={detail.progress}
          running={batch.running}
          importing={importing}
          busy={busy}
          onFill={() => void detail.fill()}
          onStop={detail.stop}
          onCancelBatch={cancelBatch}
          onClose={close}
          onImport={() => void doImport()}
        />
      }
    >
      <ImportUrlForm
        url={url}
        onUrlChange={changeUrl}
        engine={engine}
        onEngineChange={setEngine}
        limit={limit}
        onLimitChange={setLimit}
        pages={pages}
        onPagesChange={setPages}
        disabled={busy}
        fetching={batch.running}
        hasRows={rows.length > 0}
        invalid={invalid}
        inputError={inputError}
        textareaRef={textareaRef}
        onSubmit={() => startBatch()}
      />

      {succeededItems.length === 1 && !batch.running ? (
        <Button
          type="link"
          className="jobs-import-refetch-detail"
          disabled={busy || undefined}
          onClick={() => startBatch("job_detail")}
        >
          {t("jobsImport.action.refetchDetail")}
        </Button>
      ) : null}

      {showBatchList ? (
        <ImportUrlBatchList
          items={items}
          doneCount={batch.doneCount}
          running={batch.running}
          failedCount={failedCount}
          onCancel={cancelBatch}
          onRetryItem={(id) => batch.retryItem(id)}
          onRetryFailed={() => batch.retryFailed()}
        />
      ) : null}

      {visual.review ? (
        <ImportUrlVisualReview
          review={visual.review}
          onApply={applyVisual}
          onDiscard={discardVisual}
        />
      ) : null}

      <ImportUrlPreviewMeta items={items} rowCount={rows.length} />

      {hasExisting ? (
        <div className="jobs-import-merge">
          <Space wrap>
            <Typography.Text>{t("jobsImport.merge.label")}</Typography.Text>
            <Radio.Group
              value={mergeMode}
              disabled={busy}
              onChange={(event) => setMergeMode(event.target.value as "skip" | "fill_empty")}
            >
              <Radio.Button value="skip">{t("jobsImport.merge.skip")}</Radio.Button>
              <Radio.Button value="fill_empty">{t("jobsImport.merge.fillEmpty")}</Radio.Button>
            </Radio.Group>
          </Space>
          <Typography.Text type="secondary" className="jobs-import-meta-line">
            {t("jobsImport.merge.hint")}
          </Typography.Text>
        </div>
      ) : null}

      {rows.length > 0 ? (
        <div className="jobs-import-table">
          <ImportFromUrlPreviewTable
            rows={rows}
            selectedKeys={selectedKeys}
            onSelectedChange={setSelectedKeys}
            onEdit={batch.editRow}
            onRemove={batch.removeRow}
            detailProgress={detail.progress}
            onVisualRecapture={(key) => void requestVisual(key)}
            visualBusyKeys={visual.busyKeys}
          />
        </div>
      ) : (
        <div className="jobs-import-empty">
          <EmptyState
            inline
            description={
              <>
                <Typography.Text>{t("jobsImport.preview.empty")}</Typography.Text>
                <br />
                <Typography.Text type="secondary" className="jobs-import-hint">
                  {t("jobsImport.preview.emptyHint")}
                </Typography.Text>
              </>
            }
          />
        </div>
      )}
    </Modal>
  );
}
