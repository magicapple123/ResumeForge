// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Resume paper: model-driven blocks, rich text rendering and shared print style. */
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type {
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeListItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import { contactText, headerText, runsOf, sliceRuns, type RichRun } from "./workbenchDoc";
import { TEMPLATE_COLOR, TEMPLATE_ORDER, type Work } from "./workbenchTypes";
import { templateKeyFrom } from "../../ui/resumeLabels";

export interface PaperBlock {
  id: string;
  key: string;
  kind: "header" | "sectionHead" | "entryHead" | "line";
  breakBefore?: boolean;
  keepWithNext?: boolean;
  node: ReactNode;
  inner: ReactNode;
}

export const PX_PER_MM = 3.78;

export function paperStyleOf(work: Work): CSSProperties {
  const style = work.style;
  const index = Math.max(0, TEMPLATE_ORDER.indexOf(templateKeyFrom(work.template)));
  const fontMap: Record<string, string> = {
    [V3.s_927122dc]: "SimSun,serif",
    [V3.s_348fef8d]: "KaiTi,serif",
    [V3.s_83feb082]: "Georgia,SimSun,serif",
  };
  const family =
    fontMap[style.font] ||
    (["elegant", "scholar"].includes(work.template)
      ? "SimSun,serif"
      : '"Microsoft YaHei",sans-serif');
  const centered =
    style.align === V3.s_50093247 ||
    (style.align === V3.s_8d62c013 && (work.template === "elegant" || work.template === "minimal"));
  const vars: Record<string, string | number> = {
    fontSize: style.size,
    lineHeight: style.line,
    color: style.body || "#27364a",
    fontFamily: family,
    padding: [style.top, style.right, style.bottom, style.left]
      .map((x) => `${x * PX_PER_MM}px`)
      .join(" "),
    "--accent": style.accent || TEMPLATE_COLOR[index],
    "--gapY": `${style.gap}px`,
    "--entryY": `${style.entry}px`,
    "--nm": `${style.nameSize}px`,
    "--hh": `${style.heading}px`,
    "--align": centered ? "center" : "left",
  };
  return vars as CSSProperties;
}

export function templateClass(work: Work): string {
  return `tpl${Math.max(0, TEMPLATE_ORDER.indexOf(templateKeyFrom(work.template)))}`;
}

export function RichText({ runs }: { runs: RichRun[] }) {
  return (
    <>
      {runs.map((run, index) => {
        let node: ReactNode = run.t;
        if (run.u) node = <u>{node}</u>;
        if (run.i) node = <i>{node}</i>;
        if (run.b) node = <b>{node}</b>;
        return <span key={index}>{node}</span>;
      })}
    </>
  );
}

function chunkRuns(runs: RichRun[], limit: number, prefix = ""): RichRun[][] {
  const text = prefix + runs.map((r) => r.t).join("");
  const all = prefix ? [{ t: prefix }, ...runs] : runs;
  if (text.length <= limit) return [all];
  const chunks: RichRun[][] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + limit);
    if (end < text.length) {
      let cut = -1;
      for (let i = end; i > start + limit / 2; i -= 1) {
        if (/[\uff0c\u3002\uff1b\u3001,.;!?\uff01\uff1f\s\uff09)]/.test(text[i - 1])) {
          cut = i;
          break;
        }
      }
      if (cut > start) end = cut;
    }
    const slice = sliceRuns(all, start, end);
    if (slice.length) chunks.push(slice);
    start = end;
  }
  return chunks.length ? chunks : [[{ t: prefix }]];
}

function clickable(key: string, choose: ((key: string) => void) | null) {
  if (!choose) return {};
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: () => choose(key),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose(key);
      }
    },
  };
}

function wrapBlock(
  block: PaperBlock,
  selected: string | null,
  choose: ((key: string) => void) | null,
  extraClass = "",
) {
  const cls = `${extraClass}${selected === block.key ? "focusblock" : ""}`.trim();
  return (
    <section
      key={block.id}
      data-unit={block.key}
      className={cls || undefined}
      {...clickable(block.key, choose)}
    >
      {block.inner}
    </section>
  );
}

