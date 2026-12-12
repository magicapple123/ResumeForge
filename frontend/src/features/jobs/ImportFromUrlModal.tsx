// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场「从链接导入」弹窗（#16C + #17A-F + #8/#7）。
 *
 * 流程：
 * 1. 多行粘贴链接（每行一个，允许空行）→ 输入区就地校验（非法行给行号+原因，合法行照跑）；
 * 2. 整批交给服务端任务（`job_url_import`：逐条串行 + 同域限速），页面上的「停止抓取」
 *    就是任务取消——切页也继续跑，回来还能接上（结果经 `jobUrlImportStore` 回填）；
 * 3. 结果按**输入来源分组**纵向排列，每行可编辑、勾选、展开、删除，可对任一结果「视觉重抓」
 *    （先说明截图会发给模型，结果进入待审阅卡片）；
 * 4. 对勾选的行「补齐详情」（每批 ≤5 条、按来源分组），最后点「导入」才写库。
 *
 * 这个文件只负责把各块串起来：队列在 `importUrlQueue.ts` / `useUrlImportBatch.ts`，
 * 补详情在 `useDetailFill.ts`，视觉在 `useVisualRecapture.ts`，来源归属在 `importRowSource.ts`，
 * 输入区/折叠摘要/结果列表/底栏各一个组件。
 */
