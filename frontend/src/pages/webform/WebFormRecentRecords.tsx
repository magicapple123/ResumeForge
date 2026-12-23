// SPDX-License-Identifier: Apache-2.0
/**
 * 初始态右卡「最近填写」：最近 10 条填充记录，「查看全部」**就地展开**。
 *
 * ## 为什么改成 10 条 + 就地展开（T03）
 *
 * 上一版只铺 3 条、完整列表开抽屉：抽屉一起就是半屏，而且和这一卡是两套滚动。
 * 现在默认 10 条，点「查看全部」当场向下展开到 100 条（接口上限），按钮同时变「收起」；
 * 超过 100 条时列表末尾补一行「仅显示最近 100 条」。删除仍在行尾 `⋯`（沿用回收站语义）。
 *
 * ## 15：展开入口只在**确实还有更多**时出现
 *
 * 默认就铺 10 条，所以 1–10 条时「查看全部」点下去只会再发一次同样内容的请求、列表长度
 * 一点不变——入口是假的。改成按接口返回的 `total` 判：`total ≤ 10` 不渲染入口（0 条沿用
 * 已有的禁用态，让"没有记录"和"没有这个入口"分得开）；`total ≥ 11` 才出现，点开就地展开
 * 到 100 条并变成「收起」。记录被删或刷新后总数回落到阈值内时，把展开态一并复位，
 * 免得停在一个"已展开但没东西可展开"的状态里继续发 100 条的请求。
 *
 * ## 空态为什么自带「会发生什么」
 *
 * 第一次进来时这张卡必然是空的——只写"暂无数据"等于什么都没说。空态要说清三件事：
 * 现在没有记录、填一次之后这里会出现什么、以及除了填表还能去哪儿（打开过的网址，
 * 直接复用地址栏那份 `urlHistory`，不另取一份数据）。
 *
 * 纯展示 + 一个 `useApi`：渲染所用的记录都是摘要（不含真实填写值），完整明细在
 * 「查看全部」的 `WebFormRecordsPanel` 里按需取。
 */
import { App, Button, Dropdown, Tag, Typography } from "antd";
import type { MenuProps } from "antd";
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { deleteWebFormRecord, getWebFormRecord, listWebFormRecordsPage } from "../../api/webform";
import { useApi } from "../../hooks/useApi";
import LoadingBlock from "../../components/common/LoadingBlock";
import ErrorState from "../../components/common/ErrorState";
import { RowActions } from "../../components/common/RowActions";
import type { WebFormFillRecord, WebFormUrlHistory } from "../../types";
import { formatServerTime } from "../../utils/serverTime";
import WebFormRecordDetail from "../../features/webform/WebFormRecordDetail";

/** 主卡铺最近 10 条；「查看全部」就地展开到接口上限。 */
export const RECENT_RECORD_LIMIT = 10;
/** 接口 `page_size` 的上限：一次取满，展开后不再翻页。 */
export const RECENT_RECORD_MAX = 100;

