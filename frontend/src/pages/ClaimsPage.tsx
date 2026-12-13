// SPDX-License-Identifier: Apache-2.0
/**
 * 事实台账：把写进简历的每一句话沉淀成可核对、可复核的条目。
 *
 * 页面职责很窄——筛选、展示、把改动交给后端；判断规则（什么状态能进终稿、什么写法
 * 会被追问）全在后端算好随条目下发，前端不自己再判一次。顶部那行"事实基线"读数
 * 直接取 `/api/claims/baseline`，所以界面显示的就是生成简历时真正会用到的东西。
 */
import {
  FileAddOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { App, Button, Input, Pagination, Select, Space, Statistic, Typography } from "antd";
import PageSkeleton from "../components/common/PageSkeleton";
import ErrorState from "../components/common/ErrorState";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  batchDeleteClaims,
  deleteClaim,
  getClaim,
  getClaimBaseline,
  listClaimsPage,
  updateClaim,
} from "../api/claims";
import ClaimCard from "../features/claims/ClaimCard";
import ClaimDraftModal from "../features/claims/ClaimDraftModal";
import ClaimFormModal from "../features/claims/ClaimFormModal";
import { claimMenuItems } from "../features/claims/claimRowMenu";
import { CONFIRMED_STATUS } from "../features/claims/claimPresentation";
import { RowContextMenu } from "../components/common/RowActions";
import { formatErrorGuidance } from "../api/errorGuidance";
import BatchActionBar from "../components/common/BatchActionBar";
import BatchDeleteButton from "../components/common/BatchDeleteButton";
import { useApi } from "../hooks/useApi";
import { useBatchSelection } from "../hooks/useBatchSelection";
import { useToast } from "../hooks/useToast";
import { useDeleteUndo } from "../features/trash/useDeleteUndo";
import type { Claim, ClaimSummary } from "../types";
import { CLAIM_CATEGORIES, VERIFICATION_STATUSES, claimPayload } from "../types";
import { t } from "../i18n";
import { CLAIM_CATEGORY_LABEL_KEYS, VERIFICATION_STATUS_LABEL_KEYS } from "../i18n/enum/claims";
import { StartPanel } from "./drill/StartPanel";
import { useLocale } from "../i18n/i18nContext";
import EmptyState from "../components/common/EmptyState";

/** 列表一页 20 条，与后端 /claims/page 的默认口径一致。 */
const CLAIMS_PAGE_SIZE = 20;

