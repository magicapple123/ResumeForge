// SPDX-License-Identifier: Apache-2.0
/** 「常用表达」筛选条（二轮精简）：始终只有搜索框 + 岗位标签下拉。 */
import { Button, Input, Select } from "antd";
import { useLocale } from "../../../i18n/i18nContext";
import { at } from "./i18n";
import { isDefaultFilter, normalizeFilter } from "./filters";
import type { PhraseFilterState } from "./types";

interface Props {
  value: PhraseFilterState;
  onChange: (next: PhraseFilterState) => void;
  /** 数据里实际出现的标签（降序）。 */
  tags: string[];
}

export default function PhraseFilters({ value, onChange, tags }: Props) {
  useLocale();
  const filter = normalizeFilter(value);
  const patch = (next: Partial<PhraseFilterState>) => onChange({ ...filter, ...next });

  return (
    <div className="resume-phrase-filters">
      <div className="resume-phrase-filters-row">
        <Input.Search
          className="resume-phrase-filters-search"
          allowClear
          value={filter.keyword}
          placeholder={at("assets.filter.searchPlaceholder")}
          aria-label={at("assets.filter.search")}
          onChange={(event) => patch({ keyword: event.target.value })}
        />
        <Select
          className="resume-phrase-filters-tag"
          value={filter.tag}
          aria-label={at("assets.filter.tag")}
          options={[
            { value: "all", label: at("assets.filter.tag.all") },
            ...tags.map((tag) => ({ value: tag, label: tag })),
          ]}
          onChange={(tag) => patch({ tag })}
        />
      </div>
      {!isDefaultFilter(filter) ? (
        <Button
          size="small"
          type="link"
          className="resume-phrase-filters-reset"
          onClick={() => onChange(normalizeFilter(null))}
        >
          {at("assets.filter.reset")}
        </Button>
      ) : null}
    </div>
  );
}
