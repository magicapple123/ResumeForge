// SPDX-License-Identifier: Apache-2.0
/**
 * 全局 AI 润色：选中一段文字后**右键**，指针旁浮出文本菜单；选区落在可编辑元素里时
 * 菜单里多一项「AI 润色」。
 *
 * 为什么挂在 `MainLayout` 根节点、并且用 `createPortal` 到 `body`：编辑器、岗位详情
 * 都是 antd 弹窗，它们把内容挂到 `body` 末尾。只有文档级监听 + body 级门户才能既听见
 * 那些弹窗里的选区，又把菜单画在它们之上。
 *
 * 为什么不再「选中就弹按钮」：选字是复制粘贴、拖拽、双击选中这些日常动作的一部分，
 * 每到一处都顶出一个按钮会打断它们。右键是用户明确表达「对这段文字做点什么」。
 *
 * 隐私边界：这里只把 `target.text`（用户选中的那一段）交给卡片，卡片也只把它发给
 * 后端——不读简历、不带字段上下文。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { layer } from "../../theme/tokens";
import AiPolishCard from "./AiPolishCard";
import SelectionContextMenu from "./SelectionContextMenu";
import { useActiveWritingResume } from "../resume/writing/activeResume";
import ResumeWritingModal from "../resume/writing/ResumeWritingModal";
import { cardAnchor } from "./overlayGeometry";
import type { Anchor, MenuState } from "./overlayGeometry";
import type { AnchorPoint } from "./useAiPolishCardPosition";
import { replaceSelection } from "./replaceSelection";
import { getSelectionTarget, type SelectionTarget } from "./selectionTarget";
import { subscribeAiPolishIntent } from "./aiPolishIntent";
import { acquireOverlay, releaseOverlay } from "../context-menu/overlayPresenceStore";
import "../../styles/aiPolish.css";

/** AI 润色卡片 / 写作弹窗在占用登记里的固定 token（ISSUE-004：开着期间抑制划词条）。 */
const AI_CARD_TOKEN = "ai-polish-card";
const WRITING_TOKEN = "ai-writing-modal";

/**
 * antd 自己的弹层里右键（下拉菜单、二次确认、消息框）：那些地方的原生菜单（粘贴、
 * 检查元素）归用户，别抢（问题 25）。浮层是 portal 到 body 的，只能按选择器判断。
 */
const ANTD_POPUP_SELECTOR =
  ".ant-dropdown, .ant-select-dropdown, .ant-picker-dropdown, .ant-modal-confirm, .ant-message, .ant-notification, .ant-popover";

/**
 * 当前打开的 antd 弹窗里，卡片应该挂到哪一层。
 *
 * **为什么不能一律挂 body**：antd Modal 用焦点陷阱把焦点限制在 `.ant-modal` 子树里。
 * 卡片 portal 到 body 时在陷阱之外——点它的输入框，焦点会被拉回弹窗内最近的可聚焦
 * 元素（实测是右上角的关闭按钮），用户看到的就是"卡片明明在，字却一个也打不进去"
 * （2026-10-21 用户在手动调整里遇到的正是这个）。
 *
 * 挂 `.ant-modal` 而不是它的父层 `.ant-modal-wrap`：陷阱的根是 `role="dialog"` 的
 * `.ant-modal` 本身，落在 wrap 里仍算"外面"（实测焦点照样被拉走）。`.ant-modal`
 * 在入场动画结束后不带 transform，卡片自身的 `position: fixed` 仍按视口定位。
 *
 * 没有弹窗时返回 null（由调用方退回 body）——普通页面里没有焦点陷阱这回事。
 */
function modalPortalHost(): HTMLElement | null {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>(".ant-modal")).filter(
    (element) => element.getClientRects().length > 0 && element.style.display !== "none",
  );
  return dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
}

/**
 * 卡片落位的纯计算在 `overlayGeometry.ts`（见那里的 `cardAnchor`）：组件文件只导出
 * 组件，热更新才不会因为"顺手导出个函数"而整块刷新。
 */
