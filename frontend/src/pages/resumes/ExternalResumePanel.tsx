// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的「外部简历」区块（第 21 条）：外部简历的列表 + 上传 + 行操作。
 *
 * 挂在简历中心顶部（不新增 Tab、不改页面的筛选/分页/批量选择）：
 *
 * - 列表按「文件行」排（整改 #3）：类型徽标 + 文件名 + 状态副行，岗位/时间各自成列，
 *   详见 `ExternalResumeFileTable.tsx`；
 * - 行操作有「查看文本 / 预览原件 / 文本检查 / 用于面试 / 收藏 / 备注 / 重命名 /
 *   删除」；在线改字与历史版本在详情抽屉里，不挂在列表行上；
 * - 扫描件（没提取到文字）标「未提取到文字」，主操作自动换成「预览原件」，
 *   「用于面试」置灰并说明原因；文本检查只说明"没有文字可查"，绝不显示"检查通过"；
 * - 单条删除是软删（进回收站），直接执行 + 5 秒撤销 Toast；**不删物理文件**；
 * - 批量删除走「右键/⋯ → 批量选择 → 删除所选」：**先弹一次确认**（N 份、可恢复），
 *   批量场景**不叠** 5 秒撤销——一次删十几份时撤销条只会挡住列表。
 *
 * ## T09 补的四件事（R9-1/2/3 + R10）
 *
 * - **排序**：列头三态箭头 → `sort`/`order` 参数**下推服务端**，状态存 URL
 *   （`?sort=name&order=asc`），刷新与分享都保持；默认排序时把参数删干净。
 * - **分页**：条数、页码由 `useExternalResumes` 管（默认 20 / 可选 10·20·50），分页器
 *   **常驻**并显示「共 N 份」；之前"一次取 100 条 + 不分页"超过 100 份会静默丢掉后面的。
 * - **字数/排序刷新**：详情抽屉的写操作（编辑 / 恢复 / 重命名 / 收藏）通过
 *   `onChanged` + `refreshKey`（CONTRACT 第 1 节）把列表打脏，字数与排序位置跟着变。
 * - 文件名可点、左缘白带消失见 `ExternalResumeFileTable`。
 *
 * 组件只做呈现与交互编排：取数/上传/删除在 `useExternalResumes`，详情与文本检查在
 * `ExternalResumeDetailDrawer`，上传表单在 `ExternalResumeUploadModal`。
 */
