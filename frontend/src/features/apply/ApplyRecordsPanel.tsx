// SPDX-License-Identifier: Apache-2.0
/**
 * 投递记录：按**投递批次**分组展示，并对失败/跳过的条目单独重投。
 *
 * 一次「开始投递」= 一个批次（一次投了好几个岗位时，这几条记录天然同属一组）。
 * 界面把每个批次折叠成一行（批次时间 + 结果统计），点击展开看组内每条记录；
 * 关键词/结果筛选作用在**记录**上——没有命中记录的批次整体不出现。
 *
 * B4 按需加载：初次分组请求传 `include_items=false`（批次只带 matched_count），
 * 展开某个批次时才分页拉取明细（`/records/batches/{id}/items`），已拉取的页缓存在
 * 本组件 state 里、折叠不丢；列表翻页/筛选/删除后缓存作废并按需重拉。
 *
 * 记录只保存展示快照（岗位、公司、简历名、招呼语），不含完整个人资料——失败条目带上
 * 后端给的中文分类说明与可操作诊断，用户可以直接把这条信息回传给我们定位站点改版。
 */
import { App, Pagination, Typography } from "antd";
import LoadingBlock from "../../components/common/LoadingBlock";
import EmptyState from "../../components/common/EmptyState";
import { useCallback, useEffect, useRef, useState } from "react";
import ApplyRecordDetailDrawer from "./ApplyRecordDetailDrawer";
import ApplyRecordsToolbar from "./ApplyRecordsToolbar";
import ApplyStaleBanner from "./ApplyStaleBanner";
import ApplyStoppingPointTip from "./insights/ApplyStoppingPointTip";
import BatchGroup from "./ApplyRecordsBatchGroup";
import { buildApplyRecordColumns } from "./applyRecordColumns";
import {
  batchDeleteRecords,
  deleteRecord,
  deleteRecordBatch,
  getApplyRecord,
  listRecordBatches,
  retryFailedRecords,
  retryRecord,
} from "../../api/apply";
import { ApiError } from "../../api/client";
import { useApi } from "../../hooks/useApi";
import { useApplyBatchItems } from "../../hooks/useApplyBatchItems";
import BatchActionBar from "../../components/common/BatchActionBar";
import BatchDeleteButton from "../../components/common/BatchDeleteButton";
import type { ApplyRecord, ApplyRecordBatch, ApplyTask, Page } from "../../types";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  disabled: boolean;
  onRetried: (task: ApplyTask) => void;
  /**
   * #14F 页头漏斗条下钻：要预设的结果筛选（空 = 不过滤）。
   * 与 `presetNonce` 一起用——只有 nonce 变了才覆盖用户当前的筛选，避免与手动筛选打架。
   */
  presetResult?: string;
  /** 每次下钻自增；不传表示没有下钻来源。 */
  presetNonce?: number;
  /**
   * #36：深链 `?record=N` —— 挂载后按 id 取单条并直接打开抽屉（null = 没有深链）。
   * 取不到（已删）时 toast 并把 URL 参数清掉，停在列表。
   */
  initialRecordId?: number | null;
  /** 深链那一条已删 / 抽屉关闭时调用：由页面把 URL 上的 record 参数 replace 掉。 */
  onInitialRecordDone?: () => void;
}

const BATCH_PAGE_SIZE = 10;