function entryParts(entry: BrowserResumeEntry) {
  const fields = entry.items.filter((i): i is ResumeFieldItem => i.kind === "field");
  const titles = fields.filter((f) => ["title", "lead", "body"].includes(f.placement));
  const metas = fields.filter((f) => ["meta", "trail"].includes(f.placement));
  const shortMeta = metas.filter(
    (f) => f.value.trim() && (f.placement === "meta" || f.value.trim().length <= 14),
  );
  const longMeta = metas.filter(
    (f) => f.value.trim() && f.placement !== "meta" && f.value.trim().length > 14,
  );
  return { fields, titles, metas, shortMeta, longMeta };
}

function entryHeadNode(entry: BrowserResumeEntry): ReactNode {
  const { titles, shortMeta } = entryParts(entry);
  const left = titles
    .map((t) => t.value.trim())
    .filter(Boolean)
    .join(V3.s_a8f48fbd);
  const right = shortMeta
    .map((t) => t.value.trim())
    .filter(Boolean)
    .join(" · ");
  if (!left && !right) return null;
  return (
    <div className="entry">
      <b>{left}</b>
      {right ? <span>{right}</span> : null}
    </div>
  );
}

function textItemLines(item: ResumeTextItem, key: string, kind: "line"): PaperBlock[] {
  const runs = runsOf(item);
  const prefix = item.style === "bullet" ? "• " : "";
  const parts = item.text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const out: PaperBlock[] = [];
  let cursor = 0;
  parts.forEach((part) => {
    const offset = item.text.indexOf(part, cursor);
    cursor = offset >= 0 ? offset + part.length : cursor;
    const lineRuns = offset >= 0 ? sliceRuns(runs, offset, offset + part.length) : [{ t: part }];
    const chunks = chunkRuns(lineRuns, 175, prefix);
    chunks.forEach((chunk, chunkIndex) => {
      const inner = (
        <div className="pline">
          <RichText runs={chunk} />
        </div>
      );
      out.push({
        id: `${key}:line:${out.length}:${chunkIndex}`,
        key,
        kind,
        inner,
        node: null as unknown as ReactNode,
      });
    });
  });
  return out;
}

/** Build the ordered paper blocks: header, then section heads + entry heads + text lines. */
export function buildBlocks(
  work: Work,
  selected: string | null,
  choose: ((key: string) => void) | null,
): PaperBlock[] {
  const { doc } = work;
  const blocks: PaperBlock[] = [];
  const name = headerText(doc, V3.s_name_place);
  const job = headerText(doc, V3.s_subtitle_place);
  const contact = contactText(doc);
  const headerInner = (
    <header>
      {work.photo ? <img src={work.photo} alt={V3.s_87f87c08} /> : null}
      <h1>{name || V3.s_be4c2616}</h1>
      <strong>{job || V3.s_4e97f195}</strong>
      <div>{contact}</div>
    </header>
  );
  blocks.push({
    id: "head",
    key: "head",
    kind: "header",
    inner: headerInner,
    node: null as unknown as ReactNode,
  });

  for (const section of doc.sections) {
    const entries = section.entries.filter((e) => !e.hidden);
    // Every entry hidden (sectionHidden) or an entry without any visible item
    // must never leak into preview / print / PDF (RF-02).
    if (section.entries.length > 0 && entries.length === 0) continue;
    const sectionKey = section.key;
    const title = section.title || section.key;
    const sectionBreakBefore = Boolean(section.layout.start_on_new_page);
    if (entries.length === 0) {
      blocks.push({
        id: `${sectionKey}:empty`,
        key: sectionKey,
        kind: "sectionHead",
        breakBefore: sectionBreakBefore,
        inner: <h3>{title}</h3>,
        node: null as unknown as ReactNode,
      });
      continue;
    }
    const usable = entries
      .map((entry) => {
        const { longMeta } = entryParts(entry);
        const headNode = entryHeadNode(entry);
        const texts = entry.items.filter(
          (i): i is ResumeTextItem => i.kind === "text" && !i.hidden && i.text.trim().length > 0,
        );
        const lineBlocks: PaperBlock[] = [];
        texts.forEach((item) => {
          lineBlocks.push(...textItemLines(item, sectionKey, "line"));
        });
        // long trail fields (e.g. skill description) flow as ordinary lines
        longMeta.forEach((f, li) => {
          if (!f.value.trim()) return;
          lineBlocks.push({
            id: `${sectionKey}:long:${entry.id}:${li}`,
            key: sectionKey,
            kind: "line",
            inner: <div className="pline">{f.value.trim()}</div>,
            node: null as unknown as ReactNode,
          });
        });
        // List items (tags/values) print in the PDF; the paper preview must show them too.
        entry.items
          .filter((i): i is ResumeListItem => i.kind === "list" && i.placement !== "hidden")
          .forEach((list, li) => {
            const joined = list.values
              .map((v) => v.trim())
              .filter(Boolean)
              .join(" / ");
            if (!joined) return;
            lineBlocks.push({
              id: `${sectionKey}:list:${entry.id}:${li}`,
              key: sectionKey,
              kind: "line",
              inner: (
                <div className="pline">{(list.body_style === "bullet" ? "• " : "") + joined}</div>
              ),
              node: null as unknown as ReactNode,
            });
          });
        return { entry, headNode, lineBlocks };
      })
      .filter((item) => item.headNode !== null || item.lineBlocks.length > 0);
    if (usable.length === 0) continue;
    usable.forEach(({ entry, headNode, lineBlocks }, entryIndex) => {
      const heading = entryIndex === 0 ? <h3>{title}</h3> : null;
      if (entryIndex === 0) {
        const inner = (
          <>
            {heading}
            {headNode}
          </>
        );
        blocks.push({
          id: `${sectionKey}:head`,
          key: sectionKey,
          kind: "sectionHead",
          breakBefore: sectionBreakBefore,
          keepWithNext: lineBlocks.length > 0,
          inner,
          node: null as unknown as ReactNode,
        });
      } else if (headNode) {
        blocks.push({
          id: `${sectionKey}:eh:${entry.id}`,
          key: sectionKey,
          kind: "entryHead",
          breakBefore: Boolean(entry.layout.start_on_new_page),
          keepWithNext: lineBlocks.length > 0,
          inner: headNode,
          node: null as unknown as ReactNode,
        });
      } else if (Boolean(entry.layout.start_on_new_page) && lineBlocks.length > 0) {
        // A head-less entry still honours its forced page break on its first line.
        lineBlocks[0] = { ...lineBlocks[0], breakBefore: true };
      }
      blocks.push(...lineBlocks);
    });
  }

  for (const block of blocks) {
    block.node = wrapBlock(block, selected, choose);
  }
  return blocks;
}

