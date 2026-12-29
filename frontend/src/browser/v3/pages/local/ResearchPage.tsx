// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 公司调研 /research — S54: manual company notes (never faked as an automatic run). */
import { EditOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal, Select, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { shortTime, useAsyncData } from "../../ui/data";
import { useV3 } from "../../ui/context";
import { Blank, Heading, LinkBtn, Panel, Query } from "../../ui/primitives";
import { manualSources, navIcon, sourcesLabel, utcNow } from "./localShared";
import "./local.css";

interface ResearchRow {
  id: number;
  company: string;
  brief_markdown: string;
  sources: string;
  status: string;
  created_at: string;
  job_id: number | null;
}

interface JobRow {
  id: number;
  title: string;
  company: string;
  note: string;
}

interface Draft {
  id: number | null;
  company: string;
  body: string;
  source: string;
  jobId: number | null;
  originalSource: string;
  originalSources: string;
}

export default function ResearchPage() {
  const { go, open, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(async () => {
    const [rows, jobs] = await Promise.all([
      db.all<ResearchRow>(
        "SELECT id, company, brief_markdown, sources, status, created_at, job_id FROM company_research_run WHERE brief_markdown <> '' OR company <> '' ORDER BY created_at DESC, id DESC",
      ),
      db.all<JobRow>(
        "SELECT id, title, company, note FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      ),
    ]);
    return { rows, jobs };
  }, [db]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const rows = data?.rows ?? [];
  const jobs = data?.jobs ?? [];
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((row) =>
        `${row.company} ${row.brief_markdown} ${sourcesLabel(row.sources)}`
          .toLowerCase()
          .includes(needle),
      )
    : rows;

  const companyOptions = Array.from(
    new Set(jobs.map((job) => job.company.trim()).filter(Boolean)),
  ).map((company) => ({ value: company, label: company }));

  const newDraft = () => {
    setFormError("");
    setDraft({
      id: null,
      company: "",
      body: "",
      source: "",
      jobId: null,
      originalSource: "",
      originalSources: "",
    });
  };

  const openFromJob = (company?: string) => {
    if (!company) return;
    const related = jobs.filter((job) => job.company === company);
    const body = related
      .map((job) => [job.title.trim(), job.note.trim()].filter(Boolean).join(" · "))
      .filter(Boolean)
      .join("\n");
    setFormError("");
    setDraft({
      id: null,
      company,
      body,
      source: V3.s_ec045bba,
      jobId: related[0]?.id ?? null,
      originalSource: "",
      originalSources: "",
    });
  };

  const openEdit = (row: ResearchRow) => {
    const label = sourcesLabel(row.sources) || V3.s_380a4876;
    setFormError("");
    setDraft({
      id: row.id,
      company: row.company,
      body: row.brief_markdown,
      source: label,
      jobId: row.job_id,
      originalSource: label,
      originalSources: row.sources,
    });
  };

  const save = async () => {
    if (!draft || saving) return;
    const company = draft.company.trim();
    const body = draft.body.trim();
    if (!company) {
      setFormError(V3.s_1987ad61);
      return;
    }
    if (!body) {
      setFormError(V3.s_3fd40ec2);
      return;
    }
    const sourceLabel = draft.source.trim() || V3.s_380a4876;
    const sources =
      draft.id !== null && sourceLabel === draft.originalSource
        ? draft.originalSources
        : manualSources(sourceLabel);
    setSaving(true);
    setFormError("");
    try {
      if (draft.id === null) {
        await db.mutate(async (tx) => {
          await tx.run(
            "INSERT INTO company_research_run (company, company_raw, brief_markdown, sources, status, created_at, job_id) VALUES (?, ?, ?, ?, 'manual', ?, ?)",
            [company, company, body, sources, utcNow(), draft.jobId],
          );
        });
      } else {
        await db.mutate(async (tx) => {
          await tx.run(
            "UPDATE company_research_run SET company = ?, company_raw = ?, brief_markdown = ?, sources = ?, job_id = ? WHERE id = ?",
            [company, company, body, sources, draft.jobId, draft.id],
          );
        });
      }
      setDraft(null);
      message.success(V3.s_3b446fad);
      refresh();
    } catch (err) {
      setFormError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Heading
        title={V3.s_b8d3501a}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={newDraft}>
            {V3.s_e903ceed}
          </Button>
        }
      />
      <div className="stack">
        <div className="row wrap between">
          <Query hint={V3.s_e527898c} v={query} set={setQuery} />
          <Select
            aria-label={V3.s_4864ce3d}
            placeholder={V3.s_4864ce3d}
            value={undefined}
            options={companyOptions}
            showSearch
            allowClear
            style={{ minWidth: 200 }}
            onChange={(value?: string) => openFromJob(value)}
          />
        </div>
        {error ? (
          <Panel>
            <div className="padded">
              <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
            </div>
          </Panel>
        ) : !data ? (
          <div className="v3-loading">{V3.s_300ee3de}</div>
        ) : filtered.length === 0 ? (
          <Panel>
            {rows.length === 0 ? (
              <Blank title={V3.s_721ee2d5}>
                <LinkBtn icon={<PlusOutlined />} onClick={newDraft}>
                  {V3.s_e903ceed}
                </LinkBtn>
              </Blank>
            ) : (
              <Blank title={V3.s_69b8180e} />
            )}
          </Panel>
        ) : (
          <div className="twins">
            {filtered.map((row) => (
              <Panel
                key={row.id}
                title={row.company.trim() || V3.s_82949694}
                icon={navIcon("/research")}
                extra={
                  <LinkBtn icon={<EditOutlined />} onClick={() => openEdit(row)}>
                    {V3.s_fda22a30}
                  </LinkBtn>
                }
              >
                <div className="padded stack">
                  <p className="local-note">{row.brief_markdown || V3.s_0e66b6c3}</p>
                  <small>
                    {V3.s_7bcf14cf}
                    {sourcesLabel(row.sources) || V3.s_380a4876}
                    {row.created_at ? ` · ${shortTime(row.created_at)}` : ""}
                  </small>
                  <div className="local-card-actions">
                    {row.status === "manual" || !row.status ? (
                      <Tag bordered={false}>{V3.s_5b24ce31}</Tag>
                    ) : (
                      <Tag bordered={false} color="blue">
                        {V3.s_b17fa0d3}
                      </Tag>
                    )}
                    <LinkBtn onClick={() => go("/jobs")}>
                      {V3.s_07c476f4}
                      <RightOutlined />
                    </LinkBtn>
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        )}
        <div className="row wrap">
          <Tag>{V3.s_875cda85}</Tag>
          <LinkBtn onClick={() => open("desktop")}>{V3.s_b9adf67e}</LinkBtn>
        </div>
      </div>

      <Modal
        open={draft !== null}
        title={draft?.id != null ? V3.s_08ca1918 : V3.s_b1049ec8}
        width={620}
        destroyOnHidden
        mask={{ closable: false }}
        onCancel={() => {
          if (!saving) setDraft(null);
        }}
        footer={
          <div className="row end">
            <Button onClick={() => setDraft(null)} disabled={saving}>
              {V3.s_37be2581}
            </Button>
            <Button
              type="primary"
              loading={saving}
              disabled={!draft?.company.trim() || !draft?.body.trim()}
              onClick={() => void save()}
            >
              {V3.s_a48ea550}
            </Button>
          </div>
        }
      >
        {draft ? (
          <div className="drawerform">
            {formError ? <Alert type="warning" showIcon title={formError} /> : null}
            <label className="v3-field">
              <span>{V3.s_850bb283}</span>
              <Input
                value={draft.company}
                aria-label={V3.s_94c4852f}
                placeholder={V3.s_ca95c550}
                onChange={(event) => setDraft({ ...draft, company: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_b8739476}</span>
              <Input.TextArea
                rows={7}
                aria-label={V3.s_84d24d68}
                placeholder={V3.s_640d1b0b}
                value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_c02f6605}</span>
              <Input
                value={draft.source}
                aria-label={V3.s_c63f79e6}
                placeholder={V3.s_c3744d16}
                onChange={(event) => setDraft({ ...draft, source: event.target.value })}
              />
            </label>
            <p className="local-desc">{V3.s_3ca61c6f}</p>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
