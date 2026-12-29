// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 事实台账 /claims — S56: manual fact ledger with verification status and sources. */
import { EditOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, Modal, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, LinkBtn, Panel, Query } from "../../ui/primitives";
import { navIcon, setClaimVerified, todayDate, utcNow } from "./localShared";
import "./local.css";

interface ClaimRow {
  id: number;
  title: string;
  source_fact: string;
  candidate_wording: string;
  verification_status: string;
  last_verified: string;
  updated_at: string;
}

interface Draft {
  id: number | null;
  title: string;
  wording: string;
  source: string;
  originalSource: string;
  wasVerified: boolean;
}

export default function ClaimsPage() {
  const { go, open, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(
    () =>
      db.all<ClaimRow>(
        "SELECT id, title, source_fact, candidate_wording, verification_status, last_verified, updated_at FROM claim_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      ),
    [db],
  );
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const rows = data ?? [];
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((row) =>
        `${row.title} ${row.candidate_wording} ${row.source_fact}`.toLowerCase().includes(needle),
      )
    : rows;

  const newDraft = () => {
    setFormError("");
    setDraft({
      id: null,
      title: "",
      wording: "",
      source: "",
      originalSource: "",
      wasVerified: false,
    });
  };

  const openEdit = (row: ClaimRow) => {
    setFormError("");
    setDraft({
      id: row.id,
      title: row.title,
      wording: row.candidate_wording,
      source: row.source_fact,
      originalSource: row.source_fact,
      wasVerified: row.verification_status === "verified",
    });
  };

  const save = async () => {
    if (!draft || saving) return;
    const title = draft.title.trim();
    const wording = draft.wording.trim();
    if (!title) {
      setFormError(V3.s_0eeb5d89);
      return;
    }
    if (!wording) {
      setFormError(V3.s_3a8e6285);
      return;
    }
    const source = draft.source.trim();
    const now = utcNow();
    setSaving(true);
    setFormError("");
    try {
      if (draft.id === null) {
        await db.mutate(async (tx) => {
          await tx.run(
            "INSERT INTO claim_record (title, category, subject, source_fact, candidate_wording, sources, responsibility_level, verification_status, allowed_uses, interview_details, boundary, risk_notes, last_verified, created_at, updated_at, deleted_at) VALUES (?, 'manual', ?, ?, ?, '[]', '', 'unverified', '[]', '{}', '', '[]', ?, ?, ?, NULL)",
            [title, title, source, wording, todayDate(), now, now],
          );
        });
        message.success(V3.s_71d51a51);
      } else {
        const sourceChanged = source !== draft.originalSource;
        await db.mutate(async (tx) => {
          if (sourceChanged) {
            await tx.run(
              "UPDATE claim_record SET title = ?, subject = ?, source_fact = ?, candidate_wording = ?, verification_status = 'unverified', last_verified = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
              [title, title, source, wording, todayDate(), now, draft.id],
            );
          } else {
            await tx.run(
              "UPDATE claim_record SET title = ?, subject = ?, source_fact = ?, candidate_wording = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
              [title, title, source, wording, now, draft.id],
            );
          }
        });
        if (sourceChanged) {
          message.info(draft.wasVerified ? V3.s_39ed0c8b : V3.s_53f7ada7);
        } else {
          message.success(V3.s_64d2fcc1);
        }
      }
      setDraft(null);
      refresh();
    } catch (err) {
      setFormError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (row: ClaimRow, verified: boolean) => {
    if (busyId !== null) return;
    setBusyId(row.id);
    try {
      await setClaimVerified(db, row.id, verified);
      message.success(verified ? V3.s_ed36c0f5 : V3.s_53a0e4b4);
      refresh();
    } catch (err) {
      message.error(errorText(t, err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Heading
        title={V3.s_df82db48}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={newDraft}>
            {V3.s_5c7c463c}
          </Button>
        }
      />
      <div className="stack">
        <div className="row wrap between">
          <Query hint={V3.s_ce50614f} v={query} set={setQuery} />
        </div>
        <div className="local-desc">{V3.s_49219a6f}</div>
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
              <Blank title={V3.s_627c8811}>
                <LinkBtn icon={<PlusOutlined />} onClick={newDraft}>
                  {V3.s_5c7c463c}
                </LinkBtn>
              </Blank>
            ) : (
              <Blank title={V3.s_92c25832} />
            )}
          </Panel>
        ) : (
          <div className="twins">
            {filtered.map((row) => {
              const verified = row.verification_status === "verified";
              return (
                <Panel
                  key={row.id}
                  title={row.title}
                  icon={navIcon("/claims")}
                  extra={
                    <LinkBtn icon={<EditOutlined />} onClick={() => openEdit(row)}>
                      {V3.s_fda22a30}
                    </LinkBtn>
                  }
                >
                  <div className="padded stack">
                    <p className="local-note">{row.candidate_wording}</p>
                    <small>
                      {V3.s_7bcf14cf}
                      {row.source_fact || V3.s_380a4876}
                    </small>
                    <div className="local-card-actions">
                      <Checkbox
                        checked={verified}
                        disabled={busyId !== null}
                        onChange={(event) => void toggle(row, event.target.checked)}
                      >
                        {V3.s_7c79188c}
                      </Checkbox>
                      <LinkBtn onClick={() => go("/profile")}>
                        {V3.s_443721b5}
                        <RightOutlined />
                      </LinkBtn>
                    </div>
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
        <div className="row wrap">
          <Tag>{V3.s_875cda85}</Tag>
          <LinkBtn onClick={() => open("desktop")}>{V3.s_a4140fe4}</LinkBtn>
        </div>
      </div>

      <Modal
        open={draft !== null}
        title={draft?.id != null ? V3.s_1d3a4486 : V3.s_6884f078}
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
              disabled={!draft?.title.trim() || !draft?.wording.trim()}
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
                placeholder={V3.s_d13e6043}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_10eb9111}</span>
              <Input.TextArea
                rows={5}
                aria-label={V3.s_0522c3b7}
                placeholder={V3.s_eae61012}
                value={draft.wording}
                onChange={(event) => setDraft({ ...draft, wording: event.target.value })}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_c02f6605}</span>
              <Input
                value={draft.source}
                aria-label={V3.s_c63f79e6}
                placeholder={V3.s_233e08cf}
                onChange={(event) => setDraft({ ...draft, source: event.target.value })}
              />
            </label>
            {draft.id !== null && draft.source !== draft.originalSource ? (
              <Alert type="warning" showIcon title={V3.s_f6f32fdd} description={V3.s_48b58c3f} />
            ) : null}
            <p className="local-desc">{V3.s_311b5cfe}</p>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
