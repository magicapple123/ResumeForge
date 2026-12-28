// SPDX-License-Identifier: Apache-2.0
/** Global search page: URL q drives grouped, read-only LIKE results with deep links. */
import { SearchOutlined } from "@ant-design/icons";
import { Button, Card, Input, Space, Tag } from "antd";
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import PageHeader from "../../ui/PageHeader";
import {
  searchAll,
  type SearchResponse,
  type SearchResultGroup,
  type SearchResultItem,
} from "./searchRepository";
import {
  INTERVIEW_KINDS,
  SEARCH_KINDS,
  SEARCH_LIMIT_PER_KIND,
  normalizeSearchTerm,
  type SearchKind,
} from "./searchQuery";
import "./search.css";

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

type SearchState =
  | { key: string; status: "ready"; response: SearchResponse }
  | { key: string; status: "error"; error: unknown };

const KIND_HEADING_KEYS: Record<SearchKind, MessageKey> = {
  job: "browserSearch.group.job",
  resume: "browserSearch.group.resume",
  profile: "browserSearch.group.profile",
  tracker: "browserSearch.group.tracker",
  interview_experience: "browserSearch.group.interview_experience",
  interview_review: "browserSearch.group.interview_review",
  material: "browserSearch.group.material",
};

const SECTION_LABEL_KEYS: Record<string, MessageKey> = {
  basic_info: "browserSearch.section.basicInfo",
  educations: "browserSearch.section.educations",
  experiences: "browserSearch.section.experiences",
  projects: "browserSearch.section.projects",
  skills: "browserSearch.section.skills",
  campus_experiences: "browserSearch.section.campusExperiences",
  awards: "browserSearch.section.awards",
  summary: "browserSearch.section.summary",
  publications: "browserSearch.section.publications",
  research_projects: "browserSearch.section.researchProjects",
  patents: "browserSearch.section.patents",
  credentials: "browserSearch.section.credentials",
  languages: "browserSearch.section.languages",
};

const QUICK_LINKS: readonly { key: string; path: string; labelKey: MessageKey }[] = [
  { key: "jobs", path: "/jobs", labelKey: "browserSearch.quick.jobs" },
  { key: "resumes", path: "/resumes", labelKey: "browserSearch.quick.resumes" },
  { key: "profile", path: "/profile", labelKey: "browserSearch.quick.profile" },
  { key: "tracker", path: "/tracker", labelKey: "browserSearch.quick.tracker" },
  { key: "interview", path: "/interview", labelKey: "browserSearch.quick.interview" },
  { key: "materials", path: "/materials", labelKey: "browserSearch.quick.materials" },
];

function sectionLabel(t: Translate, sectionKey: string): string {
  const key = SECTION_LABEL_KEYS[sectionKey];
  return key ? t(key) : sectionKey || t("browserSearch.profile.sectionFallback");
}

function countLabel(t: Translate, shown: number, total: number): string {
  return total > shown
    ? t("browserSearch.group.countPartial", { shown, total })
    : t("browserSearch.group.count", { count: total });
}

function ResultLink({ kind, item, t }: { kind: SearchKind; item: SearchResultItem; t: Translate }) {
  const section = item.sectionKey ? sectionLabel(t, item.sectionKey) : "";
  const title =
    item.title ||
    (kind === "profile"
      ? section || t("browserSearch.profile.sectionFallback")
      : t("browserSearch.untitled"));
  const summary =
    item.summary || (kind === "profile" ? t("browserSearch.profile.privateSummary") : "");
  return (
    <Link
      to={item.href}
      data-testid={`search-result-${kind}-${item.id}`}
      className="browser-search-result"
    >
      <span className="browser-search-result-title">{title}</span>
      {summary ? <span className="browser-search-result-summary">{summary}</span> : null}
      {kind === "profile" && item.title && section ? (
        <span className="browser-search-result-meta">
          <Tag>{section}</Tag>
        </span>
      ) : null}
    </Link>
  );
}

interface GroupProps {
  kind: SearchKind;
  group: SearchResultGroup;
  heading: string;
  t: Translate;
  level: 2 | 3;
  /** Sub-groups inside the interview card render as plain sections, not nested cards. */
  nested?: boolean;
}

