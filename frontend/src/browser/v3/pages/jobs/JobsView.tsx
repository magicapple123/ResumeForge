// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 岗位广场 (Lite): real job grid, filters, favorites, multi-select batch AI and hard delete. */
import { HistoryOutlined, PlusOutlined, RobotOutlined, StarOutlined } from "@ant-design/icons";
import { App, Button, Checkbox, Tag } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useI18n } from "../../../../i18n/i18nContext";
import { JOB_TYPE_OPTIONS } from "../../../../types/job";
import { jobTypeLabel } from "../../../features/jobs/jobFields";
import { getJob, listJobs, type JobRecord } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Action, Blank, LinkBtn, Panel, Pick, Query } from "../../ui/primitives";
import CompareJobsModal from "./CompareJobsModal";
import JobDetailDrawer from "./JobDetailDrawer";
import JobFormModal from "./JobFormModal";
import JobImportModal from "./JobImportModal";
import { ALL_TYPE, JobStar, JobStatusTag, parseJobId } from "./jobUi";

const TYPE_VALUES = JOB_TYPE_OPTIONS.map((option) => option.value);

export default function JobsView({
  variant = "jobs",
}: {
  variant?: "jobs" | "favorites" | "trash";
}) {
  const platform = useBrowserPlatform();
  const db = platform.db;
  const { t } = useI18n();
  const { go, refresh, message } = useV3();
  const { modal } = App.useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [rawQuery, setRawQuery] = useState(() => params.get("q") ?? "");
  const [q, setQ] = useState(() => (params.get("q") ?? "").trim());
  const [kind, setKind] = useState(() => params.get("job_type") ?? ALL_TYPE);
  const [favorite, setFavorite] = useState(variant === "favorites");
  const [selected, setSelected] = useState<number[]>([]);
  const [detail, setDetail] = useState<JobRecord | null>(null);
  const [editing, setEditing] = useState<JobRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(() => params.get("import") === "1");
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTab, setCompareTab] = useState<"settings" | "history">("history");

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(rawQuery.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const jobIdParam = parseJobId(params.get("detail") ?? params.get("job_id"));
  useEffect(() => {
    if (jobIdParam === null) return;
    let alive = true;
    getJob(db, jobIdParam)
      .then((job) => {
        if (alive && job && !job.deleted_at) setDetail(job);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [db, jobIdParam]);

  const state = useAsyncData(
    () =>
      listJobs(db, {
        view: "active",
        q,
        jobType: kind === ALL_TYPE ? "" : kind,
        favoriteOnly: favorite,
        limit: 500,
      }),
    [db, q, kind, favorite],
  );

  const list = useMemo(() => state.data?.items ?? [], [state.data]);
  const same = list.length > 0 && list.every((job) => selected.includes(job.id));

  const toggle = (id: number, checked: boolean) =>
    setSelected((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));

  const remove = async (job: JobRecord) => {
    try {
      await db.run("DELETE FROM job WHERE id = ?", [job.id]);
      setSelected((prev) => prev.filter((id) => id !== job.id));
      message.success(V3.lite_job_deleted);
      refresh();
    } catch (error) {
      message.error(errorText(t, error));
    }
  };

  const confirmDelete = (job: JobRecord) => {
    modal.confirm({
      title: V3.lite_delete_job_title,
      content: V3.t_lite_delete_job_body(job.title),
      okText: V3.lite_confirm_delete,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: () => remove(job),
    });
  };

  const aiUrl = (workflow: string, ids: number[]) =>
    `/ai?workflow=${encodeURIComponent(workflow)}&jobs=${ids.join(",")}`;

  const openDetail = (job: JobRecord) => setDetail(job);
  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (job: JobRecord) => {
    setDetail(null);
    setEditing(job);
    setFormOpen(true);
  };

  return (
    <>
      <div className="heading">
        <div>
          <h1>{V3.s_ec045bba}</h1>
        </div>
        <div className="row wrap">
          <Action icon={<RobotOutlined />} onClick={() => setImportOpen(true)}>
            {V3.lite_recognize_job}
          </Action>
          <Action type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {V3.lite_add_job}
          </Action>
        </div>
      </div>
      <Panel>
        <div className="lp stack compact">
          <div className="row wrap jobfilters">
            <Query
              hint={V3.lite_job_search_ph}
              v={rawQuery}
              set={setRawQuery}
              aria-label={V3.lite_job_search_ph}
            />
            <Pick
              list={[ALL_TYPE, ...TYPE_VALUES]}
              value={kind}
              onChange={setKind}
              label={V3.lite_template_label}
            />
            <Action
              type={favorite ? "primary" : "default"}
              icon={<StarOutlined />}
              onClick={() => setFavorite((value) => !value)}
            >
              {V3.lite_favorite}
            </Action>
            <div className="stretch" />
            <Action
              icon={<HistoryOutlined />}
              onClick={() => {
                setCompareTab("history");
                setCompareOpen(true);
              }}
            >
              {V3.lite_history}
            </Action>
          </div>
          <div className="row wrap selectrow">
            <Checkbox
              checked={same}
              onChange={(event) =>
                setSelected(event.target.checked ? list.map((job) => job.id) : [])
              }
            >
              {V3.lite_select_all}
            </Checkbox>
            <span className="muted">
              {selected.length
                ? V3.t_lite_selected_n(selected.length)
                : V3.t_lite_total_n(list.length)}
            </span>
            <div className="stretch" />
            <Button
              disabled={!selected.length || undefined}
              onClick={() => go(aiUrl("job_match", selected))}
            >
              {V3.lite_match_analysis}
            </Button>
            <Button
              type="primary"
              disabled={selected.length < 2 || undefined}
              onClick={() => {
                setCompareTab("settings");
                setCompareOpen(true);
              }}
            >
              {V3.lite_compare_jobs}
            </Button>
          </div>
        </div>
      </Panel>
      {state.error ? (
        <Panel>
          <div className="padded">
            <Blank title={errorText(t, state.error)} />
          </div>
        </Panel>
      ) : state.loading && !state.data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : (
        <div className="jobgrid">
          {list.map((job) => (
            <div className="panel jobtile" key={job.id}>
              <div className="row">
                <Checkbox
                  aria-label={job.title}
                  checked={selected.includes(job.id)}
                  onChange={(event) => toggle(job.id, event.target.checked)}
                />
                <div className="grow">
                  <Button className="txt" type="text" onClick={() => openDetail(job)}>
                    {job.title}
                  </Button>
                </div>
                <b className="wage">{job.salary}</b>
                <JobStar job={job} />
              </div>
              <div>
                {job.company}
                {"\u3000"}
                <span className="muted" style={{ display: "inline" }}>
                  {job.location} · {jobTypeLabel(job.job_type, t)}
                </span>
              </div>
              <div className="row wrap">
                <JobStatusTag value={job.status} />
                {job.keywords.map((keyword) => (
                  <Tag key={keyword.name}>{keyword.name}</Tag>
                ))}
              </div>
              <div className="row rule">
                <LinkBtn onClick={() => go(aiUrl("jd_analysis", [job.id]))}>
                  {V3.lite_jd_analysis}
                </LinkBtn>
                <LinkBtn onClick={() => go(aiUrl("job_match", [job.id]))}>
                  {V3.lite_match_analysis}
                </LinkBtn>
                <div className="stretch" />
                <LinkBtn onClick={() => openEdit(job)}>{V3.lite_edit}</LinkBtn>
                <LinkBtn danger onClick={() => confirmDelete(job)}>
                  {V3.lite_delete}
                </LinkBtn>
              </div>
            </div>
          ))}
        </div>
      )}
      {!state.loading && !state.error && !list.length ? (
        <Blank title={V3.lite_no_jobs_match} />
      ) : null}
      <JobDetailDrawer
        job={detail}
        onClose={() => setDetail(null)}
        onEdit={openEdit}
        onResume={(job) => go(`/resumes/edit?new=1&job_id=${job.id}`)}
        onAnalyze={(job) => go(aiUrl("jd_analysis", [job.id]))}
        onMatch={(job) => go(aiUrl("job_match", [job.id]))}
        onBank={(job) => go(`/interview?tab=bank&job=${job.id}`)}
        onMock={(job) => go(`/interview?tab=session&job=${job.id}`)}
      />
      <JobFormModal
        open={formOpen}
        job={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          refresh();
        }}
      />
      <JobImportModal
        key={importOpen ? "import-open" : "import-closed"}
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          if (params.get("import") === "1") navigate("/jobs", { replace: true });
        }}
      />
      <CompareJobsModal
        key={compareOpen ? "open" : "closed"}
        open={compareOpen}
        initialTab={compareTab}
        jobs={list.filter((job) => selected.includes(job.id))}
        onClose={() => setCompareOpen(false)}
      />
    </>
  );
}
