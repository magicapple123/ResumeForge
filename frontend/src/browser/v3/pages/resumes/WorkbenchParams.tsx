// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench left column: layout parameters and the five document tools. */
import {
  CheckOutlined,
  DeleteOutlined,
  DownOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  PlusOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { Button, Input, Select, Tooltip } from "antd";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { BrowserResumeSection } from "../../../domain/resumeDocument";
import LeftTabs from "../../../../features/resume/editor/WorkbenchLeftTabs";
import { Ico, LinkBtn, Pick } from "../../ui/primitives";
import Track from "./WorkbenchTrack";
import { TEMPLATE_NAMES, TEMPLATE_KEYS } from "../../ui/resumeLabels";
import type { WorkbenchApi } from "./workbenchApi";
import { TOOLS } from "./workbenchApi";
import {
  DEFAULT_STYLE,
  FONT_OPTIONS,
  ALIGN_OPTIONS,
  MARGIN_FIELDS,
  STYLE_RANGES,
  SWATCHES,
  TEMPLATE_COLOR,
} from "./workbenchTypes";
import { addSection, moveSection, sectionHidden, setSectionHidden } from "./workbenchDoc";

function Box({
  title,
  extra,
  children,
}: {
  title?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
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

function Layout({ api }: { api: WorkbenchApi }) {
  const { work } = api;
  const style = work.style;
  const range = ({ key, label, min, max, step }: (typeof STYLE_RANGES)[number]) => (
    <div className="srow" key={key}>
      <span>{label}</span>
      <Track
        name={label}
        value={Number(style[key])}
        min={min}
        max={max}
        step={step}
        onChange={(n) => api.setStyle({ [key]: n }, V3.s_ed7e497a, `style:${key}`)}
      />
      <Tooltip title={V3.s_0b2e8750}>
        <Button
          type="text"
          onClick={() => api.setStyle({ [key]: DEFAULT_STYLE[key] }, V3.s_759e4657)}
        >
          {Number(style[key])}
        </Button>
      </Tooltip>
    </div>
  );

  return (
    <>
      <Box
        title={V3.s_82cb9372}
        extra={<LinkBtn onClick={api.resetStyle}>{V3.s_a191935b}</LinkBtn>}
      >
        <div className="tplgrid">
          {TEMPLATE_KEYS.map((key, index) => (
            <Button
              type="text"
              key={key}
              className={work.template === key ? "chosen" : ""}
              onClick={() => api.setTemplate(key)}
            >
              <span className={"mini mini" + index} style={{ color: TEMPLATE_COLOR[index] }}>
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
              {TEMPLATE_NAMES[key]}
            </Button>
          ))}
        </div>
        <div className="row">
          <Pick
            className="grow"
            list={FONT_OPTIONS}
            value={style.font}
            onChange={(font) => api.setStyle({ font }, V3.s_60078890)}
            label={V3.s_b50d4d83}
            aria-label={V3.s_b50d4d83}
          />
          <Pick
            list={ALIGN_OPTIONS}
            value={style.align}
            onChange={(align) => api.setStyle({ align }, V3.s_2da51492)}
            label={V3.s_dffdf955}
            aria-label={V3.s_dffdf955}
          />
        </div>
      </Box>
      <Box
        title={V3.s_7623c20c}
        extra={<LinkBtn onClick={api.compactStyle}>{V3.s_e4cac865}</LinkBtn>}
      >
        {STYLE_RANGES.map(range)}
      </Box>
      <Box
        title={V3.s_cbafa147}
        extra={
          <span className="muted">
            {V3.s_a4lead}
            {api.pages} {V3.s_73422182}
          </span>
        }
      >
        {MARGIN_FIELDS.map(({ key, label }) => (
          <div className="srow" key={key}>
            <span>{label}</span>
            <Track
              name={label}
              value={Number(style[key])}
              min={8}
              max={32}
              step={1}
              onChange={(n) => api.setStyle({ [key]: n }, V3.s_0ba4a911, `style:${key}`)}
            />
            <Tooltip title={V3.s_0b2e8750}>
              <Button
                type="text"
                onClick={() => api.setStyle({ [key]: DEFAULT_STYLE[key] }, V3.s_9563dc53)}
              >
                {Number(style[key])}
              </Button>
            </Tooltip>
          </div>
        ))}
      </Box>
      <Box title={V3.s_09b58aa3}>
        {(["accent", "body"] as const).map((key, i) => (
          <div className="row wrap" key={key}>
            {i ? V3.s_a0d95bc3 : V3.s_748d7dc7}
            {SWATCHES.map((color) => (
              <Button
                aria-label={key + color}
                className="swatch"
                style={{ background: color, color: "white" }}
                key={color}
                onClick={() => api.setStyle({ [key]: color }, V3.s_a0784bf9)}
              >
                {(style[key] || TEMPLATE_COLOR[TEMPLATE_KEYS.indexOf(work.template)]) === color && (
                  <CheckOutlined />
                )}
              </Button>
            ))}
            <LinkBtn onClick={() => api.setStyle({ [key]: DEFAULT_STYLE[key] }, V3.s_04718f91)}>
              {V3.s_3d813453}
            </LinkBtn>
          </div>
        ))}
      </Box>
    </>
  );
}

function sectionText(section: BrowserResumeSection | undefined): string {
  if (!section) return "";
  return section.entries
    .filter((e) => !e.hidden)
    .map((e) =>
      e.items
        .map((item) =>
          item.kind === "text"
            ? item.text
            : item.kind === "field"
              ? item.value
              : item.values.join(" "),
        )
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean)
    .join(" ");
}

function SectionOrder({ api }: { api: WorkbenchApi }) {
  const { work } = api;
  const [newTitle, setNewTitle] = useState("");
  const sections = work.doc.sections;
  return (
    <>
      <Box
        title={V3.s_1b7ec5cb}
        extra={<LinkBtn onClick={() => api.openSheet(V3.s_d929ad84)}>{V3.s_d929ad84}</LinkBtn>}
      >
        {sections.length === 0 ? <span className="muted">{V3.s_af55a8ec}</span> : null}
        {sections.map((section, index) => (
          <div className="row tight unit" key={section.key}>
            <LinkBtn className="grow" onClick={() => api.goEdit(section.key)}>
              {section.title || V3.s_5ad97023}
            </LinkBtn>
            <Ico
              title={V3.s_8a0c8397}
              disabled={index === 0 || undefined}
              onClick={() =>
                api.patchDoc(V3.s_22dd228a, null, (doc) => moveSection(doc, section.key, -1))
              }
            >
              <UpOutlined />
            </Ico>
            <Ico
              title={V3.s_05c46fa3}
              disabled={index === sections.length - 1 || undefined}
              onClick={() =>
                api.patchDoc(V3.s_22dd228a, null, (doc) => moveSection(doc, section.key, 1))
              }
            >
              <DownOutlined />
            </Ico>
            <Ico
              title={sectionHidden(section) ? V3.s_71b6771b : V3.s_bb0e7e01}
              onClick={() =>
                api.patchDoc(sectionHidden(section) ? V3.s_ac65e5c2 : V3.s_17b3d1f6, null, (doc) =>
                  setSectionHidden(doc, section.key, !sectionHidden(section)),
                )
              }
            >
              {sectionHidden(section) ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            </Ico>
          </div>
        ))}
      </Box>
      <div className="muted">{V3.s_97ec44e7}</div>
      <Box title={V3.s_207d1aa5}>
        <div className="row tight">
          <Input
            aria-label={V3.s_4893b8f0}
            placeholder={V3.s_3a2049b2}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onPressEnter={() => {
              if (!newTitle.trim()) return;
              const { doc, key } = addSection(work.doc, newTitle.trim());
              api.patchDoc(V3.s_a6c0aaa3, null, () => doc);
              setNewTitle("");
              api.selectSection(key);
            }}
          />
          <Button
            icon={<PlusOutlined />}
            disabled={!newTitle.trim() || undefined}
            onClick={() => {
              if (!newTitle.trim()) return;
              const { doc, key } = addSection(work.doc, newTitle.trim());
              api.patchDoc(V3.s_a6c0aaa3, null, () => doc);
              setNewTitle("");
              api.selectSection(key);
            }}
          >
            {V3.s_b661a46f}
          </Button>
        </div>
      </Box>
    </>
  );
}

function Phrases({ api }: { api: WorkbenchApi }) {
  const [text, setText] = useState("");
  const sections = api.work.doc.sections;
  const current = sections.find((s) => s.key === api.selected) ?? null;
  return (
    <>
      <Box title={V3.s_e69fe650}>
        <Select
          value={current?.key}
          placeholder={V3.s_bdc4a1d8}
          aria-label={V3.s_bdc4a1d8}
          onChange={(value) => api.selectSection(String(value))}
          options={sections.map((s) => ({ label: s.title || V3.s_35563060, value: s.key }))}
        />
      </Box>
      {api.phrases.length === 0 ? (
        <Box title={V3.s_3872cafc}>
          <span className="muted">{V3.s_7316c192}</span>
        </Box>
      ) : (
        api.phrases.map((phrase) => (
          <Box
            key={phrase.id}
            title={V3.s_51994df7}
            extra={
              <div className="row tight">
                <LinkBtn
                  disabled={!current || undefined}
                  onClick={() => {
                    api.selectSection(current ? current.key : "");
                    api.insertPhrase(phrase.text);
                  }}
                >
                  {V3.s_1f21e94a}
                </LinkBtn>
                <Ico title={V3.s_529a787c} onClick={() => void api.removePhrase(phrase.id)}>
                  <DeleteOutlined />
                </Ico>
              </div>
            }
          >
            {phrase.text}
          </Box>
        ))
      )}
      <Box title={V3.s_d34dcacc}>
        <Input.TextArea
          aria-label={V3.s_9f1e1e86}
          rows={2}
          value={text}
          placeholder={V3.s_8ab37ccf}
          onChange={(e) => setText(e.target.value)}
        />
        <Button
          className="self"
          disabled={!text.trim() || undefined}
          onClick={() => {
            void api.savePhrase(text.trim()).then(() => setText(""));
          }}
        >
          {V3.s_01f3524e}
        </Button>
      </Box>
    </>
  );
}

function SourceCheck({ api }: { api: WorkbenchApi }) {
  const { work, profileSource } = api;
  return (
    <>
      <Box
        title={V3.s_50169b4c}
        extra={<LinkBtn onClick={() => api.openSheet(V3.s_3da664ff)}>{V3.s_bc4a8f45}</LinkBtn>}
      >
        {work.doc.sections.map((section) => {
          const source = profileSource?.doc.sections.find((s) => s.key === section.key);
          const sourceText = sectionText(source);
          const current = sectionText(section).replace(/\s+/g, " ").trim();
          const same = Boolean(source) && sourceText.replace(/\s+/g, " ").trim() === current;
          return (
            <div className="stack tight rule" key={section.key}>
              <div className="row between">
                <b>{section.title || V3.s_dcf65460}</b>
                <LinkBtn onClick={() => api.goEdit(section.key)}>{V3.s_a30942a7}</LinkBtn>
              </div>
              <span className="muted">{source ? sourceText || V3.s_f02a3f4b : V3.s_1419b0ee}</span>
              {source ? (
                <span>{same ? V3.s_fe4bd450 : V3.s_351324de}</span>
              ) : (
                <span>{V3.s_64355229}</span>
              )}
            </div>
          );
        })}
        {!api.profileChecked ? <span className="muted">{V3.s_fac4ace3}</span> : null}
      </Box>
    </>
  );
}

function History({ api }: { api: WorkbenchApi }) {
  const rows = api.undoRows.slice().reverse();
  return (
    <Box
      title={V3.s_1f3a19b4}
      extra={<LinkBtn onClick={() => api.openSheet(V3.s_989d1aff)}>{V3.s_7ca11ae8}</LinkBtn>}
    >
      {rows.length === 0 ? (
        <span className="muted">{V3.s_0a75bd92}</span>
      ) : (
        rows.map((row) => (
          <div key={row.index} className="row between">
            <span>
              {row.index + 1}
              {V3.s_ideospace}
              {row.note}
              <small>{row.time}</small>
            </span>
            <LinkBtn onClick={() => api.restoreUndo(row.index)}>{V3.s_cce782bc}</LinkBtn>
          </div>
        ))
      )}
    </Box>
  );
}

export default function WorkbenchParams({ api }: { api: WorkbenchApi }) {
  const col = useRef<HTMLDivElement>(null);
  useEffect(() => {
    col.current?.scrollTo(0, 0);
  }, [api.tool]);
  const sections = api.work.doc.sections;
  const selected = sections.find((s) => s.key === api.selected);
  return (
    <div ref={col} className="resume-wb-col resume-wb-col-params wbparams">
      <LeftTabs
        items={TOOLS.map((value) => ({ label: value, value }))}
        value={api.tool}
        onChange={(value) => api.setTool(value as (typeof TOOLS)[number])}
        ariaLabel={V3.s_243bf507}
      />
      {api.tool === V3.s_6553febe ? <Layout api={api} /> : null}
      {api.tool === V3.s_be89b3ce ? <SectionOrder api={api} /> : null}
      {api.tool === V3.s_3872cafc ? <Phrases api={api} /> : null}
      {api.tool === V3.s_ba62a495 ? <SourceCheck api={api} /> : null}
      {api.tool === V3.s_be78b205 ? <History api={api} /> : null}
      {api.tool === V3.s_be89b3ce && selected ? (
        <div className="muted">
          {V3.s_a4564687}
          {selected.title || V3.s_35563060}
          {V3.s_69ca1d4c}
        </div>
      ) : null}
    </div>
  );
}