function ResultGroup({ kind, group, heading, t, level, nested = false }: GroupProps) {
  const headingId = `browser-search-heading-${kind}`;
  const title =
    level === 2 ? (
      <h2 id={headingId} className="browser-search-group-title">
        {heading}
      </h2>
    ) : (
      <h3 id={headingId} className="browser-search-group-title">
        {heading}
      </h3>
    );
  const count = <span className="bp-muted">{countLabel(t, group.items.length, group.total)}</span>;
  const list = (
    <div className="browser-search-result-list">
      {group.items.map((item) => (
        <ResultLink key={item.id} kind={kind} item={item} t={t} />
      ))}
    </div>
  );
  if (nested) {
    return (
      <section
        className="browser-search-subgroup"
        data-testid={`search-group-${kind}`}
        aria-labelledby={headingId}
      >
        <div className="browser-search-group-head">
          {title}
          {count}
        </div>
        {list}
      </section>
    );
  }
  return (
    <Card
      className="browser-search-group"
      data-testid={`search-group-${kind}`}
      aria-labelledby={headingId}
      title={title}
      extra={count}
    >
      {list}
    </Card>
  );
}

function SearchResults({ response, t }: { response: SearchResponse; t: Translate }) {
  const groups = new Map<SearchKind, SearchResultGroup>();
  for (const group of response.groups) groups.set(group.kind, group);
  const nonEmpty = (kind: SearchKind): SearchResultGroup | null => {
    const group = groups.get(kind);
    return group && group.items.length > 0 ? group : null;
  };
  const interviewGroups = INTERVIEW_KINDS.flatMap((kind) => {
    const group = nonEmpty(kind);
    return group ? [{ kind, group }] : [];
  });
  const interviewTotal = interviewGroups.reduce((sum, entry) => sum + entry.group.total, 0);
  const interviewShown = interviewGroups.reduce((sum, entry) => sum + entry.group.items.length, 0);
  const ordered: Array<{ type: "group"; kind: SearchKind } | { type: "interview" }> = [];
  let interviewAdded = false;
  for (const kind of SEARCH_KINDS) {
    if (INTERVIEW_KINDS.includes(kind)) {
      if (!interviewAdded && interviewGroups.length > 0) {
        ordered.push({ type: "interview" });
        interviewAdded = true;
      }
    } else if (nonEmpty(kind)) {
      ordered.push({ type: "group", kind });
    }
  }
  return (
    <div
      className="browser-search-results"
      role="region"
      aria-label={t("browserSearch.results.aria")}
    >
      {ordered.map((entry) => {
        if (entry.type === "group") {
          const group = groups.get(entry.kind);
          if (!group) return null;
          return (
            <ResultGroup
              key={entry.kind}
              kind={entry.kind}
              group={group}
              heading={t(KIND_HEADING_KEYS[entry.kind])}
              t={t}
              level={2}
            />
          );
        }
        return (
          <Card
            key="interview"
            className="browser-search-group browser-search-interview"
            data-testid="search-group-interview"
            aria-labelledby="browser-search-heading-interview"
            title={
              <h2 id="browser-search-heading-interview" className="browser-search-group-title">
                {t("browserSearch.group.interview")}
              </h2>
            }
            extra={
              <span className="bp-muted">{countLabel(t, interviewShown, interviewTotal)}</span>
            }
          >
            {interviewGroups.map((entry) => (
              <ResultGroup
                key={entry.kind}
                kind={entry.kind}
                group={entry.group}
                heading={t(KIND_HEADING_KEYS[entry.kind])}
                t={t}
                level={3}
                nested
              />
            ))}
          </Card>
        );
      })}
    </div>
  );
}