export default function ApplyRecordsPanel({
  disabled,
  onRetried,
  presetResult,
  presetNonce,
  initialRecordId = null,
  onInitialRecordDone,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const { message } = App.useApp();
  const [keyword, setKeyword] = useState("");
  // 搜索框受控镜像：点 × 清空时立即把筛选也清掉——之前非受控时清空后列表仍按
  // 旧关键词过滤（这里 keyword 只来自本组件，镜像仅承担受控化）。
  // Compiler 规范：镜像同步用渲染期守卫式调整。
  const [searchText, setSearchText] = useState("");
  const [prevKeyword, setPrevKeyword] = useState(keyword);
  if (prevKeyword !== keyword) {
    setPrevKeyword(keyword);
    setSearchText(keyword);
  }
  const [result, setResult] = useState("");
  // #39：按失败分类筛选（与后端 records/grouped 的 query 参数同名同义）。
  const [failureCategory, setFailureCategory] = useState("");
  const [page, setPage] = useState(1);
  const [retrying, setRetrying] = useState<number | null>(null);
  // #39：「只重试这 N 条」进行中的批次 id（按钮 loading 用）。
  const [retryingFailed, setRetryingFailed] = useState<number | null>(null);
  const [detail, setDetail] = useState<ApplyRecord | null>(null);

  // #36：深链 `?record=N` 只取这一条。依赖只有 id：宿主重渲染（inline 回调换引用）不会
  // 重复请求。**不要**在 effect 开头用 ref 标记"已处理"——StrictMode 会 cleanup 掉第一次、
  // 再跑第二次，ref 相同就让第二次直接 return，结果抽屉永远打不开（#18 踩过同一个坑）。
  // `message` 同理走 ref：App.useApp() 的实例换引用不该让已发出的请求作废。
  const doneRef = useRef(onInitialRecordDone);
  const messageRef = useRef(message);
  // React 19 禁止在渲染期写 ref；放到 effect 里，且声明在取数 effect 之前（effect 按序执行）。
  useEffect(() => {
    doneRef.current = onInitialRecordDone;
    messageRef.current = message;
  });
  useEffect(() => {
    if (initialRecordId == null) return;
    let cancelled = false;
    void getApplyRecord(initialRecordId)
      .then((record) => {
        if (!cancelled) setDetail(record);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const missing = err instanceof ApiError && err.status === 404;
        messageRef.current.error(
          missing
            ? t("applyRecords.error.recordMissing")
            : err instanceof Error
              ? err.message
              : t("applyRecords.error.recordLoadFailed"),
        );
        // 取不到就把参数清掉，停在列表（照 useTrackerTrackFocus 的 404 分支）。
        doneRef.current?.();
      });
    return () => {
      cancelled = true;
    };
  }, [initialRecordId]);
  // 当前展开的批次 id 集合（分组展示：点击组头展开/收起）。
  const [expanded, setExpanded] = useState<number[]>([]);
  // 批内明细的多选：多选范围＝展开批次的明细表，按批次各存一份选区。
  const [selectingBatches, setSelectingBatches] = useState<number[]>([]);
  const [selectedByBatch, setSelectedByBatch] = useState<Record<number, number[]>>({});

  const { data, loading, error, reload } = useApi<Page<ApplyRecordBatch>>(
    () =>
      listRecordBatches({
        keyword,
        result,
        failure_category: failureCategory,
        page,
        page_size: BATCH_PAGE_SIZE,
        include_items: false,
      }),
    [keyword, result, failureCategory, page],
  );

  useEffect(() => {
    if (error) message.error(error);
  }, [error, message]);

  // #14F 下钻：nonce 变化才算"新的一次下钻"，之后再手动改筛选不会被它反复覆盖。
  const [appliedNonce, setAppliedNonce] = useState<number | undefined>(undefined);
  if (presetNonce !== undefined && presetNonce !== appliedNonce) {
    setAppliedNonce(presetNonce);
    setResult(presetResult ?? "");
    setPage(1);
  }

  const onBatchError = useCallback((error: string) => void message.error(error), [message]);
  const { batchItems, fetchBatchItems } = useApplyBatchItems(
    data,
    keyword,
    result,
    failureCategory,
    expanded,
    onBatchError,
  );

  const retry = async (record: ApplyRecord) => {
    setRetrying(record.id);
    try {
      const task = await retryRecord(record.id);
      message.success(t("applyRecords.toast.retried"));
      onRetried(task);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("applyRecords.error.retryFailed"));
    } finally {
      setRetrying(null);
    }
  };

  /**
   * #39「只重试这 N 条」：把本批里命中当前筛选的失败记录一起重投。
   *
   * 只传筛选条件（keyword/result/failure_category），由服务端按同一套筛选选出可重投的
   * 记录——组头显示的 N 与真正重投的条数因此一定对得上。
   */
  const retryFailed = async (batch: ApplyRecordBatch) => {
    setRetryingFailed(batch.id);
    try {
      const { retried, task } = await retryFailedRecords({
        task_id: batch.id,
        keyword,
        result,
        failure_category: failureCategory,
      });
      message.success(t("applyRecords.toast.retriedFailed", { count: retried }));
      onRetried(task);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("applyRecords.error.retryFailedBatch"));
    } finally {
      setRetryingFailed(null);
    }
  };

  const toggleBatch = (batchId: number) => {
    setExpanded((prev) =>
      prev.includes(batchId) ? prev.filter((id) => id !== batchId) : [...prev, batchId],
    );
  };

  /** 删单条。**软删**：进回收站，可恢复；同时从统计与每日上限里去掉。 */
  const removeRecord = async (record: ApplyRecord) => {
    try {
      await deleteRecord(record.id);
      // 详情抽屉正开着这一条时一并关掉——否则会留着一份已经不存在的数据。
      if (detail?.id === record.id) setDetail(null);
      message.success(t("applyRecords.toast.movedToTrash"));
      await reload();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("applyRecords.error.deleteFailed"));
    }
  };

  /** 删整批。**只删记录、不删批次**：批次是分组键，删掉整组会消失、统计也会跳变。 */
  const removeBatch = async (batch: ApplyRecordBatch) => {
    try {
      await deleteRecordBatch(batch.id);
      setExpanded((prev) => prev.filter((id) => id !== batch.id));
      if (detail?.task_id === batch.id) setDetail(null);
      message.success(t("applyRecords.toast.movedToTrash"));
      await reload();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("applyRecords.error.deleteFailed"));
    }
  };

  const enterBatchSelect = (batchId: number) => {
    setSelectingBatches((prev) => (prev.includes(batchId) ? prev : [...prev, batchId]));
    setSelectedByBatch((prev) => ({ ...prev, [batchId]: [] }));
  };

  const exitBatchSelect = (batchId: number) => {
    setSelectingBatches((prev) => prev.filter((id) => id !== batchId));
    setSelectedByBatch((prev) => {
      const next = { ...prev };
      delete next[batchId];
      return next;
    });
  };

  /** 批量删除勾选的明细（软删）。失败时保留选择可直接重试（对齐知识库页，PR-14）；
   *  成功后 reload，明细缓存作废、展开中的批次自动重拉。 */
  const removeBatchSelected = async (batch: ApplyRecordBatch) => {
    const ids = selectedByBatch[batch.id] ?? [];
    if (ids.length === 0) return;
    try {
      const { deleted } = await batchDeleteRecords(ids);
      message.success(t("applyRecords.toast.batchDeleted", { count: deleted }));
      exitBatchSelect(batch.id);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("applyRecords.error.batchDeleteFailed"));
      return;
    }
    await reload();
  };

  const recordColumns = buildApplyRecordColumns({
    disabled,
    retryingId: retrying,
    onRetry: (record) => void retry(record),
    onRemove: (record) => void removeRecord(record),
    onOpenDetail: setDetail,
  });

  const batches = data?.items ?? [];
  const total = data?.total ?? 0;

  /** 某个批次多选模式的操作条：全选当前页明细 + 批量删除（确认文案带数量）。 */
  const batchToolbarFor = (batch: ApplyRecordBatch) => {
    const selected = selectedByBatch[batch.id] ?? [];
    const pageIds = (batchItems[batch.id]?.items ?? []).map((item) => item.id);
    return (
      <BatchActionBar
        count={selected.length}
        onExit={() => exitBatchSelect(batch.id)}
        pageSelectAll={{
          allSelected: pageIds.length > 0 && pageIds.every((id) => selected.includes(id)),
          someSelected: pageIds.some((id) => selected.includes(id)),
          onToggle: (checked) =>
            setSelectedByBatch((prev) => {
              const next = new Set(prev[batch.id] ?? []);
              for (const id of pageIds) {
                if (checked) next.add(id);
                else next.delete(id);
              }
              return { ...prev, [batch.id]: [...next] };
            }),
        }}
      >
        <BatchDeleteButton
          count={selected.length}
          noun={t("applyRecords.deleteNoun")}
          onDelete={() => void removeBatchSelected(batch)}
        />
      </BatchActionBar>
    );
  };

  return (
    <div className="apply-records-panel">
      {/* #14C 静默提醒：7 天以上没有回音的记录（0 条时不渲染）。 */}
      <ApplyStaleBanner />
      {/* #15E 边际收益停止线：`past` 才出黄条 + 两个动作，`ok` 整条不渲染。 */}
      <ApplyStoppingPointTip />
      {/* 重试仍会走去重与每日上限（#35E）：原来只在按钮悬停里，用户容易以为重试能绕过上限。 */}
      <Typography.Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
        {t("applyRecords.retryHint")}
      </Typography.Text>
      <ApplyRecordsToolbar
        searchText={searchText}
        result={result}
        failureCategory={failureCategory}
        onFailureCategoryChange={(value) => {
          setFailureCategory(value);
          setPage(1);
        }}
        onSearchTextChange={(value) => {
          setSearchText(value);
          if (value === "" && keyword !== "") {
            setKeyword("");
            setPage(1);
          }
        }}
        onSearch={(value) => {
          setSearchText(value);
          setKeyword(value);
          setPage(1);
        }}
        onResultChange={(value) => {
          setResult(value ?? "");
          setPage(1);
        }}
        onReload={() => void reload()}
      />

      {loading && batches.length === 0 && (
        <div style={{ textAlign: "center", padding: 24 }}>
          <LoadingBlock />
        </div>
      )}
      {!loading && batches.length === 0 && <EmptyState description={t("applyRecords.empty")} />}

      <div className="apply-records-batches">
        {batches.map((batch) => (
          <BatchGroup
            key={batch.id}
            batch={batch}
            expanded={expanded.includes(batch.id)}
            itemsState={batchItems[batch.id]}
            onToggle={() => toggleBatch(batch.id)}
            onItemsPageChange={(itemPage) => void fetchBatchItems(batch.id, itemPage)}
            recordColumns={recordColumns}
            onOpenDetail={setDetail}
            onDeleteBatch={(batch) => void removeBatch(batch)}
            selecting={selectingBatches.includes(batch.id)}
            selectedRecordIds={selectedByBatch[batch.id] ?? []}
            onSelectionChange={(ids) =>
              setSelectedByBatch((prev) => ({ ...prev, [batch.id]: ids }))
            }
            onEnterSelecting={() => enterBatchSelect(batch.id)}
            batchToolbar={selectingBatches.includes(batch.id) ? batchToolbarFor(batch) : undefined}
            /* #39：组头「只重试这 N 条」——N 与明细同一套筛选（后端算好的 retryable_count）。 */
            retryableCount={batch.retryable_count ?? 0}
            retryingFailed={retryingFailed === batch.id}
            onRetryFailed={() => void retryFailed(batch)}
          />
        ))}
      </div>

      {/* 分页器沿用原容器（右对齐）：hideOnSinglePage 与旧行为对齐——只有一页时不出现。 */}
      <div style={{ textAlign: "right", marginTop: 12 }}>
        <Pagination
          current={page}
          total={total}
          pageSize={BATCH_PAGE_SIZE}
          onChange={(next) => setPage(next)}
          hideOnSinglePage
          showSizeChanger={false}
          showTotal={(batchTotal) => t("applyRecords.pagination.total", { count: batchTotal })}
        />
      </div>

      <ApplyRecordDetailDrawer
        record={detail}
        onClose={() => {
          setDetail(null);
          // 深链打开的那一条：关闭时把 URL 上的 record 参数 replace 掉（照搬 resume_id 的模式）。
          if (initialRecordId != null) doneRef.current?.();
        }}
      />
    </div>
  );
}
