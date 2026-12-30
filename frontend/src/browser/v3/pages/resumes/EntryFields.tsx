// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench editor column: basic info and per-entry structured section editing. */
import {
  BoldOutlined,
  ItalicOutlined,
  UnderlineOutlined,
  UnorderedListOutlined,
  DeleteOutlined,
} from "@ant-design/icons";
import { Checkbox, Input } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { useRef } from "react";
import type {
  BrowserResumeEntry,
  BrowserResumeSection,
  ResumeFieldItem,
} from "../../../domain/resumeDocument";
import { useV3 } from "../../ui/context";
import { Ico, LinkBtn } from "../../ui/primitives";
import type { WorkbenchApi } from "./workbenchApi";
import {
  bodyText,
  ensureEntryField,
  removeEntryItem,
  sectionBreak,
  setEntryBody,
  setSectionBreak,
  toggleMarkOnEntry,
  updateEntryItem,
} from "./workbenchDoc";

export function Box({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="wbbox">
      <div className="row between">
        <b>{title}</b>
        {extra}
      </div>
      {children}
    </div>
  );
}

export default function EntryFields({
  api,
  section,
  entry,
  single,
}: {
  api: WorkbenchApi;
  section: BrowserResumeSection;
  entry: BrowserResumeEntry;
  single: boolean;
}) {
  const { message } = useV3();
  const taRef = useRef<TextAreaRef | null>(null);
  const fields = entry.items.filter((i): i is ResumeFieldItem => i.kind === "field");
  const titleFields = fields.filter((f) => ["title", "lead", "body"].includes(f.placement));
  const metaFields = fields.filter((f) => ["meta", "trail"].includes(f.placement));

  const field = (
    label: string,
    name: string,
    value: string,
    commit: (value: string, mergeKey: string) => void,
    mergeId: string,
  ) => (
    <label className="stack tight" key={mergeId}>
      {void name}
      {label}
      <Input
        aria-label={label}
        value={value}
        placeholder={V3.s_a2272f4d + label}
        onChange={(e) => commit(e.target.value, mergeId)}
      />
    </label>
  );

  const synthetic = (placement: string, label: string, commitLabel: string) =>
    field(
      label,
      placement,
      "",
      (value, mergeId) => {
        api.patchDoc(commitLabel, mergeId, (doc) => {
          const ensured = ensureEntryField(
            doc,
            section.key,
            entry.id,
            placement as "title" | "meta",
          );
          return updateEntryItem(ensured.doc, section.key, entry.id, ensured.itemId, { value });
        });
      },
      V3.t_syn(entry.id, placement),
    );

  const format = (mark: "b" | "i" | "u") => {
    const el = taRef.current?.resizableTextArea?.textArea;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === end) {
      message.info(V3.s_0a891179);
      return;
    }
    api.patchDoc(V3.s_59e78138, null, (doc) =>
      toggleMarkOnEntry(doc, section.key, entry.id, start, end, mark),
    );
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, end);
    });
  };

  const toggleBullet = () => {
    const el = taRef.current?.resizableTextArea?.textArea;
    if (!el) return;
    const value = bodyText(entry);
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const from = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    let to = value.indexOf("\n", end);
    if (to < 0) to = value.length;
    const block = value.slice(from, to);
    const lines = block.split("\n");
    const allBullets = lines.every((l) => /^\s*•\s/.test(l) || !l.trim());
    const nextLines = lines.map((l) => {
      if (!l.trim()) return l;
      return allBullets ? l.replace(/^\s*•\s/, "") : /^\s*•\s/.test(l) ? l : `• ${l}`;
    });
    const nextValue = value.slice(0, from) + nextLines.join("\n") + value.slice(to);
    api.patchDoc(V3.s_2491f957, `body:${entry.id}`, (doc) =>
      setEntryBody(doc, section.key, entry.id, nextValue),
    );
    requestAnimationFrame(() => el.focus());
  };

  const addField = () => {
    // Add an extra trailing detail field (e.g. location, note) when the user asks for one.
    api.patchDoc(V3.s_3a95f902, null, (doc) => {
      const ensured = ensureEntryField(doc, section.key, entry.id, "title");
      return ensured.doc;
    });
  };

  return (
    <>
      {titleFields.length > 0
        ? titleFields.map((f) =>
            field(
              f.label || V3.s_791ae01c,
              f.key,
              f.value,
              (value, mergeId) =>
                api.patchDoc(V3.t_2b171e85(f.label || V3.s_791ae01c), mergeId, (doc) =>
                  updateEntryItem(doc, section.key, entry.id, f.id, { value }),
                ),
              V3.t_item(f.id),
            ),
          )
        : synthetic(V3.k_title, V3.s_791ae01c, V3.s_4bbe1da8)}
      {metaFields.length > 0
        ? metaFields.map((f) =>
            field(
              f.label || V3.s_da692c18,
              f.key,
              f.value,
              (value, mergeId) =>
                api.patchDoc(V3.t_2b171e85(f.label || V3.s_89b4aa63), mergeId, (doc) =>
                  updateEntryItem(doc, section.key, entry.id, f.id, { value }),
                ),
              V3.t_item(f.id),
            ),
          )
        : synthetic(V3.k_meta, V3.s_da692c18, V3.s_0f92576a)}
      <div className="stack tight">
        <div className="row tight wrap">
          {V3.s_a8f9dbb5}
          <Ico
            title={V3.s_f670b2ad}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => format("b")}
          >
            <BoldOutlined />
          </Ico>
          <Ico
            title={V3.s_af5a2c8b}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => format("i")}
          >
            <ItalicOutlined />
          </Ico>
          <Ico
            title={V3.s_9bc18ae5}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => format("u")}
          >
            <UnderlineOutlined />
          </Ico>
          <Ico title={V3.s_91aedd21} onMouseDown={(e) => e.preventDefault()} onClick={toggleBullet}>
            <UnorderedListOutlined />
          </Ico>
        </div>
        <Input.TextArea
          aria-label={V3.s_1f5a92c0}
          ref={taRef}
          autoSize={{ minRows: 5, maxRows: 14 }}
          placeholder={V3.s_8df16103}
          value={bodyText(entry)}
          onChange={(e) =>
            api.patchDoc(V3.t_2b171e85(section.title || V3.s_a1e7989c), `body:${entry.id}`, (doc) =>
              setEntryBody(doc, section.key, entry.id, e.target.value),
            )
          }
        />
      </div>
      <Checkbox
        checked={
          single ? sectionBreak(api.work.doc, section.key) : Boolean(entry.layout.start_on_new_page)
        }
        onChange={(e) =>
          api.patchDoc(V3.s_27d20a28, null, (doc) => {
            if (single) return setSectionBreak(doc, section.key, e.target.checked);
            return {
              ...doc,
              sections: doc.sections.map((s) =>
                s.key === section.key
                  ? {
                      ...s,
                      entries: s.entries.map((x) =>
                        x.id === entry.id
                          ? { ...x, layout: { ...x.layout, start_on_new_page: e.target.checked } }
                          : x,
                      ),
                    }
                  : s,
              ),
            };
          })
        }
      >
        {V3.s_b46b225c}
      </Checkbox>
      {titleFields.length > 0 ? (
        <div className="row wrap">
          {titleFields.slice(2).map((f) => (
            <Ico
              key={f.id}
              title={V3.t_9fd27150(f.label)}
              onClick={() =>
                api.patchDoc(V3.s_6b327546, null, (doc) =>
                  removeEntryItem(doc, section.key, entry.id, f.id),
                )
              }
            >
              <DeleteOutlined />
            </Ico>
          ))}
          <LinkBtn onClick={addField}>{V3.s_841e0012}</LinkBtn>
        </div>
      ) : null}
    </>
  );
}
