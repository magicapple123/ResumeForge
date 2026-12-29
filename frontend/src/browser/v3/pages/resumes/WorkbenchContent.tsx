// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench editor column: basic info and per-entry structured section editing. */
import {
  DownOutlined,
  PlusOutlined,
  RightOutlined,
  UpOutlined,
  UploadOutlined,
  DeleteOutlined,
} from "@ant-design/icons";
import { Button, Checkbox, Input, Select, Upload } from "antd";
import type {} from "antd/es/input/TextArea";
import { useEffect, useRef } from "react";
import { useV3 } from "../../ui/context";
import { Ico, LinkBtn } from "../../ui/primitives";
import type { WorkbenchApi } from "./workbenchApi";
import {
  addEntry,
  moveEntry,
  removeEntry,
  renameSection,
  sectionHidden,
  setSectionHidden,
  withContact,
  withHeader,
} from "./workbenchDoc";

import EntryFields, { Box } from "./EntryFields";

export default function WorkbenchContent({ api }: { api: WorkbenchApi }) {
  const { message } = useV3();
  const sc = useRef<HTMLDivElement>(null);
  const id = api.selected ?? "head";
  const { work } = api;
  const section = work.doc.sections.find((s) => s.key === id) ?? null;

  useEffect(() => {
    sc.current?.scrollTo(0, 0);
  }, [id]);

  const opts = [
    { value: "head", label: V3.s_b122f813 },
    ...work.doc.sections.map((s) => ({
      value: s.key,
      label: (s.title || V3.s_35563060) + (sectionHidden(s) ? V3.s_5fc6cf2d : ""),
    })),
  ];
  const index = opts.findIndex((o) => o.value === id);
  const prev = index > 0 ? opts[index - 1] : null;
  const next = index >= 0 && index < opts.length - 1 ? opts[index + 1] : null;

  const photo = (file: File) => {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      message.warning(V3.s_75a1e58f);
      return false;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string")
        api.setWorkFields({ photo: reader.result }, V3.s_62fd9b06);
    };
    reader.onerror = () => message.error(V3.s_1e7ee52e);
    reader.readAsDataURL(file);
    return false;
  };

  return (
    <div className="resume-wb-col resume-wb-col-editor wbedit">
      <div className="row between editorbar">
        <b>{V3.s_50548c24}</b>
        <LinkBtn onClick={() => api.openSheet(V3.s_3da664ff)}>{V3.s_3da664ff}</LinkBtn>
      </div>
      <div className="row navigator">
        <Select
          className="grow"
          aria-label={V3.s_08911016}
          options={opts}
          value={id}
          onChange={(value) => api.goEdit(String(value))}
        />
        <Ico title={V3.s_d929ad84} onClick={() => api.openSheet(V3.s_d929ad84)}>
          <PlusOutlined />
        </Ico>
      </div>
      <div ref={sc} className="editflow">
        {!section ? (
          <>
            <Box title={V3.s_870d0525}>
              <label className="stack tight">
                {V3.s_c410c1d8}
                <Input
                  aria-label={V3.s_47dcce86}
                  value={work.title}
                  placeholder={V3.s_f7b6e6c6}
                  onChange={(e) =>
                    api.setWorkFields({ title: e.target.value }, V3.s_780d5300, "meta:title")
                  }
                />
              </label>
              <div className="twocol">
                <label className="stack tight">
                  {V3.s_ab9c3c2c}
                  <Input
                    aria-label={V3.s_a0176315}
                    value={work.job}
                    placeholder={V3.s_8685478d}
                    onChange={(e) =>
                      api.setWorkFields({ job: e.target.value }, V3.s_34cd6930, "meta:job")
                    }
                  />
                </label>
                <label className="stack tight">
                  {V3.s_7e2fd3e1}
                  <Input
                    aria-label={V3.s_5ede84ab}
                    value={work.company}
                    placeholder={V3.s_08a730c8}
                    onChange={(e) =>
                      api.setWorkFields({ company: e.target.value }, V3.s_9eaf4f33, "meta:company")
                    }
                  />
                </label>
              </div>
            </Box>
            <Box title={V3.s_c241ef1b}>
              <div className="row">
                <label className="stack tight grow">
                  {V3.s_bb54420c}
                  <Input
                    aria-label={V3.s_be4c2616}
                    value={work.doc.header.items.find((i) => i.placement === "name")?.value ?? ""}
                    placeholder={V3.s_25421782}
                    onChange={(e) =>
                      api.patchDoc(V3.s_06dc8ea3, "meta:name", (doc) =>
                        withHeader(doc, "name", "name", V3.s_be4c2616, e.target.value),
                      )
                    }
                  />
                </label>
                <div className="photofield">
                  {work.photo ? (
                    <>
                      <img alt={V3.s_87f87c08} src={work.photo} />
                      <LinkBtn onClick={() => api.setWorkFields({ photo: "" }, V3.s_284a6758)}>
                        {V3.s_2f752c00}
                      </LinkBtn>
                    </>
                  ) : (
                    <Upload
                      showUploadList={false}
                      beforeUpload={(file) => photo(file as File)}
                      accept="image/png,image/jpeg,image/webp"
                    >
                      <Button icon={<UploadOutlined />}>{V3.s_48e9e532}</Button>
                    </Upload>
                  )}
                </div>
              </div>
              <label className="stack tight">
                {V3.s_8298834b}
                <Input.TextArea
                  aria-label={V3.s_60beedc8}
                  autoSize
                  value={work.doc.header.items
                    .filter((i) => i.placement === "contact" && i.value.trim())
                    .map((i) => i.value.trim())
                    .join(" · ")}
                  placeholder={V3.s_860d6871}
                  onChange={(e) =>
                    api.patchDoc(V3.s_36362187, "meta:contact", (doc) =>
                      withContact(doc, e.target.value),
                    )
                  }
                />
              </label>
              <label className="stack tight">
                {V3.s_acd9c7ed}
                <Input
                  aria-label={V3.s_e0361480}
                  value={work.note}
                  placeholder={V3.s_1f56428e}
                  onChange={(e) =>
                    api.setWorkFields({ note: e.target.value }, V3.s_1c9313ed, "meta:note")
                  }
                />
              </label>
            </Box>
          </>
        ) : (
          <Box
            title={section.title || V3.s_dcf65460}
            extra={
              <Checkbox
                checked={!sectionHidden(section)}
                onChange={(e) =>
                  api.patchDoc(e.target.checked ? V3.s_ac65e5c2 : V3.s_17b3d1f6, null, (doc) =>
                    setSectionHidden(doc, section.key, !e.target.checked),
                  )
                }
              >
                {V3.s_2188a76d}
              </Checkbox>
            }
          >
            <label className="stack tight">
              {V3.s_825ba2d1}
              <Input
                aria-label={V3.s_f13799fd}
                value={section.title}
                onChange={(e) =>
                  api.patchDoc(V3.s_4a02355f, `sec:${section.key}:title`, (doc) =>
                    renameSection(doc, section.key, e.target.value),
                  )
                }
              />
            </label>
            {section.entries.map((entry, entryIndex) => (
              <div className="wbbox entrybox" key={entry.id}>
                {section.entries.length > 1 ? (
                  <div className="row between entrybar">
                    <b>
                      {V3.s_aebd0c5b}
                      {entryIndex + 1}
                    </b>
                    <div className="row tight">
                      <Ico
                        title={V3.s_b3290084}
                        disabled={entryIndex === 0 || undefined}
                        onClick={() =>
                          api.patchDoc(V3.s_43e2468d, null, (doc) =>
                            moveEntry(doc, section.key, entry.id, -1),
                          )
                        }
                      >
                        <UpOutlined />
                      </Ico>
                      <Ico
                        title={V3.s_622552c3}
                        disabled={entryIndex === section.entries.length - 1 || undefined}
                        onClick={() =>
                          api.patchDoc(V3.s_43e2468d, null, (doc) =>
                            moveEntry(doc, section.key, entry.id, 1),
                          )
                        }
                      >
                        <DownOutlined />
                      </Ico>
                      <Ico
                        title={V3.s_97470a51}
                        onClick={() =>
                          api.patchDoc(V3.s_97470a51, null, (doc) =>
                            removeEntry(doc, section.key, entry.id),
                          )
                        }
                      >
                        <DeleteOutlined />
                      </Ico>
                    </div>
                  </div>
                ) : null}
                <EntryFields
                  api={api}
                  section={section}
                  entry={entry}
                  single={section.entries.length === 1}
                />
                {section.entries.length > 1 ? (
                  <div className="row tight">
                    <Ico
                      title={V3.s_b3290084}
                      disabled={entryIndex === 0 || undefined}
                      onClick={() =>
                        api.patchDoc(V3.s_43e2468d, null, (doc) =>
                          moveEntry(doc, section.key, entry.id, -1),
                        )
                      }
                    >
                      <UpOutlined />
                    </Ico>
                  </div>
                ) : null}
              </div>
            ))}
            {section.kind !== "text" ? (
              <div className="row">
                <Button
                  icon={<PlusOutlined />}
                  onClick={() =>
                    api.patchDoc(V3.s_05017ac7, null, (doc) => addEntry(doc, section.key).doc)
                  }
                >
                  {V3.s_046a0dd9}
                </Button>
              </div>
            ) : null}
          </Box>
        )}
        <div className="row wrap between">
          {prev ? <Button onClick={() => api.goEdit(prev.value)}>{V3.s_544e4159}</Button> : null}
          <div className="stretch" />
          {next ? (
            <Button onClick={() => api.goEdit(next.value)}>
              {V3.s_4ff7a157}
              {next.label} <RightOutlined />
            </Button>
          ) : (
            <Button onClick={() => api.openSheet(V3.s_d929ad84)}>{V3.s_d929ad84}</Button>
          )}
        </div>
      </div>
    </div>
  );
}
