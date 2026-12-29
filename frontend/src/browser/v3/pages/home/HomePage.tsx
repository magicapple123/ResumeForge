// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Home page (S01/S02): real local counts, reminders, todo, shortcuts and recent records. */
import {
  AppstoreOutlined,
  DatabaseOutlined,
  EditOutlined,
  FileTextOutlined,
  RightOutlined,
  RocketOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Checkbox, Steps } from "antd";
import type { CSSProperties, ReactNode } from "react";
import type { ReminderRow } from "../../../features/tracker/reminderRepository";
import { useBrowserPlatform } from "../../../platform/context";
import { templateName } from "../../ui/resumeLabels";
import { ReminderCard, formatShort } from "./HomeReminders";
import { useAsyncData } from "../../ui/data";
import { useV3 } from "../../ui/context";
import { Action, Blank, LinkBtn, Panel } from "../../ui/primitives";
import { navIcon, nameOf } from "../../shell/nav";

const DEFAULT_SHORTCUTS = ["/jobs", "/resumes", "/tracker", "/interview", "/ai"];
const SHORTCUTS_PREF = "browser.v3.shortcuts";

interface HomeData {
  jobs: {
    id: number;
    title: string;
    company: string;
    location: string;
    status: string;
    updated_at: string;
    posted_at: string;
  }[];
  resumes: { id: number; title: string; jobTitle: string; template: string; updatedAt: string }[];
  reminders: ReminderRow[];
  trackCount: number;
  profileCount: number;
  interviewCount: number;
  shortcuts: string[];
}

const EMPTY_HOME: HomeData = {
  jobs: [],
  resumes: [],
  reminders: [],
  trackCount: 0,
  profileCount: 0,
  interviewCount: 0,
  shortcuts: DEFAULT_SHORTCUTS,
};

