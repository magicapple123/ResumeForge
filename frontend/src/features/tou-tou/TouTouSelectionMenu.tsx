// SPDX-License-Identifier: Apache-2.0
/**
 * 投投划词浮条（#27A）：选中页面/输入框文本后就地浮出动作条。
 *
 * 事件与时机（详册要求逐条落地）：
 * - `selectionchange` + **200ms debounce**：键盘（Shift+方向键）扩选只会在停下来后浮出一次；
 * - `mouseup` 后**一帧**（`requestAnimationFrame`）再定位：不抢原生选择菜单，也不在
 *   拖选过程中闪；
 * - 距选区 **8px**（`selectionMenuPosition`，含视口翻转与夹取）；
 * - `Escape` / 点别处 / 滚动 / 缩放 收起；
 * - **不拦截原生右键菜单**：捕获阶段只进入抑制，不 `preventDefault` / `stopPropagation`；
 *   浮条自身 `pointer-events` 只覆盖自己的区域。
 *
 * 抑制状态机（ISSUE-004）：右键菜单 / AI 润色卡片 / 写作弹窗开着期间浮条隐藏且不被
 * 在途定时器 / 还焦 selectionchange 复活；仅菜单按 Esc 取消、选区原样未变时恢复一次。
 *
 * 「复制」在浮条内部完成（复制成功/失败需要就地反馈）；其余动作交给宿主
 * （球）——它们要开面板、发侧问或写库。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { copyTextToClipboard } from "../../utils/clipboard";
import {
  hasOverlay,
  getOverlaySnapshot,
  subscribeOverlay,
  type OverlayCloseEvent,
} from "../context-menu/overlayPresenceStore";
import {
  isRecoverableClose,
  readSelectionSignature,
  sameSelectionSignature,
  type SelectionSignature,
} from "./touTouSelectionSuppression";
import {
  REGION_LABEL_KEYS,
  SELECTION_MENU_GAP,
  SELECTION_VIEWPORT_MARGIN,
  readActiveSelection,
  resolveSelectionActions,
  selectionActionLabelKey,
  selectionMenuPosition,
  type DomSelectionSnapshot,
  type SelectionActionOverrides,
  type TouTouSelectionActionId,
} from "./touTouSelection";
import "./tou-tou-selection.css";

/** 键盘扩选停下来的判定时间。 */
export const SELECTION_DEBOUNCE_MS = 200;
/** 复制结果在浮条里的停留时间。 */
const COPY_FEEDBACK_MS = 1_600;

interface Props {
  enabled: boolean;
  /** 设置里按区域勾选的动作（#13B）；缺省 = 用代码默认表。 */
  selectionActions?: SelectionActionOverrides;
  /** 非本地动作（改写 / 侧问 / 存资料库…）交给宿主执行。 */
  onAction: (action: TouTouSelectionActionId, snapshot: DomSelectionSnapshot) => void;
}