import { App, Button, Modal, Radio, Space, Typography } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import EmptyState from "../../components/common/EmptyState";
import { getSearchConfig } from "../../api/settings";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { commitFromUrl } from "./importFromUrlApi";
import type { FetchEngine } from "./importFromUrlApi";
import {
  clearJobUrlImportDraft,
  readJobUrlImportDraft,
  writeJobUrlImportDraft,
} from "./jobUrlImportStore";
import { ImportUrlResultList } from "./ImportUrlResultList";
import { ImportUrlFooter } from "./ImportUrlFooter";
import { ImportUrlForm } from "./ImportUrlForm";
import { ImportUrlPreviewMeta } from "./ImportUrlPreviewMeta";
import { ImportUrlSourceSummary } from "./ImportUrlSourceSummary";
import { ImportUrlVisualReview } from "./ImportUrlVisualReview";
import { resolveRowSource } from "./importRowSource";
import { MAX_BATCH_LINKS, parseUrlLines } from "./importUrlQueue";
import type { ParsedUrlLine } from "./importUrlQueue";
import { useDetailFill, withoutLocalFields } from "./useDetailFill";
import { mergeVisualReview, useUrlImportBatch } from "./useUrlImportBatch";
import { useVisualRecapture, type VisualReview } from "./useVisualRecapture";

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
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [engine, setEngine] = useState<FetchEngine>("auto");
  /**
   * 显式 DeepSeek 网页抓取是否已有可用密钥。
   *
   * `null` = 还没读到 / 后端没给这个只读字段（不拦，交给真实请求给出原因）；
   * `false` = 运行时确实没有 Key（含借用模型 Key），先给「去配置」而不是让用户白点一次。
   */
  const [deepseekReady, setDeepseekReady] = useState<boolean | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  // #16 分页：默认只抓 1 页；只跟随页面自己给出的「下一页」，不猜 URL 模板。
  const [pages, setPages] = useState(1);
  const [invalid, setInvalid] = useState<ParsedUrlLine[]>([]);
  const [inputError, setInputError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [mergeMode, setMergeMode] = useState<"skip" | "fill_empty">("skip");
  const textareaRef = useRef<TextAreaRef | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  // 输入草稿：切页回来能接上刚才粘贴的链接列表与抓取参数。
  //
  // 恢复放在**渲染期**（一次性守卫），与 `JobFormModal` 同一处置：它不是"从 props/state
  // 派生的值"，写进 effect 会多一帧空白，还会被 `react-hooks/set-state-in-effect` 判错。
  // 落盘另放 effect，并且**判空后才写**——首帧的空值会把刚恢复的草稿抹掉。
  if (!draftRestored) {
    setDraftRestored(true);
    const draft = readJobUrlImportDraft();
    if (draft) {
      setUrl(draft.text);
      setEngine(draft.engine);
      setLimit(draft.limit);
      setPages(draft.pages);
      setInvalid(parseUrlLines(draft.text).filter((line) => line.error !== null));
    }
  }

  const batch = useUrlImportBatch();
  const visual = useVisualRecapture();

  // 只在弹窗打开时读一次搜索凭据状态：设置页保存后重新打开就会反映最新值。
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    getSearchConfig()
      .then((config) => {
        if (!alive) return;
        setDeepseekReady(
          typeof config.deepseek_key_ready === "boolean" ? config.deepseek_key_ready : null,
        );
      })
      .catch(() => {
        if (alive) setDeepseekReady(null);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // 链接列表与抓取参数落草稿：判空后才写（首帧空值不许覆盖刚恢复的草稿）。
  useEffect(() => {
    if (!open) return;
    if (!url.trim()) return;
    writeJobUrlImportDraft({ text: url, engine, limit, pages });
  }, [open, url, engine, limit, pages]);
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
    visual.reset();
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
    if (engine === "deepseek" && deepseekReady === false) {
      // 没有 Key 时一次请求都不该发：就地给「去配置」，保留已粘贴的草稿。
      message.warning(t("jobsImport.form.deepseekMissing"));
      return;
    }
    const result = batch.start(url, {
      engine,
      limit: limit ?? 0,
      pages: intent === "job_detail" ? 1 : pages,
      intent,
    });
    setInvalid(result.invalid);
    if (!result.ok) {
      setInputError(
        result.overflow
          ? t("jobsImport.error.tooMany", { max: MAX_BATCH_LINKS })
          : t("jobsImport.error.enterAtLeastOne"),
      );
      textareaRef.current?.focus();
      return;
    }
    // 新批次 = 新的行：上一批的待审阅结果与在飞请求一起作废（#8-3）。
    visual.reset();
  };

  const cancelBatch = () => {
    const stopped = batch.cancel();
    if (stopped > 0) message.info(t("jobsImport.progress.batchCancelled", { count: stopped }));
  };

  /**
   * 「去配置」：直达外部连接里的 DeepSeek 凭据行（未配置时该行会自动进编辑态）。
   *
   * 先按正常关闭收起弹窗：输入草稿已经在 sessionStorage 里，回来能接着粘贴。
   * `tab=connections` 是这一行的**宿主分组**（`settingsFocus.hostSectionOfAnchor` 同口径），
   * 指错分组会让深链落空——这是 #9 修过的同一个坑。
   */
  const configureDeepseek = () => {
    close();
    navigate("/settings?tab=connections#conn-search-deepseek");
  };

  const hasExisting = rows.some((row) => row.existing_job_id != null);
  const succeededItems = items.filter((item) => item.preview !== null);

  /**
   * 视觉重抓：调用方（Popconfirm）已确认"截图会发给当前配置的模型"，这里只发请求。
   *
   * 目标地址只从**这一行自己的来源**里取（详情 → 来源 → 所属那条输入），
   * 绝不退回输入框里的整段文本——多行粘贴时那是一串链接，不是 URL。
   */
  const requestVisual = async (rowKey: number) => {
    const row = rows.find((candidate) => candidate.key === rowKey);
    if (!row) return;
    const source = resolveRowSource(row, items);
    if (!source) {
      message.warning(t("jobsImport.error.rowNoSource"));
      return;
    }
    const fields: Record<string, string> = {};
    if (row.data?.title) fields.title = row.data.title;
    if (row.data?.company) fields.company = row.data.company;
    const outcome = await visual.request({
      batchId: row.batchId,
      rowKey: row.key,
      sourceItemId: row.sourceItemId,
      url: source.url,
      label: row.data?.title?.trim() || t("jobsImport.preview.untitled"),
      // 视觉重抓是「浏览器截图 → 识图」的独立链路（15B.1）：即使用户把抓取方式选了
      // DeepSeek，这一步仍走浏览器截图，不让一个不返回截图的抓取档混进来。
      engine: engine === "deepseek" ? "browser" : engine,
      fields,
      current: { ...(row.data ?? {}) },
    });
    // `stale`（旧批次 / 同行更新的一次请求 / 已关闭）不弹提示：那条结果已经不属于当前界面。
    if (outcome.status === "failed") message.error(outcome.error || t("jobsImport.visual.failed"));
  };

  const applyVisual = (review: VisualReview) => {
    const row = rows.find((candidate) => candidate.key === review.rowKey);
    const current = visual.reviews.find((candidate) => candidate.requestId === review.requestId);
    // 应用前再校验一次归属：行被删了、换了批次、或被同行新请求取代 → 这条结果没有归属。
    if (!row || !current || row.batchId !== review.batchId) {
      visual.settle(review.requestId);
      message.info(t("jobsImport.visual.discarded"));
      return;
    }
    const merged = mergeVisualReview(row, review);
    batch.replaceRow(merged.row);
    // 有字段因为"请求发出后被改过"而保留用户的值：卡片转成摘要并标出来，别让用户以为没生效。
    visual.settle(review.requestId, { applied: merged.applied, kept: merged.kept });
    message.success(
      merged.kept.length > 0
        ? t("jobsImport.visual.appliedKept", { count: merged.kept.length })
        : t("jobsImport.visual.applied"),
    );
  };

  const discardVisual = (review: VisualReview) => {
    visual.settle(review.requestId);
    message.info(t("jobsImport.visual.discarded"));
  };

  const removeRow = (key: number) => {
    batch.removeRow(key);
    // 行没了，它的待审阅结果也没有归属了（否则卡片会指向一个不存在的岗位）。
    visual.dropForRow(key);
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
      visual.reset();
      resetInput();
      // 导入成功：输入草稿留着只会让下一次打开恢复一批已经导过的链接。
      clearJobUrlImportDraft();
      onClose();
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
    }
  };

  const failedCount = items.filter((item) => item.status === "failed").length;
  // 抓取结束后把参数与逐链接进度收成一行摘要；有失败链接或非法行时保持展开——
  // 失败与"第 N 行不是链接"必须当场看得见，收起来等于让用户自己去找。
  const collapseSource =
    rows.length > 0 && !batch.running && failedCount === 0 && invalid.length === 0;
  const sourceCount = new Set(items.map((item) => item.lineNo)).size;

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
      <ImportUrlSourceSummary
        items={items}
        doneCount={batch.doneCount}
        running={batch.running}
        failedCount={failedCount}
        sourceCount={sourceCount}
        jobCount={rows.length}
        onCancel={cancelBatch}
        onRetryItem={(id) => batch.retryItem(id)}
        onRetryFailed={() => batch.retryFailed()}
        collapsed={collapseSource}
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
          deepseekReady={deepseekReady}
          onConfigureDeepseek={configureDeepseek}
        />
      </ImportUrlSourceSummary>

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

      {visual.reviews.map((review) => (
        <ImportUrlVisualReview
          key={review.requestId}
          review={review}
          onApply={() => applyVisual(review)}
          onDiscard={() => discardVisual(review)}
          onClose={() => visual.settle(review.requestId)}
        />
      ))}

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
        <ImportUrlResultList
          rows={rows}
          items={items}
          selectedKeys={selectedKeys}
          onSelectedChange={setSelectedKeys}
          onEdit={batch.editRow}
          onRemove={removeRow}
          onVisualRecapture={(key) => void requestVisual(key)}
          visualBusyKeys={visual.busyKeys}
          // 只有"还没应用"的结果算待审阅；已应用的卡片是摘要，不该再给行贴标记。
          reviewKeys={visual.reviews
            .filter((review) => !review.outcome)
            .map((review) => review.rowKey)}
        />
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