import { UploadOutlined } from "@ant-design/icons";
import { App, Button, Card, Flex, Space, Tag, Typography } from "antd";
import { useCallback, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { restoreTrashItem } from "../../api/trash";
import type { ExternalResumeItem } from "../../api/externalResumes";
import { setExternalResumeFavorite } from "../../api/externalResumes";
import BatchActionBar from "../../components/common/BatchActionBar";
import BatchDeleteButton from "../../components/common/BatchDeleteButton";
import EmptyState from "../../components/common/EmptyState";
import ErrorState from "../../components/common/ErrorState";
import LoadingBlock from "../../components/common/LoadingBlock";
import type { RowActionItem } from "../../components/common/RowActions";
import ExternalResumeDetailDrawer from "../../features/resume/list/ExternalResumeDetailDrawer";
import ExternalResumeUploadModal from "../../features/resume/list/ExternalResumeUploadModal";
import {
  DEFAULT_PAGE_SIZE,
  useExternalResumes,
} from "../../features/external-resume/useExternalResumes";
import type { ExternalResumeFilters } from "../../features/external-resume/useExternalResumes";
import ExternalResumeFileTable, { parseExternalSort } from "./ExternalResumeFileTable";
import type { ExternalSortState } from "./ExternalResumeFileTable";
import ExternalResumeFiltersBar from "./ExternalResumeFiltersBar";
import { useExternalResumeDeepLink } from "./useExternalResumeDeepLink";
import { useExternalResumeDetail } from "./useExternalResumeDetail";
import { useBatchSelection } from "../../hooks/useBatchSelection";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { mqMax } from "../../theme/breakpoints";

interface Props {
  /**
   * `card`（默认）：自带标题 / 副标题 / 上传按钮的独立卡片，任何页面都能直接嵌。
   * `bare`：**不传 `title`**（因此没有 `.ant-card-head`，见清单 §1.9），标题行与副标题
   * 由本组件渲染在卡片**之外**，上传按钮挂在标题行右端（07-1）。独立页
   * （`/resumes/external`）用这一档；宿主页只保留返回链接。
   *
   * 默认值必须保持 `card`：将来若别处复用面板，默认值不能变成 `bare`，否则外观会被改掉。
   */
  variant?: "card" | "bare";
  filters?: ExternalResumeFilters;
  onFiltersChange?: (filters: ExternalResumeFilters) => void;
}

export default function ExternalResumePanel({
  variant = "card",
  filters = {},
  onFiltersChange,
}: Props) {
  useLocale();
  const navigate = useNavigate();
  const { message, modal, notification } = App.useApp();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  /**
   * 排序状态挂在 **URL**（`?sort=name&order=asc`）而不是组件状态：
   * 刷新、分享链接、从详情退回列表都要保持"我刚才按岗位排的"。非法值由
   * `parseExternalSort` 回落默认，不会把 `?sort=xxx` 原样发给后端换 422。
   */
  const sortState = parseExternalSort(searchParams.get("sort"), searchParams.get("order"));
  // 窄档（#34）：「最近更新」列被隐藏，若当前排序正是 `updated_at`，回落到默认的
  // `created_at`——隐藏列不该继续在后台决定行序，否则用户不知道自己按什么在排。
  const narrow = useMediaQuery(mqMax("narrow"));
  const effectiveSort: ExternalSortState =
    narrow && sortState.field === "updated_at"
      ? { field: "created_at", order: "desc", explicit: sortState.explicit }
      : sortState;
  const {
    items,
    total,
    loading,
    error,
    page,
    pageSize,
    setPage,
    setPageSize,
    reload,
    uploading,
    upload,
    remove,
    removeMany,
    patchItem,
  } = useExternalResumes({ ...filters, sort: effectiveSort.field, order: effectiveSort.order });
  const hasFilters = Boolean(filters.keyword?.trim() || filters.jobId != null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const { detail, openDetail, openJobLink, openDeepLinkedResume, clearDetailFocus, closeDetail } =
    useExternalResumeDetail();
  /**
   * 详情抽屉里的写操作（编辑 / 恢复 / 重命名 / 收藏）都把列表打脏一次：`changeTick` 与
   * 那条的 `file_id` 合成 `refreshKey`（编辑后 `file_id` 变；收藏/重命名只变 tick）。
   */
  const [changeTick, setChangeTick] = useState(0);
  const handleChanged = useCallback(() => {
    setChangeTick((tick) => tick + 1);
    void reload();
  }, [reload]);
  /**
   * 深链 `?resume=<id>`（T31 续）：提醒 / 收藏页 / 求职进度都往这里跳。命中就开详情并把
   * 参数消费掉；不存在的 id **不静默**（规则见 `useExternalResumeDeepLink.ts` 的文档串）。
   */
  const reportMissingResume = useCallback(() => {
    // 用 notification 而不是 message：这条要有说明文字、要能被用户主动关掉（duration 0），
    // 而 message 既不能手动关、也没有第二行放"怎么办"。
    notification.warning({
      // antd v5 起 notification 的标题键是 `title`；`message` 已标 @deprecated，
      // 守卫 `antdDeprecatedProp.test.ts` 会点名。
      title: t("resumesPage.external.deepLinkMissing"),
      description: t("resumesPage.external.deepLinkMissingHint"),
      duration: 0,
      closable: true,
    });
  }, [notification]);
  useExternalResumeDeepLink({ onOpen: openDeepLinkedResume, onMissing: reportMissingResume });
  /** 多选状态机与简历中心共用一份（`useBatchSelection`），入口只有右键与「⋯」两处。 */
  const batch = useBatchSelection<number>();

  const handleUpload = async (
    file: File,
    options: { name: string; jobId: number | null },
  ): Promise<boolean> => {
    try {
      const record = await upload(file, options);
      if (record.has_text) {
        toast.success(t("resumesPage.external.uploaded", { name: record.name }));
      } else {
        // 扫描件不是失败：文件已保存，只是没有文本可检查/可复用。
        toast.warning(t("resumesPage.external.uploadedNoText", { name: record.name }));
      }
      if (hasFilters && onFiltersChange) {
        onFiltersChange({});
        toast.info(t("resumesPage.external.uploadFiltersCleared"));
      }
      return true;
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("resumesPage.external.uploadFailed"));
      return false;
    }
  };

  /**
   * 收藏切换（#33 / T28）：先乐观补丁本地这一条，再写服务端；失败回滚并提示。
   *
   * 不再 `reload()` 整表：收藏只是标记位，整表重载会把当页滚动位置与正在看的行冲掉。
   * 每个 ID 独立锁定，连续点击同一个星标时只发一条请求。
   */
  const [pendingFavoriteIds, setPendingFavoriteIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const pendingFavoriteIdsRef = useRef(new Set<number>());
  const handleToggleFavorite = async (item: ExternalResumeItem): Promise<void> => {
    const pending = pendingFavoriteIdsRef.current;
    if (pending.has(item.id)) return;
    pending.add(item.id);
    setPendingFavoriteIds(new Set(pending));
    const nextFavorite = !item.favorite;
    patchItem(item.id, {
      favorite: nextFavorite,
      favorited_at: nextFavorite ? new Date().toISOString() : null,
    });
    try {
      await setExternalResumeFavorite(item.id, nextFavorite);
    } catch {
      // 回滚到点击前的状态：别让界面显示成"已收藏"而服务端没存上。
      patchItem(item.id, { favorite: item.favorite, favorited_at: item.favorited_at });
      message.error(t("resumesPage.external.favoriteFailed"));
    } finally {
      pending.delete(item.id);
      setPendingFavoriteIds(new Set(pending));
    }
  };

  const handleDelete = async (item: ExternalResumeItem): Promise<void> => {
    try {
      await remove(item.id);
      toast.undo(
        t("resumesPage.external.deleted", { name: item.name }),
        {
          label: t("toast.undo.label"),
          onClick: async () => {
            try {
              await restoreTrashItem("external_resume", item.id);
              toast.success(t("resumesPage.external.restored", { name: item.name }));
              await reload();
            } catch {
              toast.error(t("resumesPage.external.restoreFailed"));
            }
          },
        },
        { key: `undo-external-resume-${item.id}` },
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("resumesPage.external.deleteFailed"));
    }
  };

  const handleUseForInterview = (item: ExternalResumeItem): void => {
    if (!item.has_text) {
      message.warning(t("resumesPage.external.noTextForInterview"));
      return;
    }
    navigate(`/interview?externalResumeId=${item.id}`);
  };

  /**
   * 排序写回 URL：回到默认排序时**删掉**两个参数（与"从没排过"等价，后端默认值就是
   * `created_at desc`）；`replace: true` 让排序不进历史（否则按返回要退好几层）。
   */
  const handleSortChange = (next: ExternalSortState): void => {
    const params = new URLSearchParams(searchParams);
    if (next.explicit) {
      params.set("sort", next.field);
      params.set("order", next.order);
    } else {
      params.delete("sort");
      params.delete("order");
    }
    setSearchParams(params, { replace: true });
  };

  // 分页写回 URL（#36）：翻页写 `?page=`、切条数写 `?page_size=`，默认值删参数。切条数走
  // `setPageSize`（它同时回第 1 页），与翻页分支分开——照抄翻页分支会多发一次请求。
  const handlePagingChange = (nextPage: number, nextSize: number): void => {
    const params = new URLSearchParams(searchParams);
    if (nextSize !== pageSize) {
      setPageSize(nextSize);
      params.delete("page");
      if (nextSize === DEFAULT_PAGE_SIZE) params.delete("page_size");
      else params.set("page_size", String(nextSize));
    } else {
      setPage(nextPage);
      if (nextPage <= 1) params.delete("page");
      else params.set("page", String(nextPage));
    }
    setSearchParams(params, { replace: true });
  };

  /** 详情里那条在**当前页**的 `file_id`（编辑后变了 → 抽屉的历史版本要跟着重取）。 */
  const detailFileId = detail ? (items.find((item) => item.id === detail.id)?.file_id ?? 0) : 0;

  /**
   * 批量删除：**先确认再删**（一次删十几份，误点的代价远大于一次点击）。
   *
   * 与单条删除的差别是撤销：单条用 Toast 上的 5 秒撤销（软删可恢复），批量**不叠**撤销条
   * ——十几份的撤销条会盖住列表，而且"全部恢复"的语义在 Toast 里放不下。确认弹窗里写清
   * 「进回收站可恢复」，用户仍有兜底路径（回收站）。
   */
  const confirmBatchDelete = (): void => {
    if (batch.selectedCount === 0) return;
    const ids = [...batch.selectedIds];
    modal.confirm({
      title: t("resumesPage.external.batchDelete.title", { count: ids.length }),
      content: t("common.note.trashRecovery"),
      okText: t("common.action.delete"),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const { deleted, failed } = await removeMany(ids);
          if (failed === 0) {
            toast.success(t("resumesPage.external.batchDelete.done", { count: deleted }));
          } else if (deleted > 0) {
            // 部分失败要说清两个数字：假装全成功会让用户以为列表刷新出了问题。
            toast.warning(t("resumesPage.external.batchDelete.partial", { done: deleted, failed }));
          } else {
            toast.error(t("resumesPage.external.batchDelete.failed"));
          }
        } catch (err) {
          message.error(
            err instanceof Error ? err.message : t("resumesPage.external.batchDelete.failed"),
          );
        } finally {
          batch.exitSelecting();
        }
      },
    });
  };

  /** 多选态的整行右键（与批量工具条同一组动作：目前只有「删除所选」）。 */
  const batchActions: RowActionItem[] = [
    {
      key: "batch_delete",
      label: t("common.batchBar.deleteSelected"),
      danger: true,
      onClick: confirmBatchDelete,
    },
  ];

  const uploadButton = (
    <Button icon={<UploadOutlined />} loading={uploading} onClick={() => setUploadOpen(true)}>
      {t("resumesPage.external.upload")}
    </Button>
  );

  /**
   * 独立页的标题行（`bare` 变体专用）：标题 + 标签 + 副标题，上传按钮挂在同一行右端。
   *
   * 放在面板里而不是宿主页：按钮要在**列表为空时消失**（只留 `EmptyState` 那一颗），而
   * 条数在 `useExternalResumes` 里。这一行不在 `.ant-card-head` 里，版式约束（§1.9）成立。
   *
   * 对齐：`align="center"`（按钮 40px / 标题 28px，中心线差 0）；改之前按钮单独占一行，
   * 中心比标题低 85px，把列表推下去 77px。
   */
  const bareHeader = (
    <div className="external-resume-header">
      <Flex vertical gap={4}>
        <Flex justify="space-between" align="center" gap={12} wrap>
          <Flex gap={8} align="center" wrap style={{ minWidth: 0 }}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t("resumesPage.external.title")}
            </Typography.Title>
            <Tag style={{ marginInlineEnd: 0 }}>{t("resumesPage.external.tag")}</Tag>
          </Flex>
          {items.length > 0 || hasFilters ? uploadButton : null}
        </Flex>
        <Typography.Text type="secondary">{t("resumesPage.external.subtitle")}</Typography.Text>
      </Flex>
    </div>
  );

  const body = () => {
    if (loading) return <LoadingBlock minHeight={96} />;
    if (error) return <ErrorState description={error} onRetry={() => void reload()} />;
    if (items.length === 0) {
      if (hasFilters)
        return (
          <EmptyState
            description={t("resumesPage.external.noMatches")}
            actionLabel={t("resumesPage.external.clearFilters")}
            onAction={() => onFiltersChange?.({})}
          />
        );
      return (
        <EmptyState
          description={
            <Space orientation="vertical" size={2} style={{ textAlign: "center" }}>
              <Typography.Text>{t("resumesPage.external.empty")}</Typography.Text>
              <Typography.Text type="secondary">
                {t("resumesPage.external.emptyHint")}
              </Typography.Text>
            </Space>
          }
          actionLabel={t("resumesPage.external.upload")}
          onAction={() => setUploadOpen(true)}
        />
      );
    }
    // 文件行表格：呈现与事件转发在 `ExternalResumeFileTable`，这里只把"打开哪个抽屉 /
    // 删哪一份"接上去。`openDetail` 的 tab 就是抽屉的初始页（原件 / 文本 / 检查）。
    return (
      <ExternalResumeFileTable
        items={items}
        loading={loading}
        batch={batch}
        batchActions={batchActions}
        navigate={navigate}
        sortState={effectiveSort}
        onSortChange={handleSortChange}
        // 分页四项合成一个对象透传：本文件贴着 500 行硬线，逐个展开会多三行。
        paging={{ page, pageSize, total, onChange: handlePagingChange }}
        onOpenText={(item) => openDetail(item, "text")}
        onOpenOriginal={(item) => openDetail(item, "original")}
        onOpenCheck={(item) => openDetail(item, "check")}
        onUseForInterview={handleUseForInterview}
        onDelete={(item) => void handleDelete(item)}
        onToggleFavorite={(item) => void handleToggleFavorite(item)}
        pendingFavoriteIds={pendingFavoriteIds}
        // #23：列表行的「重命名 / 关联岗位」都进详情抽屉——动作条在页签上方常驻，
        // 改名弹窗与岗位选择器都在那里，不在列表侧另起一套弹窗。
        onRename={(item) => openDetail(item, "original")}
        onOpenJobLink={openJobLink}
      />
    );
  };

  const content = (
    <Flex vertical gap={12}>
      {onFiltersChange ? (
        <ExternalResumeFiltersBar
          filters={filters}
          onChange={onFiltersChange}
          total={total}
          fallbackToCreated={narrow && sortState.field === "updated_at"}
        />
      ) : null}
      {/* 批量条只在多选态出现（默认观感与改造前一致：没有任何勾选框与工具条）。 */}
      {batch.selecting ? (
        <BatchActionBar
          count={batch.selectedCount}
          pageSelectAll={{
            allSelected: items.length > 0 && items.every((item) => batch.isSelected(item.id)),
            someSelected: batch.selectedCount > 0,
            onToggle: (checked) =>
              batch.selectPage(
                items.map((item) => item.id),
                checked,
              ),
          }}
          pageSelectAllLabelHidden
          onExit={batch.exitSelecting}
        >
          <BatchDeleteButton
            count={batch.selectedCount}
            noun={t("resumesPage.external.title")}
            onDelete={confirmBatchDelete}
          />
        </BatchActionBar>
      ) : null}
      {body()}
    </Flex>
  );

  const modals = (
    <>
      <ExternalResumeUploadModal
        open={uploadOpen}
        uploading={uploading}
        onClose={() => setUploadOpen(false)}
        onSubmit={handleUpload}
      />
      <ExternalResumeDetailDrawer
        resumeId={detail?.id ?? null}
        initialTab={detail?.tab ?? "original"}
        onClose={closeDetail}
        focusJob={detail?.focus === "job"}
        onAutoOpened={clearDetailFocus}
        // CONTRACT 第 1 节：写操作成功后通知列表刷新（字数、排序位置、计数）。
        // 必须幂等：抽屉可能连着调两次（编辑后再恢复），这里只做 `reload()`。
        onChanged={handleChanged}
        // 外部变更信号：编辑/恢复后 `file_id` 变、其它写操作靠 `changeTick` 触发重取。
        refreshKey={`${detail?.id ?? 0}:${detailFileId}:${changeTick}`}
      />
    </>
  );

  // 独立页形态：没有 Card head（清单 §1.9 的硬约束），标题行由本组件渲染在卡片之外，
  // 上传按钮挂在标题行右端（07-1：不再单独占一行、不再把列表推下去 77px）。
  //
  // 标题行与列表卡之间 gap 11 而不是 12：副标题到首行 = 11（间距）+ 1（卡片边框）+
  // 12（卡内边距）= 24px，正好落在验收线上（改之前 77px）。用 12 会多出边框那 1px → 25px。
  if (variant === "bare") {
    return (
      <Flex vertical gap={11}>
        {bareHeader}
        <Card size="small">{content}</Card>
        {modals}
      </Flex>
    );
  }

  return (
    <Card
      size="small"
      title={
        <Space orientation="vertical" size={2}>
          <Space size={8}>
            <Typography.Text strong>{t("resumesPage.external.title")}</Typography.Text>
            <Tag>{t("resumesPage.external.tag")}</Tag>
          </Space>
          <Typography.Text type="secondary" style={{ fontWeight: "normal" }}>
            {t("resumesPage.external.subtitle")}
          </Typography.Text>
        </Space>
      }
      extra={uploadButton}
    >
      {content}
      {modals}
    </Card>
  );
}