export default function SearchPage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawQuery = searchParams.get("q") ?? "";
  const term = normalizeSearchTerm(rawQuery);
  const [input, setInput] = useState(rawQuery);
  const [retryToken, setRetryToken] = useState(0);
  const requestKey = `${term}|${retryToken}`;
  const [result, setResult] = useState<SearchState | null>(null);

  useEffect(() => {
    setInput(rawQuery);
  }, [rawQuery]);

  useEffect(() => {
    if (!term) return undefined;
    let cancelled = false;
    searchAll(platform, term)
      .then((response) => {
        if (!cancelled) setResult({ key: requestKey, status: "ready", response });
      })
      .catch((error: unknown) => {
        if (!cancelled) setResult({ key: requestKey, status: "error", error });
      });
    return () => {
      cancelled = true;
    };
  }, [platform, term, requestKey]);

  const current = term !== "" && result !== null && result.key === requestKey ? result : null;
  const loading = term !== "" && current === null;
  const response = current?.status === "ready" ? current.response : null;
  const shownCount = response
    ? response.groups.reduce((sum, group) => sum + group.items.length, 0)
    : 0;
  const hasResults = response !== null && shownCount > 0;
  const truncated = response !== null && response.total > shownCount;

  const submit = () => {
    const nextTerm = normalizeSearchTerm(input);
    const next = new URLSearchParams(searchParams);
    if (nextTerm) next.set("q", nextTerm);
    else next.delete("q");
    if (next.toString() === searchParams.toString()) {
      if (nextTerm) setRetryToken((token) => token + 1);
      return;
    }
    setSearchParams(next);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const handlePressEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const clearSearch = () => {
    setInput("");
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    if (next.toString() !== searchParams.toString()) setSearchParams(next);
  };

  return (
    <div className="bp-page browser-search-page" data-testid="search-page">
      <PageHeader title={t("browserSearch.title")} description={t("browserSearch.description")} />
      <Card className="browser-search-form-card">
        <form className="browser-search-form" role="search" onSubmit={handleSubmit}>
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onPressEnter={handlePressEnter}
            placeholder={t("browserSearch.input.placeholder")}
            aria-label={t("browserSearch.input.aria")}
            prefix={<SearchOutlined />}
            allowClear
            size="large"
            className="browser-search-input"
            data-testid="search-input"
          />
          <Button
            type="primary"
            htmlType="submit"
            size="large"
            loading={loading}
            icon={<SearchOutlined />}
            className="browser-search-submit bp-touch-target"
            data-testid="search-submit"
          >
            {t("browserSearch.submit")}
          </Button>
        </form>
      </Card>
      {term === "" ? (
        <Card data-testid="search-empty">
          <EmptyState description={t("browserSearch.empty.description")}>
            <Space wrap size={[8, 8]} className="browser-search-quick">
              <span className="bp-muted">{t("browserSearch.quick.label")}</span>
              {QUICK_LINKS.map((link) => (
                <Button
                  key={link.key}
                  onClick={() => navigate(link.path)}
                  className="bp-touch-target"
                  data-testid={`search-quick-${link.key}`}
                >
                  {t(link.labelKey)}
                </Button>
              ))}
            </Space>
          </EmptyState>
        </Card>
      ) : loading ? (
        <div data-testid="search-loading">
          <LoadingBlock tip={t("browserSearch.loading")} minHeight={180} />
        </div>
      ) : current !== null && current.status === "error" ? (
        <div data-testid="search-error">
          <ErrorState
            description={errorText(t, current.error)}
            onRetry={() => setRetryToken((token) => token + 1)}
            retryLabel={t("browserSearch.retry")}
          />
        </div>
      ) : response ? (
        hasResults ? (
          <>
            <div className="browser-search-summary" data-testid="search-summary" role="status">
              <p className="browser-search-summary-line">
                {t("browserSearch.summary.total", { term, total: response.total })}
              </p>
              {truncated ? (
                <p className="bp-muted browser-search-summary-note">
                  {t("browserSearch.summary.truncated", {
                    limit: SEARCH_LIMIT_PER_KIND,
                    shown: shownCount,
                  })}
                </p>
              ) : null}
            </div>
            <SearchResults response={response} t={t} />
          </>
        ) : (
          <Card data-testid="search-no-results">
            <EmptyState description={t("browserSearch.noResults.description", { term })}>
              <Button onClick={clearSearch} className="bp-touch-target" data-testid="search-clear">
                {t("browserSearch.noResults.action")}
              </Button>
            </EmptyState>
          </Card>
        )
      ) : null}
    </div>
  );
}
