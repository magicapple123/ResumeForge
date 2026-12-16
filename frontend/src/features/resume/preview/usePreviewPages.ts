// SPDX-License-Identifier: Apache-2.0
/**
 * 精确预览的**请求状态机**：什么时候问服务端要一版、旧的一版什么时候让位。
 *
 * 从 `ExactPreviewPanel` 拆出（单文件 500 行预算，零豁免）。这里只管状态；DOM 与高度
 * 算式在 `ExactPreviewPages`，相框测量在 `usePreviewFrame`。
 *
 * 三条约束都不是"实现细节"：
 *
 * 1. **请求要去抖**：拖动滑块的合并窗口是 120ms（#12：单次重排已降到亚秒级，500ms 的
 *    窗口变成用户可感知的延迟），拖停才发一次。**首次打开不排队**——那时手上还没有任何
 *    一版，让用户为合并窗口多等一截是纯亏。
 * 2. **旧请求必须中止**：慢的那次回来得比新的晚，会把新结果覆盖成旧版式。
 * 3. **世代号**：被作废的那一轮连 `loading` 都不许写（2026-11-06「永久卡在正在排版」）。
 *
 * #12：取消两层双缓冲（`pending` / `swapIn`）。元数据（token + 全部页尺寸）一回来就
 * 直接换 `shot`——逐页定尺寸的占位骨架立刻按新页数画出来，各页位图由 `ExactPreviewPages`
 * 保留旧图直到新图 `onLoad`（逐页替换），不需要等"全部页解码完才一次性顶上"。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../../i18n";
import type { ResumeDocument } from "../../../types/resumeDocument";
import { A4_WIDTH_PX } from "./config";
import { readCachedPreview, writeCachedPreview } from "./exactPreviewCache";
import { previewWidthBucket, type PreviewShot } from "./previewPages";
import { fetchResumePreviewPages } from "./previewPagesApi";

/** 参数变化后的合并窗口（#12：500 → 120ms）。 */
export const DEBOUNCE_MS = 120;

/**
 * 首次打开时等相框宽度量到的短窗口（ms）。
 *
 * #12 复测：点开精确视图的第一帧 `ResizeObserver` 还没回报（width=0），旧实现立刻按
 * A4 宽 900 发一枪，随后真实宽（如 494）回来又发第二枪——两次 POST 各做一遍 PDF +
 * 第 0 页光栅化并抢 CPU，首图反而从 ~1.3s 拖到 2.3–4s。这里在 width 未知时先等
 * 120ms（浏览器里 RO 通常 <16ms 就回报，effect 随 width 重跑并以 0 延迟发一次）；
 * 始终量不到（隐藏 / jsdom）才按 A4 宽兜底发出。
 */
export const WIDTH_WAIT_MS = 120;

export interface PreviewPagesParams {
  /** 这块是不是**当前可见**：草稿模式下组件常驻但绝不发请求。 */
  active: boolean;
  resumeId: number;
  template: string;
  formatName: string;
  pageLimit: number;
  fontScale: string;
  language: string;
  formatConfig: Record<string, unknown>;
  /** 正文 + 模板的身份：内容改了也要重排一次。 */
  contentSignature: string;
  /** 还没保存的正文（W04）。 */
  content?: ResumeDocument;
  /** 相框实测宽度（0 = 还没量到 → 按 A4 宽请求）。 */
  width: number;
  /** 设备像素比（决定位图分辨率）。 */
  dpr: number;
}

export interface PreviewPagesState {
  /** 当前这一版（请求一回来就换上来；各页逐页替换位图）。 */
  shot: PreviewShot | null;
  /** 请求在飞。 */
  loading: boolean;
  error: string | null;
}

