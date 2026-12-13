// SPDX-License-Identifier: Apache-2.0
/** 简历中心：生成历史列表、收藏、预览与导出。 */
import { Alert, App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  deleteResume,
  getResume,
  renameResume,
  updateResumeFavorite,
  updateResumeNote,
} from "../api/resumes";
import { diffResume } from "../api/resumeWriting";
import ResumeBatchToolbar from "./resumes/ResumeBatchToolbar";
import ErrorState from "../components/common/ErrorState";
import { useBatchSelection } from "../hooks/useBatchSelection";
import ManualResumeModal from "../features/resume/list/ManualResumeModal";
import ResumeDetailModal from "../features/resume/list/ResumeDetailModal";
import { registerNewResumeHandler } from "../features/shortcuts/runtimeTargets";
import { computeFieldDiff } from "../utils/resumeFieldDiff";
import type { DiffViewData } from "../types/resumeFieldDiff";
import type { ResumeBrief } from "../types";
import { groupResumeIds } from "../features/resume/list/resumeGroups";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import ResumeResultList from "./resumes/ResumeResultList";
import {
  readExpandedGroupKeys,
  writeExpandedGroupKeys,
} from "../features/resume/list/expandedGroups";
import DeliveryArchiveModal from "../features/resume/delivery/DeliveryArchiveModal";
import ResumeRenameModal from "./resumes/ResumeRenameModal";
import ResumeNoteModal from "./resumes/ResumeNoteModal";
import ResumeDiffModal from "./resumes/ResumeDiffModal";
import { useSelectAllResumes } from "./resumes/useSelectAllResumes";
import { useResumeBatchActions } from "./resumes/useResumeBatchActions";
import { buildResumeBatchRowActions } from "./resumes/resumeBatchActions";
import BatchConfigModal from "../features/batch/BatchConfigModal";
import ResumeFilterBar from "./resumes/ResumeFilterBar";
import { useResumesPageView } from "./resumes/useResumesPageView";