export default function HomePage() {
  const platform = useBrowserPlatform();
  const { go, open, refreshKey } = useV3();
  const db = platform.db;

  const state = useAsyncData<HomeData>(async () => {
    const [jobRes, resumeRows, reminders, tracks, profileCount, interviewCount, shortcuts] =
      await Promise.all([
        db.all<HomeData["jobs"][number]>(
          "SELECT id, title, company, location, status, updated_at, posted_at FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 500",
        ),
        db.all<{
          id: number;
          title: string;
          job_title: string;
          template: string;
          updated_at: string;
          created_at: string;
        }>(
          "SELECT id, title, job_title, template, updated_at, created_at FROM resume_record WHERE deleted_at IS NULL AND draft = 0 ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT 500",
        ),
        db.all<ReminderRow>(
          "SELECT id, title, remind_at, kind, status, track_id, job_id, resume_id, note, recurrence, recurrence_until, last_notified_at, external_resume_id, source_mail_message_id, created_at, updated_at, deleted_at, NULL AS occurrence_status FROM reminder WHERE deleted_at IS NULL ORDER BY remind_at ASC LIMIT 200",
        ),
        db.get<{ total: number }>(
          "SELECT COUNT(*) AS total FROM application_track WHERE deleted_at IS NULL",
        ),
        db.get<{ total: number }>(
          "SELECT COUNT(*) AS total FROM profile_entry WHERE deleted_at IS NULL",
        ),
        db.get<{ total: number }>(
          "SELECT (SELECT COUNT(*) FROM interview_experience WHERE deleted_at IS NULL) + (SELECT COUNT(*) FROM question_bank_record WHERE deleted_at IS NULL) + (SELECT COUNT(*) FROM interview_review_record WHERE deleted_at IS NULL) AS total",
        ),
        platform.prefs.get<string[] | null>(SHORTCUTS_PREF, null),
      ]);
    const storedShortcuts =
      Array.isArray(shortcuts) && shortcuts.length > 0
        ? shortcuts.filter((key) => key !== "/" && key !== "/search")
        : DEFAULT_SHORTCUTS;
    return {
      jobs: jobRes,
      resumes: resumeRows.map((r) => ({
        id: r.id,
        title: r.title,
        jobTitle: r.job_title,
        template: r.template,
        updatedAt: r.updated_at || r.created_at,
      })),
      reminders,
      trackCount: Number(tracks?.total ?? 0),
      profileCount: Number(profileCount?.total ?? 0),
      interviewCount: Number(interviewCount?.total ?? 0),
      shortcuts: storedShortcuts,
    };
  }, [platform, refreshKey]);

  if (state.loading && !state.data) return <div className="v3-loading">{V3.s_300ee3de}</div>;
  const data = state.data ?? EMPTY_HOME;
  const openJobs = data.jobs.filter((j) => j.status === V3.s_505002a2).length;
  const first = data.resumes.length === 0 && data.trackCount === 0;

  const metrics: [string, number, ReactNode, string, string][] = [
    [V3.s_eb1ace44, data.jobs.length, <SearchOutlined key="i" />, "/jobs", "blue"],
    [V3.s_f33502d6, openJobs, <RocketOutlined key="i" />, V3.s_3df6b4fd, "green"],
    [V3.s_1d6c5f24, data.resumes.length, <FileTextOutlined key="i" />, "/resumes", "purple"],
  ];

  const todo = [
    {
      title: V3.s_2cdae8c4,
      note: data.profileCount ? V3.s_b21dade5 : V3.s_fd833c87,
      url: "/profile",
      done: data.profileCount > 0,
    },
    {
      title: V3.s_feb7efb7,
      note: data.resumes.length ? V3.t_b54c83cc(data.resumes.length) : V3.s_ed07f8be,
      url: "/resumes",
      done: data.resumes.length > 0,
    },
    {
      title: V3.s_fd2c1523,
      note: data.interviewCount ? V3.s_c5b352d2 : V3.s_414d83d3,
      url: "/interview",
      done: data.interviewCount > 0,
    },
  ];
  const doneCount = todo.filter((t) => t.done).length;
  const stepsCurrent = data.profileCount === 0 ? 0 : data.jobs.length === 0 ? 1 : 2;

  return (
    <>
      {first ? (
        <Panel
          title={V3.s_9d724d63}
          icon={<RocketOutlined />}
          extra={<LinkBtn onClick={() => open("guide")}>{V3.s_06c1e769}</LinkBtn>}
        >
          <div className="padded stack">
            <Steps
              size="small"
              current={stepsCurrent}
              items={[
                { title: V3.s_f9d646df, description: V3.s_4a0569f5 },
                { title: V3.s_92adc25c, description: V3.s_c6e4a5de },
                { title: V3.s_41a7426b, description: V3.s_fc16e8ea },
              ]}
            />
            <div className="row wrap">
              <Action
                type="primary"
                onClick={() =>
                  go(
                    data.profileCount === 0
                      ? "/profile"
                      : data.jobs.length === 0
                        ? "/jobs"
                        : "/resumes",
                  )
                }
              >
                {data.profileCount === 0
                  ? V3.s_278c91fc
                  : data.jobs.length === 0
                    ? V3.s_bf81bef8
                    : V3.s_6866e9ae}
              </Action>
              <LinkBtn onClick={() => go(V3.s_9d01050d)}>{V3.s_03ac30ee}</LinkBtn>
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="metrics">
        {metrics.map(([label, value, ico, link, cls]) => (
          <a
            href={`#${link}`}
            className={`metric ${cls}`}
            key={label}
            onClick={(event) => {
              event.preventDefault();
              go(link);
            }}
          >
            <span className="symbol">{ico}</span>
            <div>
              <div>{label}</div>
              <strong>{value}</strong>
            </div>
            <RightOutlined className="turn" />
          </a>
        ))}
      </div>

      <div className={first ? "" : "focusgrid"}>
        <ReminderCard list={data.reminders} />
        {!first ? (
          <Panel
            title={V3.s_749289cd}
            icon={<ThunderboltOutlined />}
            extra={
              <span className="muted">
                {doneCount} / {todo.length} {V3.s_6666f97c}
              </span>
            }
          >
            <div className="lines">
              {todo.map((item) => (
                <div key={item.title} className={`line todo ${item.done ? "done" : ""}`}>
                  <Checkbox aria-label={item.title} checked={item.done} disabled />
                  <a
                    href={`#${item.url}`}
                    className="row grow"
                    onClick={(event) => {
                      event.preventDefault();
                      go(item.url);
                    }}
                  >
                    <div className="grow">
                      <strong>{item.title}</strong>
                      <small>{item.note}</small>
                    </div>
                    <RightOutlined />
                  </a>
                </div>
              ))}
            </div>
          </Panel>
        ) : null}
      </div>

      <Panel
        title={V3.s_73f33421}
        icon={<AppstoreOutlined />}
        extra={
          <LinkBtn icon={<EditOutlined />} onClick={() => open("shortcuts")}>
            {V3.s_fda22a30}
          </LinkBtn>
        }
      >
        <div className="shortcuts" style={{ "--count": data.shortcuts.length } as CSSProperties}>
          {data.shortcuts.map((p) => (
            <a
              className="short"
              key={p}
              href={`#${p}`}
              onClick={(event) => {
                event.preventDefault();
                go(p);
              }}
            >
              {navIcon(p)}
              <span>{nameOf(p)}</span>
            </a>
          ))}
        </div>
      </Panel>

      {!first ? (
        <div className="twins">
          <Panel
            title={V3.s_cafac555}
            icon={navIcon("/jobs")}
            extra={<LinkBtn onClick={() => go("/jobs")}>{V3.s_ed2172fd}</LinkBtn>}
          >
            {data.jobs.length ? (
              <div className="lines">
                {data.jobs.slice(0, 4).map((x) => (
                  <a
                    key={x.id}
                    href={`/jobs?job_id=${x.id}`}
                    className="line listlink"
                    onClick={(event) => {
                      event.preventDefault();
                      go(`/jobs?job_id=${x.id}`);
                    }}
                  >
                    <div className="grow">
                      <strong>{x.title}</strong>
                      <small>
                        {x.company} · {x.location || V3.s_09c4fc25}
                      </small>
                    </div>
                    <span className="muted">{formatShort(x.updated_at || x.posted_at)}</span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="padded">
                <Blank inline title={V3.s_4f9ba235} />
              </div>
            )}
          </Panel>
          <Panel
            title={V3.s_2bc3624d}
            icon={navIcon("/resumes")}
            extra={<LinkBtn onClick={() => go("/resumes")}>{V3.s_ed2172fd}</LinkBtn>}
          >
            {data.resumes.length ? (
              <div className="lines">
                {data.resumes.slice(0, 4).map((x) => (
                  <a
                    key={x.id}
                    href={`/resumes/preview?resume_id=${x.id}`}
                    className="line listlink"
                    onClick={(event) => {
                      event.preventDefault();
                      go(`/resumes/preview?resume_id=${x.id}`);
                    }}
                  >
                    <div className="grow">
                      <strong>{x.title}</strong>
                      <small>
                        {x.jobTitle || V3.s_d8ee1960} · {templateName(x.template)}
                      </small>
                    </div>
                    <span className="muted">{formatShort(x.updatedAt)}</span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="padded">
                <Blank inline title={V3.s_4f9ba235} />
              </div>
            )}
          </Panel>
        </div>
      ) : null}

      <div className="footnote">
        <DatabaseOutlined />
        <span>{V3.s_f950cb8d}</span>
        <LinkBtn onClick={() => go(V3.s_9d01050d)}>{V3.s_97122463}</LinkBtn>
      </div>
    </>
  );
}