export function usePreviewPages(params: PreviewPagesParams): PreviewPagesState {
  const {
    active,
    resumeId,
    template,
    formatName,
    pageLimit,
    fontScale,
    language,
    formatConfig,
    contentSignature,
    content,
    width,
    dpr,
  } = params;

  const [shot, setShot] = useState<PreviewShot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** 可见层的**同步镜像**：请求回调要读"现在显示的是哪一份"，而 state 在闭包里可能是旧的。 */
  const shotRef = useRef<PreviewShot | null>(null);
  const seqRef = useRef(0);
  /** 面板常驻隐藏（草稿模式）；切入精确时宽度可能还是隐藏态的旧值，需等一拍再请求。 */
  const wasActiveRef = useRef(active);
  /** 上一次宽度：宽度变化（如隐藏态 912 → 可见 494）也要等稳定后再发，避免两枪。 */
  const prevWidthRef = useRef(width);

  // 版式是对象，每次父组件重渲染都可能是新引用；用序列化结果当依赖。
  const configKey = JSON.stringify(formatConfig ?? {});
  // **整套版式都进 key**：模板 / 版式 / 页数 / 字号 / 语言 / 覆盖 / 宽高口径，任何一个变了都要重排。
  const formatKey = `${contentSignature}|${template}|${formatName}|${pageLimit}|${fontScale}|${language}|${configKey}|${previewWidthBucket(width)}|${dpr}`;
  const normalizedConfig = useMemo(
    () => JSON.parse(configKey) as Record<string, unknown>,
    [configKey],
  );

  /** 把一份"已经拿到的"结果放上屏（缓存命中与请求成功共用，上屏行为不可能不一致）。 */
  const showShot = useCallback((next: PreviewShot) => {
    shotRef.current = next;
    setShot(next);
  }, []);

  useEffect(() => {
    const activatedNow = active && !wasActiveRef.current;
    const widthChanged = prevWidthRef.current !== width;
    wasActiveRef.current = active;
    prevWidthRef.current = width;
    // 隐藏（草稿模式）时不排：拖一次草稿滑块不该白排一份看不见的位图。
    if (!active) return;
    // 本轮的世代号：闭包里记着它，异步回来时先问"我还是当代吗"。
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    const isCurrent = () => seq === seqRef.current;

    // 已经有这一版：切回精确模式、拖回原值都走这里，一次请求都不发，并收回"重排中"。
    if (shotRef.current?.key === formatKey) {
      const settleTimer = setTimeout(() => {
        if (!isCurrent()) return;
        setLoading(false);
      }, 0);
      return () => clearTimeout(settleTimer);
    }

    // 缓存命中：直接上屏，连去抖都不用等。
    const cached = readCachedPreview(formatKey);
    if (cached) {
      const cachedTimer = setTimeout(() => {
        if (!isCurrent()) return;
        setLoading(false);
        setError(null);
        showShot({ key: formatKey, ...cached });
      }, 0);
      return () => clearTimeout(cachedTimer);
    }

    const controller = new AbortController();
    // 量不到宽度（首次布局前 / 面板隐藏 / jsdom）时按 A4 宽请求。
    const requestWidth = width > 0 ? Math.round(width) : A4_WIDTH_PX;
    // 首次打开不排队；但从隐藏态切入（或相框宽度还没量到）时等一拍：
    // 否则会先按隐藏态旧宽度发一枪，真实宽度到达后又发第二枪，两份 PDF 抢 CPU 反而更慢。
    const delay = shotRef.current
      ? DEBOUNCE_MS
      : activatedNow || width <= 0 || widthChanged
        ? WIDTH_WAIT_MS
        : 0;

    const timer = setTimeout(() => {
      if (!isCurrent()) return;
      setLoading(true);
      setError(null);
      fetchResumePreviewPages(
        resumeId,
        {
          template,
          format_name: formatName,
          page_limit: pageLimit,
          font_scale: fontScale,
          language,
          format_config: normalizedConfig,
          content,
          width: requestWidth,
          dpr,
        },
        controller.signal,
      )
        .then((meta) => {
          // 两道闸都要过：`aborted` 是"用户还在拖滑块"，`!isCurrent` 是"这一轮已经不是当代"。
          if (controller.signal.aborted || !isCurrent()) return;
          writeCachedPreview(formatKey, meta);
          setLoading(false);
          // #12：元数据即上屏（逐页替换在渲染层完成），不再等全部位图解码。
          showShot({ key: formatKey, ...meta });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || !isCurrent()) return;
          setLoading(false);
          setError(err instanceof Error ? err.message : t("preview.exact.errorTitle"));
        });
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    active,
    resumeId,
    template,
    formatName,
    pageLimit,
    fontScale,
    language,
    formatKey,
    normalizedConfig,
    content,
    width,
    dpr,
    showShot,
  ]);

  return { shot, loading, error };
}