/** 本模块消费的深链参数（登记在 `utils/deepLinks.ts`，守卫双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = ["resume_id", "workbench", "create"];

export default function ResumesPage() {
  useLocale();
  const navigate = useNavigate();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const { message } = App.useApp();
  // 批量选择：勾选若干份简历后一次删除（全部进回收站，可恢复）。
  const batch = useBatchSelection<number>();
  /**
   * 筛选 / 分页 / 排序 / 折叠切片都在 `useResumesPageView` 里（页面本体守住 500 行预算）。
   * 两套排序状态并存的口径见该文件头：`sortState` 给服务端（平铺表列头），
   * `groupSortState` 给折叠视图的本地组级排序。
   */
  const view = useResumesPageView();
  const {
    keyword,
    jobId,
    hasJobFilter,
    // 公司筛选（001）：URL 的 company / company_empty 合成值，页面只负责往下传。
    companyFilter,
    company,
    companyEmpty,
    page,
    pageSize,
    sortState,
    groupSortState,
    sortChanged,
    pageGroups,
    totalGroups,
    loadedItems,
    versionNumbers,
    flatPageItems,
    grouped,
    folded,
    loading,
    reload,
    patchResume,
    error,
    setPage,
    setPageSize,
    applyKeyword,
    applyJobFilter,
    applyCompanyFilter,
    applyHasJobFilter,
    applySort,
    applyGroupSort,
    resetSort,
  } = view;
  // 新建手写简历（R8）：以前只能从岗位页或「我的资料」进，简历中心自己没有入口。
  const [manualOpen, setManualOpen] = useState(false);

  // 深链 ?resume_id=（RF-11 搜索直开）：挂载时读一次，数字有效才打开详情；
  // 关闭详情时把参数从 URL 移除（replace，不打历史）。镜像 JobsPage 的 job_id 模式。
  const [previewId, setPreviewId] = useState<number | null>(() => {
    const raw = searchParams.get("resume_id");
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  });
  // 新建 → 前往制作台：只作用于**这一次**打开（关掉详情就复位，见 onClose）。
  const [autoWorkbench, setAutoWorkbench] = useState(() => searchParams.get("workbench") === "1");
  const resumeIdParam = searchParams.get("resume_id");
  const workbenchParam = searchParams.get("workbench");
  const createParam = searchParams.get("create");
  // The route may change while this page stays mounted, such as opening a resume from the guide.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const id = Number(resumeIdParam);
    const validId = Number.isInteger(id) && id > 0 ? id : null;
    setPreviewId(validId);
    setAutoWorkbench(validId !== null && workbenchParam === "1");
  }, [resumeIdParam, workbenchParam]);
  useEffect(() => {
    if (createParam !== "1") return;
    setManualOpen(true);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("create");
        return next;
      },
      { replace: true },
    );
  }, [createParam, setSearchParams]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const [pendingFavoriteIds, setPendingFavoriteIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const pendingFavoriteIdsRef = useRef<Set<number>>(new Set());
  const [renameTarget, setRenameTarget] = useState<ResumeBrief | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [noteTarget, setNoteTarget] = useState<ResumeBrief | null>(null);
  const [noteValue, setNoteValue] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [diffBase, setDiffBase] = useState<ResumeBrief | null>(null);
  const [diffAgainstId, setDiffAgainstId] = useState<number | null>(null);
  const [diffResult, setDiffResult] = useState<DiffViewData | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  /**
   * 展开的组持久化：沿用 `resumeforge.*.v1` 惯例，坏 JSON 由 expandedGroups 容错成
   * 「全部折叠」，不会让列表打不开。
   */
  const [expandedKeys, setExpandedKeysState] = useState<string[]>(() => readExpandedGroupKeys());
  const setExpandedKeys = useCallback((keys: string[]) => {
    setExpandedKeysState(keys);
    writeExpandedGroupKeys(keys);
  }, []);

  useEffect(() => {
    if (error) message.error(error);
  }, [error, message]);

  // 跨页全选（对齐岗位广场）：按当前筛选拉全部 id，批量删除仍受后端 5000 上限裁决。
  // R8：把「新建简历」与「翻页」登记给快捷键系统（离开页面即注销）。
  useEffect(() => {
    registerNewResumeHandler(() => setManualOpen(true));
    return () => registerNewResumeHandler(null);
  }, []);

  const { selectAllPages, selectAllPagesLoading } = useSelectAllResumes({
    keyword,
    jobId,
    hasJobFilter,
    // 公司筛选也必须传下去：否则"全选全部简历"会选中列表里看不见的简历（001 验收）。
    company,
    companyEmpty,
    setSelectedIds: batch.setSelected,
  });

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteResume(id);
        message.success(t("resumesPage.toast.movedToTrash"));
        void reload();
      } catch (err) {
        message.error(err instanceof Error ? err.message : t("resumesPage.error.deleteFailed"));
      }
    },
    [message, reload],
  );

  /**
   * 收藏：**乐观改写 + 单条合并**，不再 `await reload()`（#04）。
   *
   * 原来的做法是收藏成功就整表重拉（`useGroupedResumes` 每次最多补 20 页 2000 条），
   * 列表被重新请求一遍、所有行拿到新引用，整表闪一次 loading。现在：
   * 1. 立刻把这一条的 `favorite` 翻过来（星标即时反馈）；
   * 2. 请求回来后**只合并** `favorite / favorited_at`（PATCH 返回的是 `ResumeOut`，
   *    字段比列表项多，整对象替换会丢列表侧字段）；
   * 3. 失败按原值回滚 + toast。
   */
  const toggleFavorite = useCallback(
    async (record: ResumeBrief) => {
      // 同一行连点直接忽略；不同行可以并发——不再让整列星标为一条请求一起变灰（#6）。
      if (pendingFavoriteIdsRef.current.has(record.id)) return;
      pendingFavoriteIdsRef.current.add(record.id);
      setPendingFavoriteIds(new Set(pendingFavoriteIdsRef.current));
      const next = !record.favorite;
      patchResume(record.id, { favorite: next });
      try {
        const updated = await updateResumeFavorite(record.id, next);
        // 服务端返回的是 `ResumeOut`：列表侧类型没声明 `favorited_at`，但接口确实返回它。
        const merged = updated as { favorite: boolean; favorited_at?: string | null };
        patchResume(record.id, {
          favorite: merged.favorite,
          favorited_at: merged.favorited_at ?? null,
        });
      } catch (err) {
        patchResume(record.id, { favorite: record.favorite });
        message.error(
          err instanceof Error ? err.message : t("resumesPage.error.favoriteUpdateFailed"),
        );
      } finally {
        pendingFavoriteIdsRef.current.delete(record.id);
        setPendingFavoriteIds(new Set(pendingFavoriteIdsRef.current));
      }
    },
    [message, patchResume],
  );

  const batchActions = useResumeBatchActions({
    selectedIds: batch.selectedIds,
    exitSelecting: batch.exitSelecting,
    onDeleted: () => void reload(),
  });
  const batchRowActions = buildResumeBatchRowActions(
    batchActions.handleBatchAction,
    batch.selectedCount === 0 || batchActions.exporting,
  );

  /**
   * 选区摘要（#6）：从折叠表表头搬到批量栏。只数**多版本组**——用户勾一行却看到
   * 计数从 1 跳到 N，这句话就是解释；别的页的组结构本地拿不到，只统计当前页。
   * 页面本来就有 `pageGroups` 与 `batch.selectedIds`，不需要表格再把话传回来。
   */
  const wholeGroupCount = pageGroups.filter(
    (group) =>
      group.versionCount > 1 && groupResumeIds(group).every((id) => batch.selectedIds.has(id)),
  ).length;
  const batchSummary =
    batch.selectedCount > 0
      ? wholeGroupCount > 0
        ? t("resumesPage.list.group.selectionSummary", {
            count: batch.selectedCount,
            groups: wholeGroupCount,
          })
        : t("resumesPage.list.group.selectionSummaryPlain", { count: batch.selectedCount })
      : undefined;

  const confirmRename = async () => {
    if (!renameTarget || renaming) return;
    const title = renameValue.trim();
    if (!title) {
      message.warning(t("resumesPage.rename.required"));
      return;
    }
    setRenaming(true);
    try {
      const updated = await renameResume(renameTarget.id, title);
      // 就地写回标题与修改时间（#05）：`reload()` 会把整表打成 loading 态，
      // 而用户改的只是这一行的名字。`updated_at` 变了，分组/排序这里会跟着重算。
      patchResume(renameTarget.id, {
        title: updated.title,
        updated_at: updated.updated_at ?? null,
      });
      message.success(t("resumesPage.rename.done"));
      setRenameTarget(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("resumesPage.rename.failed"));
    } finally {
      setRenaming(false);
    }
  };

  const selectDiffAgainst = async (againstId: number) => {
    setDiffAgainstId(againstId);
    if (!diffBase) return;
    setDiffLoading(true);
    try {
      // 同时取两份完整 content 在前端做字段级对比；后端源码 diff 仍保留，用于统计与「查看原始差异」兜底。
      const [base, against, raw] = await Promise.all([
        getResume(diffBase.id),
        getResume(againstId),
        diffResume(diffBase.id, againstId),
      ]);
      const field = computeFieldDiff(base.content, against.content, base.title, against.title);
      setDiffResult({ raw, field });
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("resumesPage.diff.failed"));
    } finally {
      setDiffLoading(false);
    }
  };

  const confirmNote = async () => {
    if (!noteTarget || savingNote) return;
    setSavingNote(true);
    try {
      const updated = await updateResumeNote(noteTarget.id, noteValue);
      // 就地写回备注（#05）：与重命名同一条理由——不为了一个字段重拉整张列表。
      patchResume(noteTarget.id, { note: updated.note, updated_at: updated.updated_at ?? null });
      message.success(t("resumesPage.note.saved"));
      setNoteTarget(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("resumesPage.note.saveFailed"));
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div>
      {archiveOpen && (
        <DeliveryArchiveModal
          onClose={() => setArchiveOpen(false)}
          // 深链 ?resume_id= / 刚打开的详情：直接展示这份简历的交付原件。
          resumeId={previewId}
          // 全局入口没有"当前简历"上下文：把当前页列表交给弹层，用户可在这里选任意
          // 一份简历查看/删除归档的原件（W19 真实入口，不再只靠测试传 resumeId）。
          resumeOptions={loadedItems.map((item) => ({
            value: item.id,
            label: item.title,
          }))}
        />
      )}
      <ManualResumeModal
        job={null}
        open={manualOpen}
        // T12：保存成功后 `resumeListEvents` 广播会让下面 useApi 重取；
        // 关闭弹窗（含取消）不再无条件 reload——那是白跑一次请求。
        onClose={() => setManualOpen(false)}
        // 「前往简历制作台」：先建一份空白简历，再直接把详情弹窗打开到制作台那一屏。
        // 没有这一步的话，用户建完还要经过"打开列表项 → 点放大 → 进制作台"三次点击。
        onOpenWorkbench={(resumeId) => {
          setManualOpen(false);
          setAutoWorkbench(true);
          setPreviewId(resumeId);
        }}
      />
      <ResumeFilterBar
        keyword={keyword}
        jobId={jobId}
        companyFilter={companyFilter}
        hasJobFilter={hasJobFilter}
        // 「恢复默认排序」只看"当前屏幕上那套排序"是否离开默认：折叠视图归组级排序，
        // 平铺视图归服务端排序。谁在屏幕上就复位谁（见 useResumesPageView 的 sortChanged）。
        sortChanged={sortChanged}
        onNewResume={() => setManualOpen(true)}
        onOpenArchive={() => setArchiveOpen(true)}
        onCompanyFilterChange={applyCompanyFilter}
        // 岗位深链标签的清除只删 job_id（公司 / 关键词 / 关联关系原样保留）。
        onJobFilterClear={() => applyJobFilter(undefined)}
        onKeywordCommit={applyKeyword}
        onHasJobFilterChange={applyHasJobFilter}
        onSortReset={resetSort}
      />
      <ResumeBatchToolbar
        selecting={batch.selecting}
        count={batch.selectedCount}
        // 全选的计数必须是**简历份数**，不是折叠视图的组数：公司筛选下常有
        // 「1 个岗位 · 11 份简历」，写「共 1 个」会让用户以为只能选到 1 份
        // （QA 2026-12-04 实测的界面自相矛盾）。
        total={loadedItems.length}
        summary={batchSummary}
        selectAllLoading={selectAllPagesLoading}
        exporting={batchActions.exporting}
        onSelectAll={() => {
          // 折叠视图也允许跨页全选：按钮本身写的是「全选全部简历」，命中集合与
          // 列表（以及 `/api/resumes/ids` 的筛选口径）一致；选区摘要会说清
          // 「已选 N 份（含 M 个整组岗位）」。此前在折叠态直接拒绝，等于把
          // 公司筛选场景下唯一的全选入口封死（001 验收要求该集合与列表一致）。
          void selectAllPages();
        }}
        onAction={batchActions.handleBatchAction}
        onExit={batch.exitSelecting}
      />
      {/* 导出的「本次参数」弹窗：不随多选态卸载，确认后请求仍在跑时也能正常收起。 */}
      <BatchConfigModal mode="export" {...batchActions.configModal} />
      {error ? (
        <ErrorState description={error} onRetry={() => void reload()} />
      ) : (
        <ResumeResultList
          data={{ items: flatPageItems, total: loadedItems.length }}
          loading={loading}
          batch={batch}
          pendingFavoriteIds={pendingFavoriteIds}
          page={page}
          setPage={setPage}
          pageSize={pageSize}
          setPageSize={setPageSize}
          toggleFavorite={toggleFavorite}
          remove={remove}
          setPreviewId={setPreviewId}
          setRenameTarget={setRenameTarget}
          setRenameValue={setRenameValue}
          setNoteTarget={setNoteTarget}
          setNoteValue={setNoteValue}
          setDiffBase={setDiffBase}
          setDiffAgainstId={setDiffAgainstId}
          setDiffResult={setDiffResult}
          sortState={sortState}
          onSortChange={applySort}
          navigate={navigate}
          batchActions={batchRowActions}
          groups={pageGroups}
          folded={folded}
          totalGroups={totalGroups}
          resumeCount={loadedItems.length}
          groupSortState={groupSortState}
          onGroupSortChange={applyGroupSort}
          expandedKeys={expandedKeys}
          setExpandedKeys={setExpandedKeys}
        />
      )}
      {grouped?.truncated && (
        <Alert
          className="resume-group-capped"
          type="info"
          showIcon
          title={t("resumes.list.capped")}
        />
      )}
      <ResumeDetailModal
        recordId={previewId}
        // 只在"新建 → 前往制作台"那一次为 true；关掉详情就复位，下次从列表点开
        // 仍然停在预览（用户要看的是这一份长什么样）。
        autoOpenWorkbench={autoWorkbench}
        onClose={() => {
          setPreviewId(null);
          setAutoWorkbench(false);
          // 深链参数随关闭一起清掉（replace，不打历史）；列表页点击打开的不带参数，
          // 删除一个不存在的键是无操作。
          setSearchParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              next.delete("resume_id");
              next.delete("workbench");
              return next;
            },
            { replace: true },
          );
        }}
      />
      <ResumeRenameModal
        open={renameTarget !== null}
        value={renameValue}
        confirmLoading={renaming}
        onChange={setRenameValue}
        onCancel={() => {
          if (!renaming) setRenameTarget(null);
        }}
        onOk={() => void confirmRename()}
      />
      <ResumeNoteModal
        open={noteTarget !== null}
        value={noteValue}
        confirmLoading={savingNote}
        onChange={setNoteValue}
        onCancel={() => {
          if (!savingNote) setNoteTarget(null);
        }}
        onOk={() => void confirmNote()}
      />
      <ResumeDiffModal
        diffBase={diffBase}
        diffAgainstId={diffAgainstId}
        diffResult={diffResult}
        diffLoading={diffLoading}
        items={loadedItems}
        // #1：版号在页面按分页前的分组算好再传下去，对比弹窗不自己猜。
        versionNumbers={versionNumbers}
        onSelect={(value) => void selectDiffAgainst(value)}
        onClose={() => {
          if (!diffLoading) setDiffBase(null);
        }}
      />
    </div>
  );
}