export default function TouTouSelectionMenu({ enabled, selectionActions, onAction }: Props) {
  useLocale();
  const [snapshot, setSnapshot] = useState<DomSelectionSnapshot | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [feedback, setFeedback] = useState<"copied" | "copy-failed" | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  /** 抑制中：菜单 / AI 卡片 / 写作弹窗开着，浮条不渲染、在途定时器取消。 */
  const suppressedRef = useRef(false);
  /** 进入抑制时记下的选区签名；Esc 取消且选区未变才允许恢复一次。 */
  const enteredSignatureRef = useRef<SelectionSignature | null>(null);
  /** 非恢复分支解除抑制后的门闩：同签名的 selectionchange 不弹浮条，直到新左键手势。 */
  const blockedSignatureRef = useRef<SelectionSignature | null>(null);

  const cancelPending = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    cancelPending();
    setSnapshot(null);
    setPosition(null);
    setFeedback(null);
  }, [cancelPending]);

  const refresh = useCallback(() => {
    // 抑制期间：任何 selectionchange / mouseup 排程都不复活浮条。
    if (suppressedRef.current) return;
    const current = readSelectionSignature(window);
    // 门闩：菜单卸载还焦引起的同签名 selectionchange 忽略；签名变了才清门闩。
    if (
      blockedSignatureRef.current &&
      sameSelectionSignature(current, blockedSignatureRef.current)
    ) {
      return;
    }
    blockedSignatureRef.current = null;
    const next = readActiveSelection(window);
    if (!next) {
      close();
      return;
    }
    // 浮条自己里面的选区不触发新浮条（点击按钮时的瞬时选区）。
    const active = window.getSelection();
    const anchor = active?.anchorNode ?? null;
    if (anchor) {
      const element =
        anchor.nodeType === Node.ELEMENT_NODE ? (anchor as Element) : anchor.parentElement;
      if (element?.closest(".tt-selection-bar")) return;
    }
    setSnapshot(next);
  }, [close]);

  /** 进入抑制：立即隐藏、取消在途定时器 / rAF、记下进入前的选区签名。 */
  const enterSuppression = useCallback(() => {
    if (suppressedRef.current) return;
    suppressedRef.current = true;
    enteredSignatureRef.current = readSelectionSignature(window);
    blockedSignatureRef.current = null;
    cancelPending();
    setSnapshot(null);
    setPosition(null);
    setFeedback(null);
  }, [cancelPending]);

  /** 占用全部释放后结算一次：仅菜单 Esc 且选区未变才恢复，其余路径解除抑制并上门闩。 */
  const exitSuppression = useCallback(
    (event: OverlayCloseEvent) => {
      if (!suppressedRef.current) return;
      suppressedRef.current = false;
      const current = readSelectionSignature(window);
      const recoverable = isRecoverableClose(
        event,
        getOverlaySnapshot().count,
        current,
        enteredSignatureRef.current,
      );
      enteredSignatureRef.current = null;
      if (recoverable) {
        blockedSignatureRef.current = null;
        refresh();
      } else {
        blockedSignatureRef.current = current;
      }
    },
    [refresh],
  );

  // 占用登记订阅：任一浮层打开即抑制；关闭事件在全部释放后统一结算（ISSUE-004）。
  useEffect(() => {
    const unsubscribe = subscribeOverlay((event) => {
      if (event === null) {
        if (hasOverlay()) enterSuppression();
        return;
      }
      if (getOverlaySnapshot().count > 0) return;
      exitSuppression(event);
    });
    return unsubscribe;
  }, [enterSuppression, exitSuppression]);

  useEffect(() => {
    if (!enabled) return;
    const schedule = () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(refresh, SELECTION_DEBOUNCE_MS);
    };
    const onSelectionChange = () => schedule();
    const onMouseUp = (event: MouseEvent) => {
      // 只处理主键：右键/中键交给原生菜单与浏览器。
      if (event.button !== 0) return;
      // 点浮条自身不重算（按钮点击会先折叠选区再触发 selectionchange）。
      if (barRef.current?.contains(event.target as Node)) return;
      // 新左键拖选手势：清掉门闩，允许正常 refresh。
      blockedSignatureRef.current = null;
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      // 一帧后再定位：先让浏览器把选择菜单/滚动定下来。
      frameRef.current = window.requestAnimationFrame(refresh);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (barRef.current?.contains(event.target as Node)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // 捕获阶段监听 contextmenu：只进入抑制，不拦截原生右键（不 preventDefault / stopPropagation）。
    const onContextMenuCapture = () => enterSuppression();
    const onViewportChange = () => close();
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("contextmenu", onContextMenuCapture, true);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      cancelPending();
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("contextmenu", onContextMenuCapture, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [close, enabled, enterSuppression, refresh, cancelPending]);

  // 浮条尺寸量出来之后才算最终落点；量不到（jsdom / 首帧）时退回"选区下方 8px 左对齐"。
  useLayoutEffect(() => {
    if (!snapshot) return;
    const bar = barRef.current;
    const rect = bar?.getBoundingClientRect();
    const menu = { width: rect?.width ?? 0, height: rect?.height ?? 0 };
    if (menu.width <= 0 || menu.height <= 0) {
      const fallbackTop = Math.max(
        SELECTION_VIEWPORT_MARGIN,
        snapshot.rect.bottom + SELECTION_MENU_GAP,
      );
      setPosition({
        top: fallbackTop,
        left: Math.max(SELECTION_VIEWPORT_MARGIN, snapshot.rect.left),
      });
      return;
    }
    const next = selectionMenuPosition(
      snapshot.rect,
      { width: window.innerWidth, height: window.innerHeight },
      menu,
    );
    setPosition({ top: next.top, left: next.left });
  }, [snapshot]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(close, COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [close, feedback]);

  const runAction = (action: TouTouSelectionActionId) => {
    if (!snapshot) return;
    if (action === "copy") {
      void copyTextToClipboard(snapshot.text).then((copied) => {
        setFeedback(copied ? "copied" : "copy-failed");
      });
      return;
    }
    const captured = snapshot;
    close();
    onAction(action, captured);
  };

  if (!enabled || !snapshot) return null;
  const actions = resolveSelectionActions(snapshot.region, selectionActions);

  return createPortal(
    <div
      ref={barRef}
      className="tt-selection-bar"
      style={position ? { top: position.top, left: position.left } : undefined}
      role="toolbar"
      aria-label={t("touTou.selection.bar")}
      // 点浮条不能把页面选区弄没：mousedown 默认行为就是折叠选区。
      onMouseDown={(event) => event.preventDefault()}
    >
      <span className="tt-selection-region">{t(REGION_LABEL_KEYS[snapshot.region])}</span>
      <span className="tt-selection-actions">
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            className="tt-selection-action"
            onClick={() => runAction(action)}
          >
            {t(selectionActionLabelKey(action))}
          </button>
        ))}
      </span>
      {feedback ? (
        <span className="tt-selection-feedback" role="status">
          {feedback === "copied" ? t("touTou.selection.copied") : t("touTou.selection.copyFailed")}
        </span>
      ) : null}
    </div>,
    document.body,
  );
}