/** 本模块消费的深链参数（与 utils/deepLinks.ts 注册表双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = ["claim_id"];

function parseClaimId(raw: string | null): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export default function ClaimsPage() {
  // 本页用模块级 t()：必须订阅语言变化，否则切语言后整页文案不重渲染。
  useLocale();
  const { message } = App.useApp();
  // 复制提示与删除撤销走同一个 Toast 出口（与卡片「⋯」里的复制完全一致）。
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedClaimId = parseClaimId(searchParams.get("claim_id"));
  // 批量选择：勾选若干条后一次删除（软删，全部进回收站）。
  const batch = useBatchSelection<number>();
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [drillOpen, setDrillOpen] = useState(false);
  const [editing, setEditing] = useState<Claim | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);

  // 分页在服务端做（RF-08 续）：列表行是摘要（原文/表述 ≤200 字），汇总
  // （total/confirmed/pending/category_counts）随同一响应下发，不再为统计拉全量。
  const { data, loading, error, reload } = useApi(
    () => listClaimsPage({ category, status, keyword }, page, CLAIMS_PAGE_SIZE),
    [category, status, keyword, page],
  );
  const baseline = useApi(() => getClaimBaseline(), []);

  const items = useMemo(() => data?.items ?? [], [data]);

  // 筛选条件变化时回第 1 页（渲染期守卫式调整，与 KnowledgePage 同一模式）。
  const filterKey = `${keyword}|${category}|${status}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  // 列表与「事实基线」两个读数都随同一次改动失效：只在删除后刷列表会让统计停在旧值。
  const refreshAll = async () => {
    await reload();
    await baseline.reload();
  };

  // 软删可撤销：单条删除不再前置确认，Toast 里给 5 秒「撤销」（见 useDeleteUndo）。
  // 批量删除仍走 BatchDeleteButton（二次确认），不受这里影响。
  const deleteUndo = useDeleteUndo();
  const remove = async (summary: ClaimSummary) => {
    try {
      await deleteUndo.run({ type: "claim", ids: [summary.id] }, () => deleteClaim(summary.id), {
        onRestored: () => refreshAll(),
      });
      await refreshAll();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("claimsPage.error.deleteFailed"));
    }
  };

  const confirm = async (summary: ClaimSummary) => {
    try {
      // 摘要行没有 claimPayload 需要的全文与证据字段：先按 id 取全量再提交。
      const full = await getClaim(summary.id);
      // 后端会再校验一次占位符；前端只负责把当前值原样提交并换个状态。
      const saved = await updateClaim(
        full.id,
        claimPayload(full, { verification_status: "已确认" }),
      );
      // 后端可能因为"还留着【待补】"而拒绝，这里要如实说清是哪一条、为什么。
      if (saved.warnings.length > 0) {
        message.warning(t("claimsPage.toast.confirmedWithTodo", { warning: saved.warnings[0] }));
      } else {
        message.success(t("claimsPage.toast.confirmed"));
      }
      await reload();
      await baseline.reload();
    } catch (err) {
      // 兜底不再是「操作失败」：说清这一步是「标记为已确认」，再拼 errorGuidance 三段（F11）。
      message.error(formatErrorGuidance(err, t("claimsPage.error.confirmFailed")));
    }
  };

  /** 批量删除：一次请求删完（软删），成功后清空选择并刷新列表与统计。 */
  const removeSelected = async () => {
    const ids = [...batch.selectedIds];
    if (ids.length === 0) return;
    try {
      const { deleted } = await batchDeleteClaims(ids);
      message.success(t("claimsPage.toast.batchDeleted", { count: deleted }));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("claimsPage.error.batchDeleteFailed"));
    }
    batch.exitSelecting();
    await refreshAll();
  };

  // 摘要行没有表单需要的全文与证据字段：编辑前先按 id 取全量。
  const openEdit = async (summary: ClaimSummary) => {
    try {
      setEditing(await getClaim(summary.id));
      setFormOpen(true);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("claimsPage.error.loadFailed"));
    }
  };

  // 从路线图等入口进入时直接打开对应条目的编辑表单，不让用户在列表里再找一次。
  useEffect(() => {
    if (linkedClaimId === null) return undefined;
    let cancelled = false;
    void getClaim(linkedClaimId)
      .then((claim) => {
        if (cancelled) return;
        setSearchParams(
          (previous) => {
            if (previous.get("claim_id") !== String(linkedClaimId)) return previous;
            const next = new URLSearchParams(previous);
            next.delete("claim_id");
            return next;
          },
          { replace: true },
        );
        setEditing(claim);
        setFormOpen(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          message.error(err instanceof Error ? err.message : t("claimsPage.error.loadFailed"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [linkedClaimId, message, setSearchParams]);

  // 各分类的条目数来自分页响应的 SQL 汇总（与旧端点内存汇总同口径），渲染进下拉标签。
  // 不用 useMemo：标签要按当前语言取，缓存住 data 会让切语言后停在旧语言
  // （t() 是模块级函数，memo 不会为语言变化失效），7 条数据直接算更省心。
  const categoryOptions = CLAIM_CATEGORIES.map((value) => {
    const count = data?.category_counts?.[value];
    const label = t(CLAIM_CATEGORY_LABEL_KEYS[value]);
    return {
      value,
      label: count == null ? label : label + t("claimsPage.filter.countSuffix", { count }),
    };
  });

  return (
    <div className="claims-page">
      <div className="claims-page-head">
        <Space orientation="vertical" size={0}>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t("claimsPage.title")}
          </Typography.Title>
          <Typography.Text type="secondary">{t("claimsPage.subtitle")}</Typography.Text>
        </Space>
        <Space>
          {/* 深挖的输入就是台账条目，所以入口放在这里——从别处进它都要先绕一圈。 */}
          {/* #42：就地弹参数弹窗（预填当前勾选），确认后才进深挖页——不再一点就跳走。 */}
          <Button icon={<ThunderboltOutlined />} onClick={() => setDrillOpen(true)}>
            {t("claimsPage.action.drill")}
          </Button>
          <Button icon={<FileAddOutlined />} onClick={() => setDraftOpen(true)}>
            {t("claimsPage.action.fromProfile")}
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            {t("claimsPage.action.create")}
          </Button>
        </Space>
      </div>

      <div className="claims-summary">
        <Statistic title={t("claimsPage.stat.total")} value={data?.total ?? 0} />
        <Statistic
          title={t("claimsPage.stat.confirmed")}
          value={data?.confirmed_count ?? 0}
          styles={{ content: { color: "var(--rf-success-text)" } }}
        />
        <Statistic
          title={t("claimsPage.stat.pending")}
          value={data?.pending_count ?? 0}
          styles={{ content: { color: "var(--rf-warning-text)" } }}
        />
        {/* 生成时真正可用的是「已确认且已关联资料」的那 K 条；M（全量已确认）单独
            在下方的两段读数里说明，不能把 M 当成"生成时可用"（问题清单 §20 D5）。
            盾牌做成 suffix：它修饰的是这个数字，放在数字右侧、紧贴读数（#14）。 */}
        <Statistic
          title={t("claimsPage.stat.baseline")}
          value={baseline.data?.linked_confirmed_count ?? 0}
          suffix={<SafetyCertificateOutlined />}
        />
        {(baseline.data?.blocked_wording.length ?? 0) > 0 && (
          <Statistic
            title={t("claimsPage.stat.blocked")}
            value={baseline.data?.blocked_wording.length ?? 0}
            styles={{ content: { color: "var(--rf-error-text)" } }}
          />
        )}
      </div>

      <Typography.Text type="secondary" className="claims-baseline-note">
        {t("claimsPage.baseline.note", {
          total: baseline.data?.total_confirmed_count ?? 0,
          linked: baseline.data?.linked_confirmed_count ?? 0,
        })}
      </Typography.Text>

      <Space size={16} wrap className="claims-filters rf-filter-bar">
        <Select
          aria-label={t("claimsPage.filter.categoryAria")}
          value={category}
          onChange={setCategory}
          style={{ width: 180 }}
          options={[{ value: "", label: t("claimsPage.filter.allCategories") }, ...categoryOptions]}
        />
        <Select
          aria-label={t("claimsPage.filter.statusAria")}
          value={status}
          onChange={setStatus}
          style={{ width: 160 }}
          options={[
            { value: "", label: t("claimsPage.filter.allStatuses") },
            ...VERIFICATION_STATUSES.map((value) => ({
              value,
              label: t(VERIFICATION_STATUS_LABEL_KEYS[value]),
            })),
          ]}
        />
        <Input.Search
          allowClear
          placeholder={t("claimsPage.filter.searchPlaceholder")}
          style={{ width: 280 }}
          onSearch={setKeyword}
        />
      </Space>

      {batch.selecting && (
        <BatchActionBar
          count={batch.selectedCount}
          onExit={batch.exitSelecting}
          pageSelectAll={{
            allSelected: items.length > 0 && items.every((item) => batch.isSelected(item.id)),
            someSelected: items.some((item) => batch.isSelected(item.id)),
            onToggle: (checked) =>
              batch.selectPage(
                items.map((item) => item.id),
                checked,
              ),
          }}
        >
          <BatchDeleteButton
            count={batch.selectedCount}
            noun={t("claimsPage.deleteNoun")}
            onDelete={removeSelected}
          />
        </BatchActionBar>
      )}

      {loading && <PageSkeleton rows={6} />}
      {error && <ErrorState description={error} onRetry={() => void reload()} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          description={
            keyword || category || status
              ? t("claimsPage.empty.filtered")
              : t("claimsPage.empty.initial")
          }
        >
          <Button type="primary" onClick={() => setDraftOpen(true)}>
            {t("claimsPage.action.fromProfile")}
          </Button>
        </EmptyState>
      )}

      <div className="claims-list">
        {items.map((claim) => (
          // 右键菜单挂在卡片自己的盒子上（ClaimCard 不透传 ref/事件，直接包它会失效）。
          // `adaptive` 让它按视口高度挑行高：台账的 5~6 项在正常窗口一次看全、无内部滚动。
          <RowContextMenu
            key={claim.id}
            items={
              batch.selecting
                ? []
                : claimMenuItems(claim, {
                    notify: toast,
                    onEdit: () => void openEdit(claim),
                    // 已确认的条目没有"确认"这一步：与卡片上那颗按钮同一判据。
                    onConfirm:
                      claim.verification_status === CONFIRMED_STATUS
                        ? undefined
                        : () => void confirm(claim),
                    onDelete: () => void remove(claim),
                    onBatchSelect: batch.enterSelecting,
                  })
            }
            adaptive
            menuClassName="rf-claims-row-menu"
          >
            <div>
              <ClaimCard
                claim={claim}
                selecting={batch.selecting}
                selected={batch.isSelected(claim.id)}
                onToggleSelected={() => batch.toggle(claim.id)}
                onEdit={() => void openEdit(claim)}
                onDelete={() => void remove(claim)}
                onConfirm={() => void confirm(claim)}
              />
            </div>
          </RowContextMenu>
        ))}
      </div>

      <div style={{ textAlign: "right", marginTop: 12 }}>
        <Pagination
          current={page}
          pageSize={CLAIMS_PAGE_SIZE}
          total={data?.total ?? 0}
          onChange={setPage}
          hideOnSinglePage
          showSizeChanger={false}
          showTotal={(count) => t("claimsPage.pagination.total", { count })}
        />
      </div>

      <ClaimFormModal
        open={formOpen}
        claim={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={() => void refreshAll()}
      />
      <ClaimDraftModal
        open={draftOpen}
        onClose={() => setDraftOpen(false)}
        onSaved={() => void refreshAll()}
      />
      {/* #42：就地弹参数弹窗；确认后带着会话进深挖页（跳转仍发生，但那是确认之后）。 */}
      {drillOpen ? (
        <StartPanel
          externalOpen
          /* #42：把台账里已勾选的主张带进弹窗预填（未确认的由弹窗自己过滤并提示条数）。 */
          initialClaimIds={[...batch.selectedIds]}
          onExternalClose={() => setDrillOpen(false)}
          onStarted={(session) => {
            setDrillOpen(false);
            navigate("/claims/drill", { state: { sessionId: session.id } });
          }}
        />
      ) : null}
    </div>
  );
}