export function WebFormRecentRecords({
  refreshKey = 0,
  urlHistory,
  onUseUrl,
}: {
  /** 外部触发刷新（填充完成后加一）。 */
  refreshKey?: number;
  /** 地址栏的历史网址：空态里的次要入口直接复用它。 */
  urlHistory: WebFormUrlHistory[];
  /** 从「看看打开过的网址」里挑一条填回地址栏。 */
  onUseUrl: (item: WebFormUrlHistory) => void;
}) {
  useLocale();
  const { message } = App.useApp();
  const [expanded, setExpanded] = useState(false);
  /** 展开后才取 100 条；收起时回到 10 条的请求（同一份 `useApi`，靠 key 变化重取）。 */
  const { data, loading, error, reload } = useApi(
    () => listWebFormRecordsPage(1, expanded ? RECENT_RECORD_MAX : RECENT_RECORD_LIMIT),
    [refreshKey, expanded],
  );
  const records = data?.items ?? [];
  const total = data?.total ?? 0;
  /** 防御：服务端已按 limit 截断，这里再切一次（旧后端/桩返回更多时版面不被撑爆）。 */
  const visible = expanded ? records : records.slice(0, RECENT_RECORD_LIMIT);

  /**
   * 15：只有总数超过首屏条数时才存在「更多」。
   *
   * 判据取**服务端 `total`** 而不是 `records.length`：前者是真实总数，后者会被 `page_size`
   * 截断——用长度判会在 100 条上限处把入口藏起来，反而再也展不开。
   */
  const hasMore = total > RECENT_RECORD_LIMIT;
  /**
   * 入口是否渲染。三态：
   * - `total === 0`：渲染**禁用**按钮（沿用旧行为，空态里仍能看到这个入口存在）；
   * - 1–10 条：不渲染（点了也不会多出内容，只会白跑一次请求）；
   * - ≥11 条：渲染「查看全部」，展开后变「收起」。
   *
   * `expanded` 单独放进来是为了保留回退路径：总数刚好在展开后回落的那一帧，
   * 按钮仍然在，用户不会卡在"展开着却没有收起按钮"的状态里。
   */
  const showToggle = total === 0 || hasMore || expanded;
  /** 展开态下打开的那一条明细（就地渲染，不开抽屉、不开弹窗）。 */
  const [opened, setOpened] = useState<number | null>(null);
  const [detail, setDetail] = useState<WebFormFillRecord | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const detailLoading = opened !== null && !detailFailed && detail?.id !== opened;

  useEffect(() => {
    if (opened === null) return;
    let cancelled = false;
    getWebFormRecord(opened)
      .then((full) => {
        if (!cancelled) setDetail(full);
      })
      .catch(() => {
        if (!cancelled) {
          setDetail(null);
          setDetailFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [opened]);

  /**
   * 15：总数回落到阈值内（删除、外部刷新）时复位展开态。
   *
   * `!data` 的守卫是必要的：首帧还没拿到列表时 `total` 兜底为 0，若据此复位，
   * 用户刚点开的展开会被立刻撤掉。只在**已经有一份列表**且它确实不超过 10 条时收起；
   * `expanded` 变 false 会让上面那个 `useApi` 的 deps 变化、自动退回 10 条的请求。
   */
  useEffect(() => {
    if (!expanded || !data) return;
    if (total > RECENT_RECORD_LIMIT) return;
    setExpanded(false);
  }, [data, expanded, total]);

  const remove = async (recordId: number) => {
    await deleteWebFormRecord(recordId);
    if (opened === recordId) setOpened(null);
    message.success(t("webFormRecords.toast.deleted", { count: 1 }));
    await reload();
  };

  const historyItems: MenuProps["items"] = urlHistory.map((item) => ({
    key: String(item.id),
    label: (
      <Typography.Text
        ellipsis
        className="rf-webform-url-history-label"
        title={item.url}
      >
        {item.title || item.url}
      </Typography.Text>
    ),
    onClick: () => onUseUrl(item),
  }));

  return (
    <section
      className="webform-recent"
      aria-label={t("webFormPage.recent.title")}
      data-testid="webform-recent"
    >
      <div className="webform-recent-head">
        <h3 className="webform-panel-title">{t("webFormPage.recent.title")}</h3>
        {/* 0 条时禁用而不是隐藏：藏起来会让"没有记录"和"没有这个入口"混成一件事。
            15：1–10 条没有更多内容，整个不渲染；11 条起才出现，点开就地展开到接口上限（100 条）。 */}
        {showToggle ? (
          <Button
            type="text"
            size="small"
            disabled={total === 0}
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? t("webFormPage.recent.collapse") : t("webFormPage.recent.viewAll")}
          </Button>
        ) : null}
      </div>

      {loading && !data ? (
        <LoadingBlock minHeight={96} />
      ) : error ? (
        <ErrorState description={t("webFormPage.recent.error")} onRetry={() => void reload()} />
      ) : total === 0 ? (
        <div className="webform-recent-empty">
          <p className="webform-recent-empty-title">{t("webFormRecords.empty.none")}</p>
          <p className="webform-recent-empty-what">{t("webFormPage.recent.emptyWhat")}</p>
          <p className="webform-recent-empty-body">{t("webFormPage.recent.emptyBody")}</p>
          <Dropdown
            trigger={["click"]}
            disabled={urlHistory.length === 0}
            menu={{ items: historyItems }}
            classNames={{ root: "rf-webform-url-history-menu" }}
          >
            <Button type="link" size="small" disabled={urlHistory.length === 0}>
              {t("webFormPage.recent.urls")}
            </Button>
          </Dropdown>
        </div>
      ) : (
        <ul className="webform-recent-rows">
          {visible.map((record) => {
            const open = opened === record.id;
            return (
              <li
                key={record.id}
                className={`webform-recent-row${open ? " is-open" : ""}`}
                data-testid="webform-recent-row"
              >
                <div className="webform-recent-line">
                  <span className="webform-recent-time">{formatServerTime(record.created_at)}</span>
                  <button
                    type="button"
                    className="webform-recent-page"
                    aria-expanded={open}
                    onClick={() => setOpened(open ? null : record.id)}
                  >
                    {record.page_title || record.url || t("webFormRecords.untitled")}
                  </button>
                  <span className="webform-recent-tags">
                    <Tag color="success">
                      {t("webFormRecords.tag.filled", { count: record.filled })}
                    </Tag>
                    {record.unverified > 0 ? (
                      <Tag color="warning">
                        {t("webFormRecords.tag.unverified", { count: record.unverified })}
                      </Tag>
                    ) : null}
                    {record.failed > 0 ? (
                      <Tag color="error">
                        {t("webFormRecords.tag.failed", { count: record.failed })}
                      </Tag>
                    ) : null}
                  </span>
                  {/* onboarding 态下这是**唯一**的删除入口（填写台的「填充记录」只在非
                      onboarding 分支挂载），所以它必须在两种态下都渲染。 */}
                  <RowActions
                    more={[
                      {
                        key: "delete",
                        label: t("common.action.delete"),
                        danger: true,
                        confirm: t("webFormRecords.confirm.deleteOne"),
                        onClick: () => void remove(record.id),
                      },
                    ]}
                  />
                </div>
                {open ? (
                  <div className="webform-recent-detail">
                    <WebFormRecordDetail
                      pageTitle={record.page_title}
                      url={record.url}
                      detail={detail?.id === record.id ? detail : null}
                      loading={detailLoading}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
          {expanded && total > RECENT_RECORD_MAX ? (
            <li className="webform-recent-more">
              {t("webFormPage.recent.truncated", { count: RECENT_RECORD_MAX })}
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