/** Build a detached node list for paginated pages from a block subset. */
export function renderPageBlocks(
  blocks: PaperBlock[],
  indices: number[],
  selected: string | null,
  choose: ((key: string) => void) | null,
): ReactNode[] {
  return indices.map((idx) => {
    const block = blocks[idx];
    const wrapped = wrapBlock(block, selected, choose);
    return (
      <span key={block.id} style={{ display: "contents" }}>
        {wrapped}
      </span>
    );
  });
}

/** Standalone stylesheet used by exported HTML documents (mirrors desk.css paper rules). */
export const EXPORT_PAPER_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#eef1f5;color:#27364a;font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif}
.rfpaper{width:794px;min-height:1123px;box-sizing:border-box;background:#fff;color-scheme:light;overflow-wrap:anywhere;white-space:pre-wrap;position:relative;overflow:hidden;margin:0 auto 20px;box-shadow:0 1px 9px #16355417}
.rfpaper header{line-height:1.85;text-align:var(--align);display:flow-root;border-bottom:2px solid var(--accent);padding-bottom:12px}
.rfpaper header img{width:82px;height:110px;object-fit:cover;float:right}
.rfpaper h1,.rfpaper h3{margin:0;color:var(--accent);font-weight:700;display:block;line-height:1.5}
.rfpaper h1{font-size:var(--nm);letter-spacing:2px}
.rfpaper h3{font-size:var(--hh);border-bottom:1px solid var(--accent);padding:0 0 4px;margin:var(--gapY) 0 var(--entryY)}
.rfpaper section{display:flow-root}
.rfpaper .entry{display:flex;justify-content:space-between;gap:16px;margin-bottom:4px}
.rfpaper .entry span{color:#526275}
.rfpaper .pline{margin:0}
.tpl1 h3{padding:4px 12px;background:#edf5fa;border-left:4px solid var(--accent);border-bottom:0}
.tpl2 h3{margin-top:calc(var(--gapY)*.55);margin-bottom:3px;border:0}
.tpl3 h3{text-align:center;border-bottom:1px dotted}
.tpl4 h3,.tpl4 header{border:0}
.tpl5 h3{border-bottom:3px double}
@media print{
  @page{size:A4;margin:0}
  body{background:#fff}
  .rfpaper{box-shadow:none;margin:0;width:210mm;min-height:297mm;break-after:page}
  .rfpaper:last-child{break-after:auto}
}
`;