export default function AiPolishLayer() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [card, setCard] = useState<{
    target: SelectionTarget;
    /** 右键点（视口坐标），卡片贴着它落位与跟随。 */
    anchorPoint: AnchorPoint;
    /** 首帧兜底落点（估算尺寸算好的初始位置）。 */
    initial: Anchor;
    /** 卡片要挂到哪个容器：见 `modalPortalHost()`。 */
    host: HTMLElement | null;
  } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  /** 当前打开的简历（由详情弹窗登记）；`null` 时右键菜单不显示「写作增强」。 */
  const activeResumeId = useActiveWritingResume();
  /**
   * 写作增强弹窗：打开时选中的那段文字，**以及它的可写位置**。
   *
   * `target` 必须一起存下来：面板关掉时选区的 DOM 选区早就没了，但 `target` 里带着
   * 元素与偏移，`replaceSelection` 仍能精确换掉那一段——这就是「回填」。
   * `target === null`（右键落在普通段落上）时没有可写目标，面板只能给「复制」。
   */
  const [writing, setWriting] = useState<{
    text: string;
    target: SelectionTarget | null;
  } | null>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const node = event.target;
      // 卡片自己的输入框里右键是用户在写字：放行原生菜单。
      if (node instanceof Node && cardRef.current?.contains(node)) return;
      // antd 弹层里右键：下拉/选择器/消息没有"润色这段"的上下文，放行原生菜单；
      // 但 Popover 里的真实文本输入（进度卡「快速编辑」的阶段说明等）是要润色的正文。
      if (node instanceof Element && node.closest(ANTD_POPUP_SELECTOR)) {
        if (!node.closest("textarea, [contenteditable='true']")) return;
      }
      // I-25：行内格式字段有自己的右键菜单（InlineMarkContextMenu）。同一块输入框上
      // 两份菜单一起弹，正是「两张菜单打架」的同类问题。选区在行内字段里时交给它。
      // ISSUE-010：这块字段的「AI 润色 / 写作增强」入口已并入行内菜单，点菜单项后经
      // `aiPolishIntent` 意图桥接进入下面的卡片 / 写作弹窗链路；这里的让位护栏保持不变，
      // 防止全局菜单再次与行内菜单叠出来。
      if (node instanceof Element && node.closest(".rf-inline-mark-host")) return;

      const selection = window.getSelection();
      const target = getSelectionTarget();
      // `target` 覆盖 input/textarea（选区不在 `window.getSelection()` 里），
      // 否则用文档选区兜底，这样普通段落里的文字也能复制。
      const text = target?.text || selection?.toString() || "";
      // 没有选中文字：不拦截，保持浏览器原生菜单。
      if (!text.trim()) return;

      event.preventDefault();
      // 落位交给统一浮层（`features/context-menu`）：贴指针、下方放不下翻上、
      // 四个角都夹进视口。这里只负责把指针位置带过去。
      setMenu({ x: event.clientX, y: event.clientY, target, text });
    };

    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // ISSUE-010：行内格式菜单点「AI 润色 / 写作增强」后经意图桥接进来，复用现有卡片与弹窗链路。
  useEffect(() => {
    return subscribeAiPolishIntent((kind, intent) => {
      const { target, x, y } = intent;
      if (kind === "aiPolish") {
        setCard({
          target,
          anchorPoint: { x, y },
          initial: cardAnchor({ x, y, target, text: target.text }),
          host: modalPortalHost(),
        });
        return;
      }
      // 写作增强需要简历作用域：行内菜单已按 activeResumeId 决定是否出这一项，这里再兜一道。
      if (activeResumeId === null) return;
      setWriting({ text: target.text, target });
    });
  }, [activeResumeId]);

  useEffect(() => {
    if (!card) return;
    const close = () => setCard(null);
    const onScroll = (event: Event) => {
      const node = event.target;
      // 卡片自己的滚动（原文预览、结果框）不该把卡片关掉。
      if (node instanceof Node && cardRef.current?.contains(node)) return;
      // **焦点在卡片里时也不关**（2026-10-21）：卡片是 fixed 定位，页面一滚就与选区
      // 脱节，所以原本"滚动即关闭"。但用户正在卡片里打字时，`autoSize` 让输入框变高、
      // 浏览器为了露出光标会把外层弹窗滚一下——那次滚动与"用户离开了选区"毫无关系，
      // 却会让卡片当场消失，表现就是"输入框打不上字"（实际是卡片被关掉了）。
      const active = document.activeElement;
      if (active instanceof Node && cardRef.current?.contains(active)) return;
      // 滚动事件在捕获阶段监听，滚动容器可能是任何祖先：只有"滚动源在卡片外"才关。
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [card]);

  // ISSUE-004：卡片 / 写作弹窗开着期间占用对应 token，划词条据此抑制；卸载兜底释放。
  // 卡片与弹窗的任意关闭（含 Esc）都归为不可恢复类——kind 已区分，恢复只认菜单 Esc。
  useEffect(() => {
    if (!card) return;
    acquireOverlay(AI_CARD_TOKEN, "ai-card");
    return () => releaseOverlay(AI_CARD_TOKEN, "programmatic");
  }, [card]);

  useEffect(() => {
    if (!writing) return;
    acquireOverlay(WRITING_TOKEN, "writing");
    return () => releaseOverlay(WRITING_TOKEN, "programmatic");
  }, [writing]);

  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);

  const openCard = useCallback(() => {
    if (!menu?.target) return;
    // 宿主在**打开这一刻**算好（不在渲染里读 DOM）：一次定死，避免先挂 body 再搬进
    // 弹窗导致卡片重新挂载、用户已经输入的要求被清空。
    setCard({
      target: menu.target,
      anchorPoint: { x: menu.x, y: menu.y },
      initial: cardAnchor(menu),
      host: modalPortalHost(),
    });
    setMenu(null);
  }, [menu]);

  const closeCard = useCallback(() => {
    setCard(null);
  }, []);

  /**
   * 打开写作增强：把选中的文字带进去。
   *
   * 选区的 `text` 在菜单项被点掉之后就没了（菜单会先 `onClose`），所以必须在
   * **打开这一刻**从 `menu` 里取值存下来，不能等弹窗渲染时再去读选区。
   */
  const openWriting = useCallback(() => {
    const text = menu?.text ?? "";
    if (!text.trim()) return;
    setWriting({ text, target: menu?.target ?? null });
    setMenu(null);
  }, [menu]);

  /**
   * 回填：把结果写回刚才选中的那一段。
   *
   * **只有真的写进去了才关弹窗**：写不进去（选区已随页面刷新失效、超出 `maxLength`）
   * 时留着面板，用户还能改个动作重来，或者手动复制。
   */
  const applyWriting = useCallback(
    (result: string): boolean => {
      const target = writing?.target;
      if (!target) return false;
      const outcome = replaceSelection(target, result);
      if (outcome.ok) setWriting(null);
      return outcome.ok;
    },
    [writing],
  );

  const closeWriting = useCallback(() => {
    setWriting(null);
  }, []);

  return createPortal(
    <>
      {menu && (
        <SelectionContextMenu
          x={menu.x}
          y={menu.y}
          target={menu.target}
          text={menu.text}
          onClose={closeMenu}
          onAiPolish={openCard}
          // 只有"当前在看某份简历"时才有写作增强：四个动作都要 resume_id。
          onWriting={activeResumeId === null ? null : openWriting}
        />
      )}
      {writing && activeResumeId !== null ? (
        <ResumeWritingModal
          open
          resumeId={activeResumeId}
          text={writing.text}
          // 有可写目标才给「回填」；否则面板退回「复制」（见 `ResumeWritingPanel`）。
          onApply={writing.target ? applyWriting : undefined}
          onClose={closeWriting}
        />
      ) : null}
      {card &&
        createPortal(
          <div className="rf-ai-polish-host" ref={cardRef} style={{ zIndex: layer.aiPolish }}>
            {/* key = 这一段选区的身份（偏移 + 长度，不用全文：超长文本当 key 太重）。
                不加它，React 会把同一个 `AiPolishCard` 实例复用到下一段文字上，卡片里
                上一段的改写结果、要求、错误全留着——「替换选中」于是能把**上一段**的
                结果写进新选区，直接改坏用户数据（2026-10-21 QA 复核 D2）。 */}
            <AiPolishCard
              key={`${card.target.start}:${card.target.end}:${card.target.text.length}`}
              target={card.target}
              anchorPoint={card.anchorPoint}
              initial={card.initial}
              onClose={closeCard}
              onReplaced={closeCard}
            />
          </div>,
          // 弹窗里必须挂进 `.ant-modal`（焦点陷阱之内），否则点输入框就会被
          // 拉回弹窗的关闭按钮——`modalPortalHost()` 的注释里写了完整原因。
          card.host ?? document.body,
        )}
    </>,
    document.body,
  );
}
