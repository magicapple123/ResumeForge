// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 我的资料 /profile — S34: 13 built-in sections, multi-entry lists, photo and real persistence. */
import { EditOutlined, InfoCircleOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal, Popconfirm, Select, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { PROFILE_SECTIONS, PROFILE_SECTION_BY_KEY } from "../../../core/contract";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  deleteProfileEntry,
  listProfileEntries,
  saveProfileEntries,
} from "../../../features/profile/repository";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, LinkBtn, Panel } from "../../ui/primitives";
import ProfileOverview from "./ProfileOverview";
import ProfilePhoto from "./ProfilePhoto";
import {
  draftsFor,
  emptyValues,
  isDraftDirty,
  isWideField,
  type ProfileDraft,
} from "./profileDrafts";
import "./profile.css";

export default function ProfilePage() {
  const { small, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(() => listProfileEntries(db), [db]);
  const [sectionKey, setSectionKey] = useState<string>(() => {
    const fromQuery = new URLSearchParams(window.location.search).get("section");
    return fromQuery && PROFILE_SECTION_BY_KEY.has(fromQuery) ? fromQuery : PROFILE_SECTIONS[0].key;
  });
  const section = PROFILE_SECTION_BY_KEY.get(sectionKey) ?? PROFILE_SECTIONS[0];
  const index = PROFILE_SECTIONS.findIndex((item) => item.key === section.key);
  const [drafts, setDrafts] = useState<ProfileDraft[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [nameError, setNameError] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const seq = useRef({ n: 0 });
  const lastSection = useRef(sectionKey);
  const dirty = drafts.some((draft) => isDraftDirty(draft, section.fields));
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!data) return;
    if (lastSection.current === sectionKey && dirtyRef.current) return;
    lastSection.current = sectionKey;
    const current = PROFILE_SECTION_BY_KEY.get(sectionKey) ?? PROFILE_SECTIONS[0];
    setDrafts(draftsFor(current, data, seq.current));
  }, [data, sectionKey]);

  const applySection = (key: string) => {
    const next = PROFILE_SECTION_BY_KEY.get(key);
    if (!next) return;
    setSectionKey(key);
    setEditing(false);
    setErrorMsg("");
    setNameError(false);
    setPendingSection(null);
    lastSection.current = key;
    setDrafts(data ? draftsFor(next, data, seq.current) : []);
  };

  const changeSection = (key: string) => {
    if (key === sectionKey) return;
    if (dirty) {
      setPendingSection(key);
      return;
    }
    applySection(key);
  };

  const updateField = (draftKey: string, fieldId: string, value: string) => {
    if (fieldId === "basic_info.name") setNameError(false);
    setErrorMsg("");
    setDrafts((prev) =>
      prev.map((draft) =>
        draft.key === draftKey
          ? { ...draft, values: { ...draft.values, [fieldId]: value } }
          : draft,
      ),
    );
  };

  const addDraft = () => {
    seq.current.n += 1;
    setDrafts((prev) => [
      ...prev,
      {
        key: `new-${seq.current.n}`,
        entryId: null,
        sortOrder: prev.length,
        values: emptyValues(section),
        baseline: null,
        updatedAt: null,
      },
    ]);
  };

  const removeDraft = async (draft: ProfileDraft) => {
    if (draft.entryId === null) {
      setDrafts((prev) => prev.filter((item) => item.key !== draft.key));
      return;
    }
    try {
      await deleteProfileEntry(db, section.key, draft.entryId);
      setDrafts((prev) => prev.filter((item) => item.entryId !== draft.entryId));
      message.success(V3.s_26a9224f);
      refresh();
    } catch (err) {
      setErrorMsg(errorText(t, err));
    }
  };

  const cancelEdit = () => {
    if (data) setDrafts(draftsFor(section, data, seq.current));
    setEditing(false);
    setErrorMsg("");
    setNameError(false);
  };

  const save = async () => {
    if (saving) return;
    setErrorMsg("");
    if (section.key === "basic_info") {
      const first = drafts[0];
      if (!first || !(first.values["basic_info.name"] ?? "").trim()) {
        setNameError(true);
        setErrorMsg(V3.s_8766e279);
        document.getElementById("profile-name-input")?.focus();
        return;
      }
    }
    const changed = drafts.filter((draft) => isDraftDirty(draft, section.fields));
    if (!changed.length) {
      setEditing(false);
      message.info(V3.s_945d4823);
      return;
    }
    const payload = changed.map((draft) => ({
      entryId: draft.entryId,
      values: Object.fromEntries(
        section.fields.map((field) => [field.fieldId, draft.values[field.fieldId] ?? ""]),
      ),
    }));
    setSaving(true);
    try {
      const saved = await saveProfileEntries(db, section.key, payload);
      setDrafts((prev) =>
        prev.map((draft) => {
          const position = changed.indexOf(draft);
          const record = position >= 0 ? saved[position] : undefined;
          if (!record) return draft;
          const values = { ...emptyValues(section), ...record.values };
          return {
            ...draft,
            entryId: record.entryId,
            sortOrder: record.sortOrder,
            values,
            baseline: { ...values },
            updatedAt: record.updatedAt,
          };
        }),
      );
      setEditing(false);
      message.success(V3.s_ee25f6df);
      refresh();
    } catch (err) {
      setErrorMsg(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  const filled = drafts.reduce(
    (sum, draft) =>
      sum + section.fields.filter((field) => (draft.values[field.fieldId] ?? "").trim()).length,
    0,
  );
  const sectionOptions = PROFILE_SECTIONS.map((item) => ({ value: item.key, label: item.name }));
  const showOverview = small && !editing;

  const body = (
    <Panel
      title={small ? (editing ? V3.s_7719bdd1 : V3.s_0fa6345d) : section.name}
      extra={
        <div className="row">
          <span className="muted">
            {index + 1} / {PROFILE_SECTIONS.length}
          </span>
          {small && !editing ? (
            <LinkBtn icon={<EditOutlined />} onClick={() => setEditing(true)}>
              {V3.s_b9f3eb29}
            </LinkBtn>
          ) : null}
        </div>
      }
    >
      {errorMsg ? (
        <div className="padded">
          <Alert type="warning" showIcon title={errorMsg} />
        </div>
      ) : null}
      {showOverview ? (
        <>
          <ProfileOverview section={section} drafts={drafts} />
          {section.key === "basic_info" && drafts[0] ? (
            <div className="padded">
              <ProfilePhoto
                value={drafts[0].values["basic_info.photo"] ?? ""}
                onChange={(value) => {
                  setEditing(true);
                  updateField(drafts[0].key, "basic_info.photo", value);
                }}
              />
            </div>
          ) : null}
        </>
      ) : (
        <div className="padded stack profileForm">
          {drafts.length === 0 ? (
            <Blank inline title={V3.s_960c2721}>
              {editing ? (
                <LinkBtn icon={<PlusOutlined />} onClick={addDraft}>
                  {V3.s_1808fbb0}
                </LinkBtn>
              ) : null}
            </Blank>
          ) : (
            drafts.map((draft, draftIndex) => {
              const isBasic = section.key === "basic_info" && draftIndex === 0;
              const fields = section.fields.filter((field) => field.fieldType !== "photo");
              return (
                <div className="pfEntry" key={draft.key}>
                  {section.form === "multi" ? (
                    <div className="pfEntryHead">
                      <b>
                        {section.name} {draftIndex + 1}
                      </b>
                      {editing ? (
                        <Popconfirm
                          title={V3.s_fdbc113d}
                          description={V3.s_45151fd7}
                          okText={V3.s_3755f56f}
                          cancelText={V3.s_4d0b4688}
                          okButtonProps={{ danger: true }}
                          onConfirm={() => removeDraft(draft)}
                        >
                          <Button danger type="text">
                            {V3.s_b0228f55}
                          </Button>
                        </Popconfirm>
                      ) : null}
                    </div>
                  ) : null}
                  <div className={isBasic ? "person" : undefined}>
                    <div className="fields">
                      {fields.map((field) => (
                        <label
                          className={`v3-field${isWideField(field) ? " whole" : ""}`}
                          key={field.fieldId}
                        >
                          <span>
                            {field.label}
                            {field.fieldId === "basic_info.name" ? " *" : ""}
                          </span>
                          {field.fieldType === "multi_line" ? (
                            <Input.TextArea
                              autoSize={{ minRows: 3, maxRows: 10 }}
                              readOnly={!editing}
                              aria-label={field.label}
                              placeholder={V3.s_9c007b3a}
                              value={draft.values[field.fieldId] ?? ""}
                              onChange={(event) =>
                                updateField(draft.key, field.fieldId, event.target.value)
                              }
                            />
                          ) : (
                            <Input
                              id={
                                field.fieldId === "basic_info.name"
                                  ? "profile-name-input"
                                  : undefined
                              }
                              readOnly={!editing}
                              aria-label={field.label}
                              placeholder={V3.s_9c007b3a}
                              status={
                                field.fieldId === "basic_info.name" && nameError
                                  ? "error"
                                  : undefined
                              }
                              value={draft.values[field.fieldId] ?? ""}
                              onChange={(event) =>
                                updateField(draft.key, field.fieldId, event.target.value)
                              }
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    {isBasic ? (
                      <ProfilePhoto
                        value={draft.values["basic_info.photo"] ?? ""}
                        disabled={saving}
                        onChange={(value) => {
                          if (!editing) setEditing(true);
                          updateField(draft.key, "basic_info.photo", value);
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
          {editing && section.form === "multi" && drafts.length > 0 ? (
            <LinkBtn className="self" icon={<PlusOutlined />} onClick={addDraft}>
              {V3.s_1808fbb0}
            </LinkBtn>
          ) : null}
          <div className="row between wrap rule">
            <span className="muted">
              {V3.s_ce30769d}
              {filled} {V3.s_64728a77}
            </span>
            {editing ? (
              <div className="row">
                <Button onClick={cancelEdit} disabled={saving}>
                  {V3.s_37be2581}
                </Button>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={() => void save()}
                >
                  {V3.s_43821acd}
                </Button>
              </div>
            ) : (
              <Button type="primary" icon={<EditOutlined />} onClick={() => setEditing(true)}>
                {V3.s_b9f3eb29}
              </Button>
            )}
          </div>
        </div>
      )}
    </Panel>
  );

  return (
    <>
      <Heading
        title={V3.s_9b1387ac}
        extra={
          <LinkBtn icon={<InfoCircleOutlined />} onClick={() => setInfoOpen(true)}>
            {V3.s_622d04cb}
          </LinkBtn>
        }
      />
      {error ? (
        <Panel>
          <div className="padded">
            <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
          </div>
        </Panel>
      ) : !data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : (
        <div className="two profileTwo">
          {small ? (
            <Select
              className="wide"
              aria-label={V3.s_6e89d3a3}
              value={sectionKey}
              options={sectionOptions}
              onChange={(value: string) => changeSection(value)}
            />
          ) : (
            <nav className="subnav" aria-label={V3.s_e9bab7ce}>
              {PROFILE_SECTIONS.map((item) => (
                <Button
                  key={item.key}
                  type="text"
                  className={item.key === sectionKey ? "chosen" : undefined}
                  onClick={() => changeSection(item.key)}
                >
                  {item.name}
                </Button>
              ))}
            </nav>
          )}
          {body}
        </div>
      )}

      <Modal
        open={infoOpen}
        title={V3.s_0791e483}
        width={520}
        destroyOnHidden
        mask={{ closable: false }}
        onCancel={() => setInfoOpen(false)}
        footer={
          <Button type="primary" onClick={() => setInfoOpen(false)}>
            {V3.s_b9d45d52}
          </Button>
        }
      >
        <div className="stack">
          <p>
            {V3.s_14a18bc5}
            {PROFILE_SECTIONS.length} {V3.s_624b4081}
            {PROFILE_SECTIONS.map((item) => item.name).join(V3.s_611e057f)}
            {V3.s_7d326f5b}
          </p>
          <p>{V3.s_ea1b7698}</p>
          <p>{V3.s_126fd030}</p>
          <div className="row wrap">
            <Tag>{V3.s_875cda85}</Tag>
            <span className="muted">{V3.s_b3da95c4}</span>
          </div>
        </div>
      </Modal>

      <Modal
        open={pendingSection !== null}
        title={V3.s_3bd09bb8}
        width={420}
        destroyOnHidden
        mask={{ closable: false }}
        onCancel={() => setPendingSection(null)}
        footer={
          <div className="row end">
            <Button onClick={() => setPendingSection(null)}>{V3.s_3a481bc7}</Button>
            <Button
              danger
              type="primary"
              onClick={() => {
                if (pendingSection) applySection(pendingSection);
              }}
            >
              {V3.s_4b5e1ecd}
            </Button>
          </div>
        }
      >
        <p>{V3.s_4a5ae7c0}</p>
      </Modal>
    </>
  );
}
