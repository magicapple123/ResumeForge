// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的筛选条：关键词 + 关联岗位 + 清除 + 计数。
 *
 * 计数只在**筛选中**出现（「筛选后 N 份」）：用户要能分清「库里只有这么多」和「被筛掉了」。
 * 没有筛选时总数只由表格下方的分页器写一次（`showTotal` 的「共 N 份」）——同一句话在筛选条
 * 与分页器各写一遍，用户读到的是两次同样的数字，还以为是两个不同的量。
 *
 * 这里**不再**写「只显示前 N 条」：列表改成服务端分页之后，每页就是 20 条，翻页控件在表格
 * 下方（`ExternalResumeFileTable`）。此前那行判断是 `total > shown`，而调用方传的正是
 * `shown={total}`——恒为假，等于一段永远不出现的死代码，连同文案键一起删掉了。
 */
import { Button, Flex, Typography } from "antd";
import type { ExternalResumeFilters } from "../../features/external-resume/useExternalResumes";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import JobFilterSelect from "./JobFilterSelect";
import ResumeSearchInput from "./ResumeSearchInput";

interface Props {
  filters: ExternalResumeFilters;
  onChange: (filters: ExternalResumeFilters) => void;
  total: number;
  /** #34：窄档隐藏「最近更新」列后，排序已回落到上传时间，筛选条说明当前按什么排。 */
  fallbackToCreated?: boolean;
}

export default function ExternalResumeFiltersBar({
  filters,
  onChange,
  total,
  fallbackToCreated = false,
}: Props) {
  useLocale();
  const filtered = Boolean(filters.keyword?.trim() || filters.jobId != null);
  return (
    <Flex vertical gap={8}>
      <Flex gap={12} align="center" wrap>
        <ResumeSearchInput
          keyword={filters.keyword ?? ""}
          width={240}
          placeholder={t("resumesPage.external.searchPlaceholder")}
          onCommit={(keyword) => onChange({ ...filters, keyword })}
        />
        <JobFilterSelect
          value={filters.jobId}
          width={200}
          onChange={(jobId) => onChange({ ...filters, jobId })}
        />
        {filtered ? (
          <Button onClick={() => onChange({})}>{t("resumesPage.external.clearFilters")}</Button>
        ) : null}
        {filtered ? (
          <Typography.Text type="secondary" style={{ marginInlineStart: "auto" }}>
            {t("resumesPage.external.filteredTotal", { count: total })}
          </Typography.Text>
        ) : null}
      </Flex>
      {fallbackToCreated ? (
        <Typography.Text type="secondary">
          {t("resumesPage.external.sortFallbackCreated")}
        </Typography.Text>
      ) : null}
    </Flex>
  );
}
