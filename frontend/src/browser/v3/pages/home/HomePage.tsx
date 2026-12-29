// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Home page (Lite): real local counts, recent records, practice status, backup and desktop entry. */
import {
  ArrowRightOutlined,
  CloudDownloadOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  FileTextOutlined,
  FormOutlined,
  PlusOutlined,
  RightOutlined,
  RobotOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { Button, Progress, Tag } from "antd";
import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { PROFILE_SECTIONS } from "../../../core/contract";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { shortTime, useAsyncData } from "../../ui/data";
import { useV3 } from "../../ui/context";
import { Action, Blank, LinkBtn, Panel } from "../../ui/primitives";
import { templateKeyFrom, templateName } from "../../ui/resumeLabels";
import { TEMPLATE_COLOR, TEMPLATE_ORDER } from "../resumes/workbenchTypes";
import { headerText } from "../resumes/workbenchDoc";
import { fetchResumeRow, workFromRow } from "../resumes/resumeStore";
import JobFormModal from "../jobs/JobFormModal";

interface SessionRow {
  id: number;
  job_title: string;
  company: string;
  rounds: number;
  status: string;
  updated_at: string;
  created_at: string;
}
interface ResumeItem {
  id: number;
  title: string;
  template: string;
  updatedAt: string;
  name: string;
}
interface JobItem {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string;
}
interface ActiveSession {
  id: number;
  jobTitle: string;
  company: string;
  answered: number;
  rounds: number;
}
interface FinishedSession {
  id: number;
  jobTitle: string;
  updatedAt: string;
}
interface HomeData {
  name: string;
  complete: number;
  resumes: ResumeItem[];
  jobs: JobItem[];
  active: ActiveSession | null;
  finished: FinishedSession | null;
  sessions: number;
}

const EMPTY: HomeData = {
  name: "",
  complete: 0,
  resumes: [],
  jobs: [],
  active: null,
  finished: null,
  sessions: 0,
};

function parseValues(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return (raw ?? {}) as Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function loadHome(db: BrowserDatabasePort): Promise<HomeData> {
  const [profileRows, resumeMeta, jobs, sessions] = await Promise.all([
    db.all<{ section_key: string; values: unknown }>(
      'SELECT section_key, "values" FROM profile_entry WHERE deleted_at IS NULL',
    ),
    db.all<{ id: number; title: string; template: string; updated_at: string; created_at: string }>(
      "SELECT id, title, template, updated_at, created_at FROM resume_record WHERE deleted_at IS NULL ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT 3",
    ),
    db.all<JobItem>(
      "SELECT id, title, company, location, salary FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 4",
    ),
    db.all<{
      id: number;
      job_title: string;
      company: string;
      rounds: number;
      status: string;
      updated_at: string;
      created_at: string;
    }>(
      "SELECT id, job_title, company, rounds, status, updated_at, created_at FROM interview_session ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT 50",
    ),
  ]);
  let name = "";
  const filled = new Set<string>();
  for (const row of profileRows) {
    const values = parseValues(row.values);
    for (const [key, value] of Object.entries(values)) {
      if (String(value ?? "").trim()) filled.add(row.section_key);
      if (!name && (key === "basic_info.name" || key === "name")) name = String(value ?? "").trim();
    }
  }
  const complete = PROFILE_SECTIONS.reduce(
    (count, section) => count + (filled.has(section.key) ? 1 : 0),
    0,
  );
  const resumes: ResumeItem[] = [];
  for (const row of resumeMeta) {
    let candidate = "";
    let template = row.template;
    try {
      const full = await fetchResumeRow(db, row.id);
      if (full) {
        const loaded = workFromRow(full);
        candidate = headerText(loaded.work.doc, V3.s_name_place).trim();
        template = loaded.work.template || template;
      }
    } catch {
      // A damaged row should still be listed; editing it will surface the real error.
    }
    resumes.push({
      id: row.id,
      title: row.title,
      template,
      updatedAt: row.updated_at || row.created_at,
      name: candidate,
    });
  }
  const active = sessions.find((s: SessionRow) => s.status === "active") ?? null;
  let answered = 0;
  if (active) {
    const count = await db.get<{ total: number }>(
      "SELECT COUNT(*) AS total FROM interview_message WHERE session_id = ? AND role = 'user' AND phase = 'interview'",
      [active.id],
    );
    answered = Number(count?.total ?? 0);
  }
  const finished = sessions.find((s: SessionRow) => s.status === "finished") ?? null;
  return {
    name,
    complete,
    resumes,
    jobs,
    active: active
      ? {
          id: active.id,
          jobTitle: active.job_title,
          company: active.company,
          answered,
          rounds: Math.max(1, active.rounds || 1),
        }
      : null,
    finished: finished
      ? {
          id: finished.id,
          jobTitle: finished.job_title,
          updatedAt: finished.updated_at || finished.created_at,
        }
      : null,
    sessions: sessions.length,
  };
}

function Row({
  title,
  sub,
  left,
  onClick,
  children,
}: {
  title: string;
  sub?: string;
  left?: ReactNode;
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="lr">
      {left}
      <div className="grow">
        {onClick ? (
          <Button className="txt" type="text" onClick={onClick}>
            {title}
          </Button>
        ) : (
          <strong>{title}</strong>
        )}
        {sub ? <small>{sub}</small> : null}
      </div>
      {children}
    </div>
  );
}

export default function HomePage() {
  const platform = useBrowserPlatform();
  const { go, open, refresh, refreshKey } = useV3();
  const { t } = useI18n();
  const db = platform.db;
  const state = useAsyncData<HomeData>(() => loadHome(db), [db, refreshKey]);
  const [jobOpen, setJobOpen] = useState(false);
  if (state.loading && !state.data) return <div className="v3-loading">{V3.s_300ee3de}</div>;
  if (state.error && !state.data) {
    return (
      <Panel>
        <div className="padded">
          <Blank title={errorText(t, state.error)} />
        </div>
      </Panel>
    );
  }
  const d = state.data ?? EMPTY;
  const rate = Math.round((d.complete / PROFILE_SECTIONS.length) * 100);
  const metrics: [string, string | number, ReactNode, string][] = [
    [V3.lite_stat_resumes, d.resumes.length, <FileTextOutlined key="i" />, "/resumes"],
    [V3.lite_stat_jobs, d.jobs.length, <SearchOutlined key="i" />, "/jobs"],
    [V3.lite_stat_interviews, d.sessions, <RobotOutlined key="i" />, "/interview"],
    [V3.lite_stat_profile, V3.t_lite_profile_rate(rate), <DatabaseOutlined key="i" />, "/profile"],
  ];
  return (
    <>
      <div className="welcome">
        <div>
          <h1>
            {!d.resumes.length && !d.jobs.length && !d.name
              ? V3.lite_welcome_empty
              : `${V3.lite_hello_prefix}${d.name}`}
          </h1>
          <small>{V3.lite_home_subtitle}</small>
        </div>
        <div className="quick">
          <Action type="primary" icon={<PlusOutlined />} onClick={() => go("/resumes?new=1")}>
            {V3.lite_new_resume}
          </Action>
          <Action icon={<FormOutlined />} onClick={() => setJobOpen(true)}>
            {V3.lite_add_job}
          </Action>
          <Action icon={<RobotOutlined />} onClick={() => go("/interview")}>
            {V3.lite_mock_interview}
          </Action>
        </div>
      </div>
      <div className="stats">
        {metrics.map(([label, value, icon, to], index) => (
          <a
            key={label}
            href={`#${to}`}
            onClick={(event) => {
              event.preventDefault();
              go(to);
            }}
          >
            <span className={`sym c${index}`}>{icon}</span>
            <div>
              <small>{label}</small>
              <strong>{value}</strong>
            </div>
            <RightOutlined />
          </a>
        ))}
      </div>
      <div className="homecols">
        <div className="stack">
          <Panel
            title={V3.lite_recent_resumes}
            icon={<FileTextOutlined />}
            extra={
              <LinkBtn onClick={() => go("/resumes")}>
                {V3.lite_view_all} <RightOutlined />
              </LinkBtn>
            }
          >
            <div className="padlist">
              {d.resumes.map((resume) => {
                const key = templateKeyFrom(resume.template);
                const style = {
                  "--t": TEMPLATE_COLOR[Math.max(0, TEMPLATE_ORDER.indexOf(key))],
                } as CSSProperties;
                const thumb = (
                  <div className="mini" style={style}>
                    <b>{resume.name || resume.title}</b>
                    <i />
                    <i />
                    <i />
                  </div>
                );
                return (
                  <Row
                    key={resume.id}
                    left={thumb}
                    title={resume.title}
                    sub={`${templateName(key)} · ${shortTime(resume.updatedAt)}`}
                    onClick={() => go(`/resumes/preview?resume_id=${resume.id}`)}
                  >
                    <LinkBtn onClick={() => go(`/resumes/edit?resume_id=${resume.id}`)}>
                      {V3.lite_continue_edit}
                    </LinkBtn>
                  </Row>
                );
              })}
              {!d.resumes.length ? (
                <Blank title={V3.lite_no_resumes}>
                  <Action icon={<PlusOutlined />} onClick={() => go("/resumes?new=1")}>
                    {V3.lite_new_resume}
                  </Action>
                </Blank>
              ) : null}
            </div>
          </Panel>
          <Panel
            title={V3.lite_recent_jobs}
            icon={<SearchOutlined />}
            extra={
              <LinkBtn onClick={() => go("/jobs")}>
                {V3.lite_view_all} <RightOutlined />
              </LinkBtn>
            }
          >
            <div className="padlist">
              {d.jobs.map((job) => (
                <Row
                  key={job.id}
                  title={job.title}
                  sub={`${job.company} · ${job.location}`}
                  onClick={() => go(`/jobs?detail=${job.id}`)}
                >
                  <b className="wage">{job.salary}</b>
                </Row>
              ))}
              {!d.jobs.length ? <Blank title={V3.lite_no_jobs} inline /> : null}
            </div>
          </Panel>
        </div>
        <div className="stack">
          <Panel
            title={V3.lite_interview_practice}
            icon={<RobotOutlined />}
            extra={
              <LinkBtn onClick={() => go("/interview?tab=bank")}>
                {V3.lite_my_banks} <RightOutlined />
              </LinkBtn>
            }
          >
            <div className="padlist">
              {d.active ? (
                <div className="session">
                  <Tag color="blue">{V3.lite_paused}</Tag>
                  <b>{d.active.jobTitle}</b>
                  <small>
                    {V3.t_lite_resume_job_meta(
                      d.active.company,
                      V3.t_lite_question_progress(d.active.answered + 1, d.active.rounds),
                    )}
                  </small>
                  <Progress
                    percent={Math.min(100, Math.round((d.active.answered / d.active.rounds) * 100))}
                    showInfo={false}
                  />
                  <Action
                    block
                    type="primary"
                    onClick={() => go(`/interview?tab=session&session=${d.active?.id}`)}
                  >
                    {V3.lite_continue_interview}
                  </Action>
                </div>
              ) : null}
              {d.finished ? (
                <Row
                  title={d.finished.jobTitle}
                  sub={shortTime(d.finished.updatedAt)}
                  onClick={() => go(`/interview?tab=session&session=${d.finished?.id}&report=1`)}
                >
                  <LinkBtn
                    onClick={() => go(`/interview?tab=session&session=${d.finished?.id}&report=1`)}
                  >
                    {V3.lite_view_report}
                  </LinkBtn>
                </Row>
              ) : null}
              {!d.active && !d.finished ? <Blank title={V3.lite_no_practice} inline /> : null}
            </div>
          </Panel>
          <Panel title={V3.lite_data_security} icon={<DatabaseOutlined />}>
            <div className="lp stack compact">
              <p>{V3.lite_only_browser_note}</p>
              <Action
                block
                icon={<CloudDownloadOutlined />}
                onClick={() => go("/settings?tab=backup")}
              >
                {V3.lite_backup_data}
              </Action>
            </div>
          </Panel>
          <div className="desktopbox">
            <DesktopOutlined />
            <div className="grow">
              <b>{V3.lite_desktop_title}</b>
              <small>{V3.lite_desktop_desc}</small>
              <LinkBtn onClick={() => open("version")}>
                {V3.lite_desktop_link} <ArrowRightOutlined />
              </LinkBtn>
            </div>
          </div>
        </div>
      </div>
      <JobFormModal
        open={jobOpen}
        job={null}
        onClose={() => setJobOpen(false)}
        onSaved={() => {
          setJobOpen(false);
          refresh();
        }}
      />
    </>
  );
}
