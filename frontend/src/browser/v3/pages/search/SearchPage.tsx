// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/**
 * 全站搜索 (S38): real `searchAll` over the active dataset, deep links into each record,
 * and a dataset overview when the query is empty. Private profile fields never show up.
 */
import { RightOutlined } from "@ant-design/icons";
import { Segmented, Tag } from "antd";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { listJobs } from "../../../features/jobs/repository";
import { formatFileSize } from "../../../features/materials/format";
import { loadMaterials } from "../../../features/materials/repository";
import {
  searchAll,
  type SearchResponse,
  type SearchResultItem,
} from "../../../features/search/searchRepository";
import type { SearchKind } from "../../../features/search/searchQuery";
import { useBrowserPlatform } from "../../../platform/context";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, Panel, Query } from "../../ui/primitives";

type FilterKind = string;

const FILTERS: readonly FilterKind[] = [
  V3.s_778fc8f9,
  V3.s_f0f3e908,
  V3.s_8f5d5d9a,
  V3.s_99f6fe6c,
  V3.s_acf014bf,
];

interface Row {
  key: string;
  label: string;
  title: string;
  sub: string;
  to: string;
}

interface ResumeRow {
  id: number | string | null;
  title: string | null;
  job_title: string | null;
  company: string | null;
}

interface TrackRow {
  id: number | string | null;
  company: string | null;
  title: string | null;
  next_action: string | null;
}

/** Category shown in the Tag column; 资料 and 面试 only appear under「全部」. */
function resultLabel(kind: SearchKind): string {
  switch (kind) {
    case "job":
      return V3.s_f0f3e908;
    case "resume":
      return V3.s_8f5d5d9a;
    case "material":
      return V3.s_99f6fe6c;
    case "tracker":
      return V3.s_acf014bf;
    case "profile":
      return V3.s_adfadb31;
    default:
      return V3.s_ba913dc3;
  }
}

function resultLink(kind: SearchKind, item: SearchResultItem): string {
  switch (kind) {
    case "job":
      return `/jobs?job_id=${item.id}`;
    case "resume":
      return `/resumes/preview?resume_id=${item.id}`;
    case "material":
      return "/materials";
    case "tracker":
      return "/tracker";
    case "profile":
      return "/profile";
    default:
      return "/interview";
  }
}

export default function SearchPage() {
  const platform = useBrowserPlatform();
  const { go } = useV3();
  const [params] = useSearchParams();
  const urlQuery = params.get("q") ?? "";
  const [v, setV] = useState(urlQuery);
  const [term, setTerm] = useState(urlQuery.trim());
  const [kind, pickKind] = useState<FilterKind>(V3.s_778fc8f9);

  useEffect(() => {
    if (urlQuery) setV(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(v.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [v]);

  const overviewState = useAsyncData<Row[]>(async () => {
    const db = platform.db;
    const [jobs, resumes, files, tracks] = await Promise.all([
      listJobs(db, { view: "active", limit: 500 }),
      db.all<ResumeRow>(
        "SELECT id, title, job_title, company FROM resume_record WHERE deleted_at IS NULL AND draft = 0 ORDER BY created_at DESC, id DESC LIMIT 500",
      ),
      loadMaterials(platform, platform.datasets.activeId()),
      db.all<TrackRow>(
        "SELECT id, company, title, next_action FROM application_track WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 500",
      ),
    ]);
    const rows: Row[] = [];
    for (const job of jobs.items) {
      rows.push({
        key: `job-${job.id}`,
        label: V3.s_f0f3e908,
        title: job.title || V3.s_aad94491,
        sub: [job.company, job.location].filter(Boolean).join(" · "),
        to: `/jobs?job_id=${job.id}`,
      });
    }
    for (const resume of resumes) {
      rows.push({
        key: `resume-${String(resume.id)}`,
        label: V3.s_8f5d5d9a,
        title: String(resume.title ?? "") || V3.s_2a819271,
        sub: String(resume.job_title ?? "") || String(resume.company ?? ""),
        to: `/resumes/preview?resume_id=${String(resume.id)}`,
      });
    }
    for (const file of files.records) {
      rows.push({
        key: `file-${file.id}`,
        label: V3.s_99f6fe6c,
        title: file.originalName,
        sub: formatFileSize(file.size),
        to: "/materials",
      });
    }
    for (const track of tracks) {
      rows.push({
        key: `track-${String(track.id)}`,
        label: V3.s_acf014bf,
        title: String(track.company ?? "") || String(track.title ?? "") || V3.s_465d71cb,
        sub: [track.title, track.next_action].filter(Boolean).join(" · "),
        to: "/tracker",
      });
    }
    return rows;
  }, [platform]);

  const searchState = useAsyncData<SearchResponse | null>(
    () => (term ? searchAll(platform, term) : Promise.resolve(null)),
    [platform, term],
  );

  const rows: Row[] = term
    ? (searchState.data?.groups ?? []).flatMap((group) =>
        group.items.map((item) => ({
          key: `${group.kind}-${item.id}`,
          label: resultLabel(group.kind),
          title: item.title || V3.s_d8f9b122,
          sub: item.summary,
          to: resultLink(group.kind, item),
        })),
      )
    : (overviewState.data ?? []);

  const visible = rows.filter((row) => kind === V3.s_778fc8f9 || row.label === kind);
  const loading = term
    ? searchState.loading && !searchState.data
    : overviewState.loading && !overviewState.data;
  const failed = term
    ? Boolean(searchState.error) && !searchState.data
    : Boolean(overviewState.error) && !overviewState.data;
  const emptyText = term ? V3.s_e576677b : V3.s_d64fd7a9;

  return (
    <>
      <Heading title={V3.s_97b80399} />
      <Panel cls="padded stack">
        <Query v={v} set={setV} autoFocus hint={V3.s_f42e2565} />
        <Segmented<FilterKind>
          className="self"
          options={[...FILTERS]}
          value={kind}
          onChange={pickKind}
        />
      </Panel>
      <Panel
        title={`${term ? V3.s_2f17ec14 : V3.s_ddc98972} · ${visible.length}`}
        extra={term ? <span className="muted">{V3.s_2bd197ec}</span> : undefined}
      >
        <div className="lines">
          {loading ? (
            <div className="v3-loading">{V3.s_300ee3de}</div>
          ) : failed ? (
            <div className="v3-loading" role="alert">
              {V3.s_9e3be294}
            </div>
          ) : visible.length === 0 ? (
            <Blank title={emptyText} />
          ) : (
            visible.map((row) => (
              <a
                key={row.key}
                className="line"
                href={row.to}
                onClick={(event) => {
                  event.preventDefault();
                  go(row.to);
                }}
              >
                <Tag bordered={false}>{row.label}</Tag>
                <div className="grow">
                  <b>{row.title}</b>
                  {row.sub ? <small>{row.sub}</small> : null}
                </div>
                <RightOutlined />
              </a>
            ))
          )}
        </div>
      </Panel>
    </>
  );
}
