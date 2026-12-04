// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的公司筛选下拉（001）：远程搜索 + 份数 + 单一清除入口。
 *
 * 为什么是"公司"而不是"岗位"：用户找人写简历时先想到的是"投给哪家公司"，
 * 而岗位在简历中心里几乎一人一条（筛选价值≈搜索某一行的标题）。外部简历页仍然
 * 按岗位筛选（那里一家公司会有多份同岗位文件），两页的筛选维度是**有意不同**的。
 *
 * 四条必须同时成立的事：
 *
 * 1. **远程搜索**：公司可能有上百家，一次性全量下拉既慢又难找；输入即搜（250ms 防抖），
 *    每页 20 条（`GET /api/resumes/companies` 的 `limit`）。
 * 2. **选项带份数**：只列简历库里真实出现过的公司，`5 份` 就在这里说明"点了不会空"。
 * 3. **未关联公司**：`/companies` 不返回空串公司（那是"没有公司"，不是一家公司），
 *    这一项由本组件**固定追加**，选中后走独立的 `company_empty` 参数——不拿特殊公司名
 *    当哨兵，否则会和数据里同名的公司撞车。
 * 4. **已选值保显示**：`?company=<公司名>` 深链进来时，那一页选项里通常没有这家公司
 *    （按拼音排序，它可能在第二页之后），必须按名字补一条同名选项。
 *
 * ## 清除入口只有一个
 *
 * 已选值只由这个下拉显示，清除只由它右边那一个按钮承担（无障碍名 = 「清除公司筛选」，
 * Tab 可达、Enter/空格可触发）。动作只是"删掉 company 与 company_empty 并回第 1 页"，
 * 由页面统一执行。
 */
import { Button, Select, Space, Typography } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listResumeCompanies, type ResumeCompanyOption } from "../../api/resumes";
import {
  remoteSearchEmptyText,
  useDebouncedRemoteSearch,
} from "../../hooks/useDebouncedRemoteSearch";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

/** 每页 20 家：搜索靠继续输入收窄，不需要一屏列出全部公司。 */
const FILTER_PAGE_SIZE = 20;
/** 输入停顿 250ms 才发请求：够快，又不至于每个字符打一次后端。 */
const SEARCH_DEBOUNCE_MS = 250;
/**
 * 下拉面板比输入框宽：中文公司名动不动十几个字，加上「· 11 份」后 240px 装不下，
 * 份数会被省略号吃掉——那正是选项存在的理由。输入框仍按 240px 排版，不挤占筛选栏。
 */
const POPUP_MIN_WIDTH = 300;

/**
 * 「未关联公司」在 Select **内部值空间**里的哨兵。
 *
 * 它只活在本组件的选项表里，**不会进 URL**（URL 用独立参数 `company_empty=1`）：
 * 拿真实公司名当哨兵，数据里真有一家同名公司时就会筛错。这里用**数字**哨兵：
 * 公司名永远是字符串，`-1` 不可能与任何一家公司撞车；也避免把「控制字符前缀」
 * 这种技术串写进产品文案（i18n 的 product-copy 棘轮会把它算成一句新增文案）。
 */
const NO_COMPANY_VALUE = -1;

/**
 * 页面对外表达的公司筛选值（写进 URL 的是它的两种形态，不是哨兵）。
 * `{ empty: true }` = 「未关联公司」，与"某家公司名为空"是两件事。
 */
export type CompanyFilterValue = { company: string } | { empty: true };

interface Props {
  value?: CompanyFilterValue;
  onChange: (next: CompanyFilterValue | undefined) => void;
  width?: number;
}

