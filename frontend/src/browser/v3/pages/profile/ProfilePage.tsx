// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 我的资料 /profile — S34: 13 built-in sections, multi-entry lists, photo and real persistence. */
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  EditOutlined,
  InfoCircleOutlined,
  PlusOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { Alert, Button, Popconfirm, Select } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { PROFILE_SECTIONS, PROFILE_SECTION_BY_KEY } from "../../../core/contract";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { loadHiddenProfileFieldIds } from "../../../domain/profileEntries";
import {
  deleteProfileEntry,
  listProfileEntries,
  reorderProfileEntries,
  saveProfileEntries,
  setProfileFieldHidden,
} from "../../../features/profile/repository";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, LinkBtn, Panel } from "../../ui/primitives";
import ProfileFieldControl from "./ProfileFieldControl";
import { ProfileInfoModal, ProfileLeaveModal } from "./ProfileModals";
import ProfileOverview from "./ProfileOverview";
import ProfilePhoto from "./ProfilePhoto";
import {
  draftsFor,
  emptyValues,
  hiddenSectionFields,
  isDraftDirty,
  moveDraft,
  visibleSectionFields,
  type ProfileDraft,
} from "./profileDrafts";
import "./profile.css";

const NO_HIDDEN_FIELDS: ReadonlySet<string> = new Set();

export default function ProfilePage() {
  const { small, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(() => listProfileEntries(db), [db]);
  const hiddenState = useAsyncData(() => loadHiddenProfileFieldIds(db), [db]);
  const hiddenIds = hiddenState.data ?? NO_HIDDEN_FIELDS;
  const [sectionKey, setSectionKey] = useState<string>(() => {
    const fromQuery = new URLSearchParams(window.location.search).get("section");
    return fromQuery && PROFILE_SECTION_BY_KEY.has(fromQuery) ? fromQuery : PROFILE_SECTIONS[0].key;
  });
  const section = PROFILE_SECTION_BY_KEY.get(sectionKey) ?? PROFILE_SECTIONS[0];
  const index = PROFILE_SECTIONS.findIndex((item) => item.key === section.key);
  const [drafts, setDrafts] = useState<ProfileDraft[]>([]);
  const [editing, setEditing] = useState(false);
  const [orderDirty, setOrderDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [nameError, setNameError] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const seq = useRef({ n: 0 });
  const lastSection = useRef(sectionKey);
  const dirty = orderDirty || drafts.some((draft) => isDraftDirty(draft, section.fields));
  // Synchronous guard: a reload started by an earlier save must not clobber edits that
  // happened while it was still in flight (this ref flips before the next render/effect).
  const localDirty = useRef(false);

  useEffect(() => {
    if (!data) return;
    if (lastSection.current === sectionKey && localDirty.current) return;
    lastSection.current = sectionKey;
    const current = PROFILE_SECTION_BY_KEY.get(sectionKey) ?? PROFILE_SECTIONS[0];
    setDrafts(draftsFor(current, data, seq.current));
  }, [data, sectionKey]);

  const applySection = (key: string) => {
    const next = PROFILE_SECTION_BY_KEY.get(key);
    if (!next) return;
    localDirty.current = false;
    setSectionKey(key);
    setEditing(false);
    setOrderDirty(false);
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
    localDirty.current = true;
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
    localDirty.current = true;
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
    localDirty.current = true;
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
    localDirty.current = false;
    setEditing(false);
    setOrderDirty(false);
    setErrorMsg("");
    setNameError(false);
  };

  const moveEntry = (index: number, delta: number) => {
    const moved = moveDraft(drafts, index, delta);
    if (moved === drafts) return;
    localDirty.current = true;
    setDrafts(moved);
    setOrderDirty(true);
    setErrorMsg("");
  };

  const toggleFieldHidden = async (fieldId: string, hidden: boolean) => {
    try {
      await setProfileFieldHidden(db, section.key, fieldId, hidden);
      refresh();
    } catch (err) {
      setErrorMsg(errorText(t, err));
    }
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
    if (!changed.length && !orderDirty) {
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
      const saved = changed.length ? await saveProfileEntries(db, section.key, payload) : [];
      const nextDrafts = drafts.map((draft) => {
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
      });
      setDrafts(nextDrafts);
      if (orderDirty && section.form === "multi") {
        const ids = nextDrafts.map((draft) => draft.entryId);
        if (ids.length && ids.every((id): id is string => id !== null)) {
          await reorderProfileEntries(db, section.key, ids);
        }
      }
      localDirty.current = false;
      setOrderDirty(false);
      setEditing(false);
      message.success(V3.s_ee25f6df);
      refresh();
    } catch (err) {
      setErrorMsg(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  const visibleFields = visibleSectionFields(section, hiddenIds);
  const hiddenFields = hiddenSectionFields(section, hiddenIds).filter(
    (field) => field.fieldType !== "photo",
  );
  const inputFields = visibleFields.filter((field) => field.fieldType !== "photo");
  const filled = drafts.reduce(
    (sum, draft) =>
      sum + visibleFields.filter((field) => (draft.values[field.fieldId] ?? "").trim()).length,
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
          <ProfileOverview section={section} drafts={drafts} hiddenFieldIds={hiddenIds} />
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
              const position = `${section.name} ${draftIndex + 1}`;
              return (
                <div className="pfEntry" key={draft.key}>
                  {section.form === "multi" ? (
                    <div className="pfEntryHead">
                      <b>{position}</b>
                      {editing ? (
                        <div className="row">
                          <Button
                            size="small"
                            type="text"
                            icon={<ArrowUpOutlined />}
                            aria-label={`${V3.lite_move_up} ${position}`}
                            disabled={draftIndex === 0}
                            onClick={() => moveEntry(draftIndex, -1)}
                          />
                          <Button
                            size="small"
                            type="text"
                            icon={<ArrowDownOutlined />}
                            aria-label={`${V3.lite_move_down} ${position}`}
                            disabled={draftIndex === drafts.length - 1}
                            onClick={() => moveEntry(draftIndex, 1)}
                          />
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
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className={isBasic ? "person" : undefined}>
                    <div className="fields">
                      {inputFields.map((field) => (
                        <ProfileFieldControl
                          key={field.fieldId}
                          field={field}
                          value={draft.values[field.fieldId] ?? ""}
                          editing={editing}
                          nameError={nameError}
                          onChange={(value) => updateField(draft.key, field.fieldId, value)}
                          onHide={() => void toggleFieldHidden(field.fieldId, true)}
                        />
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
          {editing && hiddenFields.length > 0 ? (
            <div className="row wrap">
              {hiddenFields.map((field) => (
                <span key={field.fieldId} className="muted">
                  {field.label}
                  <LinkBtn
                    className="self"
                    aria-label={`${V3.lite_show} ${field.label}`}
                    onClick={() => void toggleFieldHidden(field.fieldId, false)}
                  >
                    {V3.lite_show}
                  </LinkBtn>
                </span>
              ))}
            </div>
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

      <ProfileInfoModal open={infoOpen} onClose={() => setInfoOpen(false)} />
      <ProfileLeaveModal
        pending={pendingSection !== null}
        onCancel={() => setPendingSection(null)}
        onConfirm={() => {
          if (pendingSection) applySection(pendingSection);
        }}
      />
    </>
  );
}
