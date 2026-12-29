// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Interactive A4 canvas for the browser resume workbench: measuring pagination, zoom, reading mode. */
import { ExpandOutlined, MinusOutlined, PlusOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "../../ui/data";
import { Ico } from "../../ui/primitives";
import { buildBlocks, paperStyleOf, templateClass } from "./paperBlocks";
import { PX_PER_MM } from "./paperBlocks";
import type { Work } from "./workbenchTypes";

const PAGE_W = 794;
const PAGE_H = 1123;
const PAGE_GAP = 20;

interface Props {
  work: Work;
  selected: string | null;
  choose: ((key: string) => void) | null;
  initiallyReading: boolean;
  onCount?: (pages: number) => void;
  /** Increment to ask the canvas to leave reading mode and open the print dialog. */
  printSignal?: number;
}

function samePages(a: number[][], b: number[][]): boolean {
  if (a.length !== b.length) return false;
  return a.every((p, i) => p.length === b[i].length && p.every((v, j) => v === b[i][j]));
}

export default function ResumeCanvas({
  work,
  selected,
  choose,
  initiallyReading,
  onCount,
  printSignal = 0,
}: Props) {
  const phone = useMediaQuery("(max-width: 839px)");
  const scrollRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLElement>(null);
  const [fit, setFit] = useState(0.6);
  const [zoom, setZoom] = useState(0);
  const [pages, setPages] = useState<number[][]>([[0]]);
  const [read, setRead] = useState(initiallyReading);
  const [fontTick, setFontTick] = useState(0);
  const [imgTick, setImgTick] = useState(0);
  const lastSignal = useRef(printSignal);
  const scale = zoom || fit;

  const blocks = useMemo(() => buildBlocks(work, selected, choose), [work, selected, choose]);
  const styleProps = useMemo(() => paperStyleOf(work), [work]);
  const tpl = templateClass(work);

  const bump = (delta: number) =>
    setZoom(Math.min(2, Math.max(0.25, Math.round((scale + delta) * 100) / 100)));

  useEffect(() => {
    if (initiallyReading) setRead(true);
  }, [initiallyReading]);

  // Fit width (scale never exceeds 100% in fit mode)
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const update = () => setFit(Math.max(0.25, Math.min(1, (node.clientWidth - 24) / PAGE_W)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) setFontTick((t) => t + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setImgTick((t) => t + 1), 260);
    return () => clearTimeout(timer);
  }, [work.photo]);

  // Paginate in the hidden measure article
  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;
    const kids = Array.from(root.children) as HTMLElement[];
    const heights = kids.map((el) => el.getBoundingClientRect().height);
    const limit = PAGE_H - (work.style.top + work.style.bottom) * PX_PER_MM - 2;
    const next: number[][] = [];
    let current: number[] = [];
    let used = 0;
    let forcedBreak = false;
    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i];
      const h = heights[i] ?? 0;
      if (i === 0) {
        current = [0];
        used = h;
        continue;
      }
      const needBreak = block.breakBefore && current.length > 0 && used > 0;
      const nextIndex = i + 1 < blocks.length ? i + 1 : -1;
      const nextH = nextIndex >= 0 ? (heights[nextIndex] ?? 0) : 0;
      const keepTogether =
        Boolean(block.keepWithNext) &&
        nextIndex >= 0 &&
        !blocks[nextIndex].breakBefore &&
        current.length > 0 &&
        used > 0 &&
        used + h + nextH > limit;
      if (needBreak || keepTogether || (current.length > 0 && used + h > limit)) {
        if (current.length > 0) next.push(current);
        current = [];
        used = 0;
        forcedBreak = true;
      }
      current.push(i);
      used += h;
    }
    void forcedBreak;
    if (current.length > 0) next.push(current);
    if (next.length === 0) next.push([0]);
    setPages((prev) => (samePages(prev, next) ? prev : next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, work.style.top, work.style.bottom, fontTick, imgTick]);

  const safePages = useMemo(() => {
    const valid =
      pages.length > 0 &&
      pages.every((page) => page.length > 0 && page.every((i) => i >= 0 && i < blocks.length));
    if (valid) return pages;
    // Never dereference stale indices after the document shrinks (RF-03).
    // useLayoutEffect re-measures before paint and replaces this fallback.
    return [blocks.map((_, i) => i)];
  }, [pages, blocks]);
  const pageCount = safePages.length;
  useEffect(() => {
    onCount?.(pageCount);
  }, [pageCount, onCount]);

  // Ctrl/Cmd + wheel zoom on canvas
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const handler = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        setZoom((z) => {
          const base = z || fit;
          return Math.min(
            2,
            Math.max(0.25, Math.round((base + (event.deltaY < 0 ? 0.1 : -0.1)) * 100) / 100),
          );
        });
      }
    };
    node.addEventListener("wheel", handler, { passive: false });
    return () => node.removeEventListener("wheel", handler);
  }, [fit]);

  // Keep the selected block visible
  useEffect(() => {
    if (selected == null) return;
    scrollRef.current
      ?.querySelector(".rfpaper:not(.measure) .focusblock")
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, pages]);

  // Print request: always leave reading mode so the A4 pages are printable.
  // The paper tree stays mounted; hiding editing chrome is handled by print CSS.
  useEffect(() => {
    if (printSignal === lastSignal.current) return;
    lastSignal.current = printSignal;
    setRead(false);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => window.print());
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [printSignal]);

  return (
    <div className="resume-wb-col resume-wb-col-canvas">
      <div className="zoomline">
        {phone ? (
          <Button onClick={() => setRead(!read)}>{read ? V3.s_c60ccd7b : V3.s_3eac2277}</Button>
        ) : (
          <b>{V3.s_f95aacf3}</b>
        )}
        <span className="muted">{read && phone ? V3.s_8395087e : V3.t_5889057e(pageCount)}</span>
        <div className="stretch" />
        {(!read || !phone) && (
          <>
            <Ico title={V3.s_11f8516f} onClick={() => bump(-0.1)}>
              <MinusOutlined />
            </Ico>
            <Button type="text" onClick={() => setZoom(1)}>
              {Math.round(scale * 100)}%
            </Button>
            <Ico title={V3.s_d7f48a05} onClick={() => bump(0.1)}>
              <PlusOutlined />
            </Ico>
            <Ico title={V3.s_329a5937} onClick={() => setZoom(0)}>
              <ExpandOutlined />
            </Ico>
          </>
        )}
      </div>
      <div className={"wbscroll" + (phone && read ? " reading" : "")} ref={scrollRef}>
        {phone && read ? (
          <div className="readpaper">
            {blocks.map((block) => (
              <div key={block.id} onClick={() => choose?.(block.key)}>
                {block.inner}
              </div>
            ))}
          </div>
        ) : null}
        <div
          className="papers"
          style={{
            width: PAGE_W * scale,
            height: (PAGE_H * pageCount + PAGE_GAP * Math.max(0, pageCount - 1)) * scale,
          }}
        >
          <article
            className={`rfpaper measure ${tpl}`}
            style={{ ...styleProps, position: "absolute", left: -99999, top: 0, width: PAGE_W }}
            ref={measureRef}
            aria-hidden
          >
            {blocks.map((block) => block.node)}
          </article>
          <div style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
            {safePages.map((page, pageIndex) => (
              <article key={pageIndex} className={`rfpaper ${tpl}`} style={styleProps}>
                {page.map((blockIndex) => (
                  <Fragment key={blocks[blockIndex].id}>{blocks[blockIndex].node}</Fragment>
                ))}
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
