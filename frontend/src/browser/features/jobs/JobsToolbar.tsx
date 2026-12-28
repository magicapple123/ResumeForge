// SPDX-License-Identifier: Apache-2.0
/** Jobs toolbar: URL-backed search, status/type filters and the favorites-only toggle. */
import { Button, Checkbox, Input, Select } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { useI18n } from "../../../i18n/i18nContext";
import { jobStatusOptions, jobTypeOptions } from "./jobFields";

interface JobsToolbarProps {
  q: string;
  status: string;
  jobType: string;
  favoriteOnly: boolean;
  hasFilters: boolean;
  onQueryChange: (value: string) => void;
  onStatusChange: (value: string | null) => void;
  onJobTypeChange: (value: string | null) => void;
  onFavoriteChange: (checked: boolean) => void;
  onClear: () => void;
}

export default function JobsToolbar({
  q,
  status,
  jobType,
  favoriteOnly,
  hasFilters,
  onQueryChange,
  onStatusChange,
  onJobTypeChange,
  onFavoriteChange,
  onClear,
}: JobsToolbarProps) {
  const { t } = useI18n();
  return (
    <div className="jobs-toolbar" role="search">
      <Input
        className="jobs-search"
        value={q}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={t("browserJobs.search.placeholder")}
        aria-label={t("browserJobs.search.aria")}
        prefix={<SearchOutlined />}
        allowClear
        data-testid="jobs-search"
      />
      <div className="jobs-filters">
        <div className="jobs-filter">
          <Select
            aria-label={t("browserJobs.filter.status")}
            data-testid="jobs-filter-status"
            value={status || undefined}
            allowClear
            placeholder={t("browserJobs.filter.allStatus")}
            options={jobStatusOptions(t, status || undefined)}
            onChange={(value?: string) => onStatusChange(value ?? null)}
            style={{ width: "100%" }}
          />
        </div>
        <div className="jobs-filter">
          <Select
            aria-label={t("browserJobs.filter.type")}
            data-testid="jobs-filter-type"
            value={jobType || undefined}
            allowClear
            placeholder={t("browserJobs.filter.allTypes")}
            options={jobTypeOptions(t, jobType || undefined)}
            onChange={(value?: string) => onJobTypeChange(value ?? null)}
            style={{ width: "100%" }}
          />
        </div>
        <Checkbox
          className="bp-touch-target jobs-favorite-filter"
          checked={favoriteOnly}
          onChange={(event) => onFavoriteChange(event.target.checked)}
          data-testid="jobs-favorite-filter"
        >
          {t("browserJobs.filter.favorite")}
        </Checkbox>
        {hasFilters ? (
          <Button
            type="link"
            className="bp-touch-target"
            onClick={onClear}
            data-testid="jobs-clear-filters"
          >
            {t("browserJobs.filter.clear")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
