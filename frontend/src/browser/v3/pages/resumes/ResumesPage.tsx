// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Lite resume center: real covers, template creation, search/sort, duplicate, rename, hard delete. */
import { DeleteOutlined, MoreOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Dropdown, Input, Modal, Popconfirm, Select } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useBrowserPlatform } from "../../../platform/context";
import { Blank, Panel } from "../../ui/primitives";
import { TEMPLATE_KEYS, TEMPLATE_NAMES, templateName } from "../../ui/resumeLabels";
import { useV3 } from "../../ui/context";
import { createResume, fetchResumeRow, workFromRow } from "./resumeStore";
import { clone, emptyWork, type TemplateKey, type Work } from "./workbenchTypes";
import { contactText, headerText } from "./workbenchDoc";

interface Row {
  id: number;
  title: string;
  template: string;
  updated_at: string;
}

function MiniResume({ work }: { work: Work }) {
  const name = headerText(work.doc, V3.s_name_place) || work.title || V3.lite_resume_title_default;
  const contact = contactText(work.doc);
  const sections = work.doc.sections
    .map((section) => {
      const entries = section.entries.filter((e) => !e.hidden);
      if (section.entries.length > 0 && entries.length === 0) return null;
      const lines = entries.flatMap((entry) =>
        entry.items
          .filter((item) => (item.kind === "text" ? !item.hidden : item.placement !== "hidden"))
          .map((item) =>
            item.kind === "text"
              ? item.text
              : item.kind === "field"
                ? item.value
                : item.values.join(" "),
          )
          .filter((text) => text.trim()),
      );
      return { key: section.key, title: section.title || section.key, lines };
    })
    .filter((s): s is { key: string; title: string; lines: string[] } => s !== null);
  return (
    <div
      className={`rfpaper tpl-${work.template}`}
      style={{ padding: "28px 30px", color: work.style.body || "var(--rf-text-body)" }}
    >
      <div style={{ textAlign: "center", color: work.style.accent || "var(--rf-brand)" }}>
        <b style={{ fontSize: 22 }}>{name}</b>
        {contact ? <div style={{ fontSize: 9, marginTop: 4 }}>{contact}</div> : null}
      </div>
      {sections.map((section) => (
        <div key={section.key} style={{ marginTop: 12 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: work.style.accent || "var(--rf-brand)",
              borderBottom: "1px solid var(--rf-border)",
              paddingBottom: 3,
            }}
          >
            {section.title}
          </div>
          {section.lines.slice(0, 4).map((line, i) => (
            <div
              key={i}
              style={{
                fontSize: 8.5,
                lineHeight: 1.6,
                marginTop: 3,
                overflow: "hidden",
                height: 14,
              }}
            >
              {line}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function ResumesPage() {
  const platform = useBrowserPlatform();
  const { message } = App.useApp();
  const { refreshKey, refresh } = useV3();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [works, setWorks] = useState<Record<number, Work>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState<"updated" | "title">("updated");
  const [creating, setCreating] = useState(
    () => new URLSearchParams(window.location.search).get("new") === "1",
  );
  const [renaming, setRenaming] = useState<Row | null>(null);
  const [renameText, setRenameText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await platform.db.all<Row>(
        "SELECT id, title, template, updated_at FROM resume_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      );
      setRows(list);
      const previews: Record<number, Work> = {};
      for (const row of list.slice(0, 60)) {
        const full = await fetchResumeRow(platform.db, row.id);
        if (full) previews[row.id] = workFromRow(full).work;
      }
      setWorks(previews);
    } catch {
      message.error(V3.lite_load_failed);
    } finally {
      setLoading(false);
    }
  }, [platform, message]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter(
      (row) =>
        (!needle || row.title.toLowerCase().includes(needle)) &&
        (kind === "all" || row.template === kind || TEMPLATE_NAMES[row.template] === kind),
    );
    if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
    return list;
  }, [rows, q, kind, sort]);

  const openNew = async (template: TemplateKey | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const work = emptyWork(V3.lite_resume_title_default);
      if (template) work.template = template;
      const saved = await createResume(platform.db, work, null, {});
      setCreating(false);
      refresh();
      navigate(`/resumes/edit?resume_id=${saved.id}`);
    } catch {
      message.error(V3.lite_create_failed);
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (row: Row) => {
    try {
      const full = await fetchResumeRow(platform.db, row.id);
      if (!full) return;
      const loaded = workFromRow(full);
      const copy = clone(loaded.work);
      copy.title = `${row.title} ${V3.lite_duplicate}`.trim();
      await createResume(platform.db, copy, full.job_id, loaded.formatConfig);
      message.success(V3.lite_resume_duplicated);
      await load();
    } catch {
      message.error(V3.lite_duplicate_failed);
    }
  };

  const commitRename = async () => {
    if (!renaming) return;
    const title = renameText.trim();
    if (!title) return;
    try {
      await platform.db.mutate(async (tx) => {
        await tx.run(
          "UPDATE resume_record SET title = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
          [title, new Date().toISOString().slice(0, 19).replace("T", " "), renaming.id],
        );
      });
      setRenaming(null);
      message.success(V3.lite_resume_renamed);
      await load();
    } catch {
      message.error(V3.lite_rename_failed);
    }
  };

  const remove = async (row: Row) => {
    try {
      await platform.db.mutate(async (tx) => {
        await tx.run("DELETE FROM resume_version WHERE resume_id = ?", [row.id]);
        await tx.run("DELETE FROM resume_record WHERE id = ?", [row.id]);
      });
      message.success(V3.lite_resume_deleted);
      await load();
    } catch {
      message.error(V3.lite_delete_failed);
    }
  };

  const templateOptions = [
    { value: "all", label: V3.lite_all_templates },
    ...TEMPLATE_KEYS.map((key) => ({ value: key, label: templateName(key) })),
  ];

  return (
    <>
      <div className="ph row between wrap">
        <h1>{V3.s_1106f0c7}</h1>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          {V3.lite_new_resume_title}
        </Button>
      </div>
      <div className="row wrap cvfilters">
        <Input.Search
          allowClear
          aria-label={V3.lite_search}
          placeholder={V3.lite_search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <Select
          aria-label={V3.lite_template_label}
          value={kind}
          onChange={setKind}
          options={templateOptions}
          style={{ minWidth: 150 }}
        />
        <Select
          aria-label={V3.lite_sort_updated}
          value={sort}
          onChange={(value) => setSort(value as "updated" | "title")}
          options={[
            { value: "updated", label: V3.lite_sort_updated },
            { value: "title", label: V3.lite_sort_title_label },
          ]}
          style={{ minWidth: 130 }}
        />
      </div>
      {loading ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : visible.length === 0 ? (
        <Blank title={rows.length === 0 ? V3.lite_empty_resume_title : V3.s_da535254}>
          {rows.length === 0 ? (
            <div className="stack">
              <span className="muted">{V3.lite_empty_resume_body}</span>
              <div className="row wrap">
                <Button type="primary" onClick={() => void openNew(null)}>
                  {V3.lite_new_resume}
                </Button>
                <Button onClick={() => setCreating(true)}>{V3.lite_from_template}</Button>
              </div>
            </div>
          ) : null}
        </Blank>
      ) : (
        <div className="cvgrid">
          {visible.map((row) => {
            const work = works[row.id];
            return (
              <Panel cls="cvtile" key={row.id}>
                <div
                  className="cover"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/resumes/preview?resume_id=${row.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") navigate(`/resumes/preview?resume_id=${row.id}`);
                  }}
                >
                  <div>{work ? <MiniResume work={work} /> : null}</div>
                </div>
                <div className="lp stack tight">
                  <b>{row.title}</b>
                  <small className="muted">
                    {templateName(row.template)} · {row.updated_at?.slice(0, 16)}
                  </small>
                  <div className="row wrap">
                    <Button
                      type="link"
                      size="small"
                      onClick={() => navigate(`/resumes/edit?resume_id=${row.id}`)}
                    >
                      {V3.lite_edit}
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => navigate(`/resumes/preview?resume_id=${row.id}`)}
                    >
                      {V3.lite_preview}
                    </Button>
                    <Dropdown
                      trigger={["click"]}
                      menu={{
                        items: [
                          { key: "rename", label: V3.lite_rename },
                          { key: "dup", label: V3.lite_duplicate },
                        ],
                        onClick: ({ key }) => {
                          if (key === "rename") {
                            setRenaming(row);
                            setRenameText(row.title);
                          } else void duplicate(row);
                        },
                      }}
                    >
                      <Button
                        type="text"
                        size="small"
                        aria-label={V3.lite_open_menu}
                        icon={<MoreOutlined />}
                      />
                    </Dropdown>
                    <div className="stretch" />
                    <Popconfirm
                      title={V3.lite_delete_resume_title}
                      description={V3.lite_delete_resume_body}
                      okButtonProps={{ danger: true }}
                      okText={V3.lite_confirm_delete_resume}
                      cancelText={V3.lite_cancel}
                      onConfirm={() => remove(row)}
                    >
                      <Button
                        type="text"
                        size="small"
                        danger
                        aria-label={V3.lite_delete}
                        icon={<DeleteOutlined />}
                      />
                    </Popconfirm>
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <Modal
        open={creating}
        title={V3.lite_new_resume_title}
        onCancel={() => setCreating(false)}
        footer={null}
        width={620}
      >
        <div className="stack">
          <Button block onClick={() => void openNew(null)} loading={busy || undefined}>
            {V3.lite_new_resume} · {V3.lite_blank_desc}
          </Button>
          <div className="muted">{V3.lite_from_template}</div>
          <div className="tpls">
            {TEMPLATE_KEYS.map((key) => (
              <Button key={key} onClick={() => void openNew(key)} disabled={busy || undefined}>
                {templateName(key)}
              </Button>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={renaming != null}
        title={V3.lite_rename}
        onCancel={() => setRenaming(null)}
        onOk={() => void commitRename()}
        okText={V3.lite_rename}
        cancelText={V3.lite_cancel}
        okButtonProps={{ disabled: !renameText.trim() || undefined }}
      >
        <Input
          aria-label={V3.lite_rename}
          placeholder={V3.lite_rename_ph}
          value={renameText}
          onChange={(e) => setRenameText(e.target.value)}
          onPressEnter={() => void commitRename()}
        />
      </Modal>
    </>
  );
}
