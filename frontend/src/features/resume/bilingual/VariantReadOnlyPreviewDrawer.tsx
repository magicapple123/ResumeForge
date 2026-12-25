// SPDX-License-Identifier: Apache-2.0
/** 只读、隔离的语言变体预览：antd Modal 内按生效导出排版渲染整页成稿。 */
import { Alert, Button, Flex, Modal } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { renderResume } from "../../../api/resumeLayout";
import { fetchVariantExportInput } from "./api";
import { bt } from "./i18n";
import type { ResumeLanguage, ResumeLayout } from "../../../types";
import { useLocale } from "../../../i18n/i18nContext";
import LoadingBlock from "../../../components/common/LoadingBlock";

/** #18：Ctrl+滚轮缩放边界（0.5–2.0，步进 10%）。 */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.1;
/** A4 基准纸宽（px）：容器更窄时先按比例缩到不裁。 */
const PAPER_WIDTH = 794;

interface Props {
  open: boolean;
  resumeId: number;
  variantId: number | null;
  fallbackLayout: ResumeLayout;
  onClose: () => void;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function renderLayout(raw: Record<string, unknown>, fallback: ResumeLayout) {
  const pageLimit = Number(raw["page_limit"] ?? fallback.page_limit) || 1;
  const language = raw["language"];
  return {
    template: typeof raw["template"] === "string" ? raw["template"] : fallback.template,
    format_name: typeof raw["format_name"] === "string" ? raw["format_name"] : fallback.format_name,
    page_limit: pageLimit,
    font_scale:
      raw["font_scale"] === "small" ||
      raw["font_scale"] === "standard" ||
      raw["font_scale"] === "large"
        ? raw["font_scale"]
        : fallback.font_scale,
    language:
      language === "zh-CN" || language === "en-US"
        ? (language as ResumeLanguage)
        : fallback.language,
    format_config: record(raw["format_config"]) as ResumeLayout["format_config"],
    document_mode: raw["document_mode"] === "long_cv" || pageLimit > 3 ? "long_cv" : "resume",
  } satisfies Partial<ResumeLayout> & { document_mode: "resume" | "long_cv" };
}

/**
 * 只读预览不需要分页测量脚本：剥掉 `<script>` 再进 iframe，不放宽 sandbox。
 * 保留 `<!DOCTYPE html>` 前缀（丢 DOCTYPE 会让 iframe 进 quirks mode、盒模型与正式预览不一致）。
 */
function stripScripts(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script").forEach((node) => node.remove());
  // 内联事件属性（onerror / onload / …）与 javascript: 链接一并剥掉：只读预览不留可执行入口。
  doc.querySelectorAll("*").forEach((node) => {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith("on") || value.startsWith("javascript:")) node.removeAttribute(attr.name);
    }
  });
  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}

export default function VariantReadOnlyPreviewDrawer({
  open,
  resumeId,
  variantId,
  fallbackLayout,
  onClose,
}: Props) {
  useLocale();
  const [html, setHtml] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [zoom, setZoom] = useState(1);
  /** 按容器宽度算的基准缩放（≤1）：窄窗口下纸张整页可见，不被右侧裁切。 */
  const [baseScale, setBaseScale] = useState(1);
  /** iframe 内容实际高度（px，未缩放）；量到后外层高度随缩放同步，避免裁切/白底。 */
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const measureBaseScale = useCallback(() => {
    const width = scrollRef.current?.clientWidth ?? 0;
    if (width <= 0) return;
    // scale = min(1, (容器宽 - 24) / 纸张宽)；极小容器保底 0.2 防算出负值。
    setBaseScale(Math.min(1, Math.max(0.2, (width - 24) / PAPER_WIDTH)));
  }, []);

  useEffect(() => {
    if (!open || !html) return undefined;
    measureBaseScale();
    const node = scrollRef.current;
    // jsdom 没有 ResizeObserver：真实浏览器用它在窗口/Drawer 尺寸变化时重算基准缩放。
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measureBaseScale());
    observer.observe(node);
    return () => observer.disconnect();
  }, [html, measureBaseScale, open]);

  const handleZoomWheel = useCallback((event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setZoom((prev) =>
      Math.min(
        MAX_ZOOM,
        Math.max(
          MIN_ZOOM,
          Math.round((prev + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)) * 10) / 10,
        ),
      ),
    );
  }, []);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !open || !html) return;
    node.addEventListener("wheel", handleZoomWheel, { passive: false });
    return () => node.removeEventListener("wheel", handleZoomWheel);
  }, [handleZoomWheel, html, open]);

  useEffect(() => {
    if (!open || variantId === null) return;
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setError("");
      setHtml("");
      setZoom(1);
      setBaseScale(1);
      setContentHeight(null);
    });
    void (async () => {
      try {
        const input = await fetchVariantExportInput(resumeId, variantId, controller.signal);
        const rendered = await renderResume(
          input.content,
          renderLayout(record(input.layout), {
            ...fallbackLayout,
            language: input.language as ResumeLanguage,
          }),
          controller.signal,
        );
        if (active) setHtml(stripScripts(rendered));
      } catch (caught) {
        if (active && !controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : bt("bilingual.preview.failed"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [fallbackLayout, open, resumeId, retry, variantId]);

  const handleFrameLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    const frame = event.currentTarget;
    const doc = frame.contentDocument;
    doc?.addEventListener("wheel", handleZoomWheel, { passive: false });
    const height = Math.max(doc?.documentElement?.scrollHeight ?? 0, doc?.body?.scrollHeight ?? 0);
    if (height > 0) setContentHeight(height);
  };

  const scale = baseScale * zoom;
  const scaledHeight = contentHeight ? Math.ceil(contentHeight * scale) : undefined;

  return (
    <Modal
      open={open}
      title={bt("bilingual.preview.title")}
      footer={null}
      width={960}
      onCancel={onClose}
    >
      <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
        <span className="bilingual-variant-preview-zoom" title={bt("bilingual.preview.zoom")}>
          {Math.round(scale * 100)}%
        </span>
        <Button
          size="small"
          onClick={() => setZoom((prev) => Math.max(MIN_ZOOM, prev - ZOOM_STEP))}
        >
          −
        </Button>
        <Button
          size="small"
          onClick={() => setZoom((prev) => Math.min(MAX_ZOOM, prev + ZOOM_STEP))}
        >
          +
        </Button>
      </Flex>
      {loading ? (
        <LoadingBlock tip={bt("bilingual.preview.loading")} />
      ) : error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button onClick={() => setRetry((value) => value + 1)}>
              {bt("bilingual.preview.retry")}
            </Button>
          }
        />
      ) : html ? (
        <div ref={scrollRef} className="bilingual-variant-preview-scroll">
          {/* transform 不改布局盒：外层显式撑到缩放后的高度，滚动范围与可见内容一致。 */}
          <div style={scaledHeight ? { height: scaledHeight, overflow: "hidden" } : undefined}>
            <iframe
              title={bt("bilingual.preview.title")}
              srcDoc={html}
              sandbox="allow-same-origin"
              onLoad={handleFrameLoad}
              style={{
                width: PAPER_WIDTH,
                height: contentHeight ?? undefined,
                minHeight: contentHeight ? undefined : "70vh",
                display: "block",
                border: 0,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            />
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