export default function CompanyFilterSelect({ value, onChange, width = 240 }: Props) {
  // 选项文案（含"N 份"）在渲染期求值：切语言后要跟着变。
  const locale = useLocale();
  const { loading, begin, isCurrent, settle, schedule } =
    useDebouncedRemoteSearch(SEARCH_DEBOUNCE_MS);
  const [companies, setCompanies] = useState<ResumeCompanyOption[]>([]);
  /**
   * 接口失败时**不能静默当成「没有公司」**：下拉只剩「未关联公司」会让用户以为库里
   * 所有简历都没有公司（2026-12-04 实机就是这么被误判的——旧后端把 /companies 落到
   * /{resume_id} 上回了 422）。这里记住失败，空态改成「加载失败 + 重试」。
   */
  const [loadFailed, setLoadFailed] = useState(false);
  /** 重试要沿用最后一次关键词，不能退回空串（否则用户搜到一半的重试变全量）。 */
  const lastKeywordRef = useRef("");

  const runSearch = useCallback(
    (keyword: string) => {
      lastKeywordRef.current = keyword;
      const requestId = begin();
      void listResumeCompanies({ keyword, limit: FILTER_PAGE_SIZE })
        .then((rows) => {
          // 过期响应直接丢弃（连 loading 都不关）：只采纳最后一次搜索。
          if (!isCurrent(requestId)) return;
          setCompanies(rows);
          setLoadFailed(false);
          settle();
        })
        .catch(() => {
          if (!isCurrent(requestId)) return;
          setCompanies([]);
          setLoadFailed(true);
          settle();
        });
    },
    [begin, isCurrent, settle],
  );

  // 打开页面先拉一页：下拉第一次展开时不该是空的。
  useEffect(() => {
    runSearch("");
  }, [runSearch]);

  const onSearch = useCallback(
    (keyword: string) => schedule(keyword, runSearch),
    [runSearch, schedule],
  );

  /** 已选值在 Select 值空间里的键（`undefined` = 未筛选）。 */
  const selectedKey =
    value === undefined ? undefined : "empty" in value ? NO_COMPANY_VALUE : value.company;

  const options = useMemo(() => {
    // `void locale`：t() 读模块级快照，语言变了必须重算文案。
    void locale;
    const items: { value: string | number; label: string }[] = companies.map((row) => ({
      value: row.company,
      label: `${row.company} · ${t("resumesPage.companyFilter.count", { count: row.count })}`,
    }));
    // 「未关联公司」固定追加在最后：它不在 /companies 的返回里（见文件头第 3 条）。
    items.push({ value: NO_COMPANY_VALUE, label: t("resumesPage.companyFilter.noneOption") });
    return items;
  }, [companies, locale]);

  // 深链的公司不在当前页选项里时补一条同名选项：否则 Select 会显示空白值，
  // 而列表却是过滤过的（自相矛盾的界面）。
  const mergedOptions = useMemo(() => {
    if (selectedKey === undefined) return options;
    if (options.some((option) => option.value === selectedKey)) return options;
    return [{ value: selectedKey, label: String(selectedKey) }, ...options];
  }, [options, selectedKey]);

  const selectedLabel = useMemo(() => {
    if (selectedKey === undefined) return "";
    if (selectedKey === NO_COMPANY_VALUE) return t("resumesPage.companyFilter.noneOption");
    return String(selectedKey);
  }, [selectedKey]);

  /** 完整名字进无障碍名：下拉里的文本会被省略，读屏/键盘用户只能从这里拿到全名。 */
  const ariaLabel =
    value === undefined
      ? t("resumesPage.companyFilter.label")
      : t("resumesPage.companyFilter.selectedAria", { company: selectedLabel });

  const commit = (next: string | number | undefined) => {
    if (next === undefined) {
      onChange(undefined);
      return;
    }
    if (next === NO_COMPANY_VALUE) {
      onChange({ empty: true });
      return;
    }
    onChange({ company: String(next) });
  };

  return (
    <Space size={4} align="center" className="rf-company-filter">
      <Select
        showSearch
        filterOption={false}
        onSearch={onSearch}
        loading={loading}
        notFoundContent={remoteSearchEmptyText(loading)}
        placeholder={t("resumesPage.companyFilter.placeholder")}
        aria-label={ariaLabel}
        title={selectedKey !== undefined ? selectedLabel : undefined}
        style={{ width }}
        // 面板比输入框宽（见 POPUP_MIN_WIDTH）：否则长公司名的份数会被省略号吃掉。
        popupMatchSelectWidth={Math.max(width, POPUP_MIN_WIDTH)}
        options={mergedOptions}
        value={selectedKey}
        onChange={(next) => commit(next ?? undefined)}
      />
      {/* 加载失败：下拉里永远有「未关联公司」这一项，`notFoundContent` 不会出现，
          所以把失败提示放在**下拉旁边**，否则用户只会看到「未关联公司」而误判库里没有公司。 */}
      {loadFailed ? (
        <>
          <Typography.Text type="danger">
            {t("resumesPage.companyFilter.loadFailed")}
          </Typography.Text>
          <Button type="link" size="small" onClick={() => runSearch(lastKeywordRef.current)}>
            {t("resumesPage.companyFilter.retry")}
          </Button>
        </>
      ) : null}
      {/* 唯一的清除入口：只在有值时出现，Tab 可达、Enter/空格可触发。 */}
      {value !== undefined ? (
        <Button type="link" size="small" onClick={() => onChange(undefined)}>
          {t("resumesPage.companyFilter.clear")}
        </Button>
      ) : null}
    </Space>
  );
}
