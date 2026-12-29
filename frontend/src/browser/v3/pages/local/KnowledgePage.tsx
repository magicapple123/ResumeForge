// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 知识库 /knowledge — S53: local notes with source, search, edit and copy. */
import { CopyOutlined, EditOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, LinkBtn, Panel, Query } from "../../ui/primitives";
import { navIcon, utcNow } from "./localShared";
import "./local.css";

interface NoteRow {
  id: number;
  title: string;
  content: string;
  source: string;
  updated_at: string;
}

interface NoteDraft {
  id: number | null;
  title: string;
  content: string;
  source: string;
}

export default function KnowledgePage() {
  const { go, open, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(
    () =>
      db.all<NoteRow>(
        "SELECT id, title, content, source, updated_at FROM knowledge_entry WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      ),
    [db],
  );
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const rows = data ?? [];
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((row) =>
        `${row.title} ${row.content} ${row.source}`.toLowerCase().includes(needle),
      )
    : rows;

  const openEdit = (row: NoteRow) => {
    setFormError("");
    setDraft({ id: row.id, title: row.title, content: row.content, source: row.source });
  };

  const save = async () => {
    if (!draft || saving) return;
    const title = draft.title.trim();
    const content = draft.content.trim();
    if (!title) {
      setFormError(V3.s_0eeb5d89);
      return;
    }
    if (!content) {
      setFormError(V3.s_94d50f4a);
      return;
    }
    const source = draft.source.trim() || V3.s_380a4876;
    setSaving(true);
    setFormError("");
    try {
      const now = utcNow();
      if (draft.id === null) {
        await db.mutate(async (tx) => {
          await tx.run(
            "INSERT INTO knowledge_entry (title, category, tags, content, source, created_at, updated_at, deleted_at) VALUES (?, 'note', '[]', ?, ?, ?, ?, NULL)",
            [title, content, source, now, now],
          );
        });
      } else {
        await db.mutate(async (tx) => {
          await tx.run(
            "UPDATE knowledge_entry SET title = ?, content = ?, source = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
            [title, content, source, now, draft.id],
          );
        });
      }
      setDraft(null);
      message.success(V3.s_5acc1edb);
      refresh();
    } catch (err) {
      setFormError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  const copy = async (row: NoteRow) => {
    try {
      await navigator.clipboard.writeText(row.content);
      message.success(V3.s_d55f8bf3);
    } catch {
      openEdit(row);
      message.info(V3.s_01fe035f);
    }
  };

  return (
    <>
      <Heading
        title={V3.s_1dda51f9}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setFormError("");
              setDraft({ id: null, title: "", content: "", source: "" });
            }}
          >
            {V3.s_720d25c3}
          </Button>
        }
      />
      <div className="stack">
        <div className="row wrap between">
          <Query hint={V3.s_93ec18f9} v={query} set={setQuery} />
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
              <Blank title={V3.s_6682d753}>
                <LinkBtn
                  icon={<PlusOutlined />}
                  onClick={() => {
                    setFormError("");
                    setDraft({ id: null, title: "", content: "", source: "" });
                  }}
                >
                  {V3.s_720d25c3}
                </LinkBtn>
              </Blank>
            ) : (
              <Blank title={V3.s_15295dfd} />
            )}
          </Panel>
        ) : (
          <div className="twins">
            {filtered.map((row) => (
              <Panel
                key={row.id}
                title={row.title}
                icon={navIcon("/knowledge")}
                extra={
                  <LinkBtn icon={<EditOutlined />} onClick={() => openEdit(row)}>
                    {V3.s_fda22a30}
                  </LinkBtn>
                }
              >
                <div className="padded stack">
                  <p className="local-note">{row.content}</p>
                  <small>
                    {V3.s_7bcf14cf}
                    {row.source || V3.s_380a4876}
                  </small>
                  <div className="local-card-actions">
                    <LinkBtn icon={<CopyOutlined />} onClick={() => void copy(row)}>
                      {V3.s_3885acea}
                    </LinkBtn>
                    <LinkBtn onClick={() => go("/materials")}>
                      {V3.s_8cf63d28}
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
          <LinkBtn onClick={() => open("desktop")}>{V3.s_b07f2d83}</LinkBtn>
        </div>
      </div>

      <Modal
        open={draft !== null}
        title={draft?.id != null ? V3.s_ba7c819d : V3.s_549d84a9}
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
              disabled={!draft?.title.trim() || !draft?.content.trim()}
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
              <span>{V3.s_aff85917}</span>
              <Input
                value={draft.title}
                aria-label={V3.s_748d7dc7}
                placeholder={V3.s_9cf7f59b}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_a3a51f66}</span>
              <Input.TextArea
                rows={8}
                aria-label={V3.s_a0d95bc3}
                placeholder={V3.s_b471b9b3}
                value={draft.content}
                onChange={(event) => setDraft({ ...draft, content: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_c02f6605}</span>
              <Input
                value={draft.source}
                aria-label={V3.s_c63f79e6}
                placeholder={V3.s_ffa0117e}
                onChange={(event) => setDraft({ ...draft, source: event.target.value })}
              />
            </label>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
