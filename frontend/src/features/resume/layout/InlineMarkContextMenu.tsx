// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式的**右键菜单**（F22）：输入框上右键选中文字 → 加粗 / 字号 / 颜色 / 链接 / 清除格式。
 *
 * ## 为什么只有"选区非空"才接管
 *
 * 空白处的右键菜单是浏览器给的（复制/粘贴/检查等），输入框里空选区右键也常用它。
 * 所以 `onContextMenu` 先看目标输入框的实时选区：空选区**原样放行**——不
 * `preventDefault`、不开自己的菜单。只有选中了文字才拦住原生菜单。
 *
 * ## 定位
 *
 * 用受控 `Dropdown`（`trigger={[]}`）+ `align.targetOffset` 把菜单放到鼠标那一点：
 * 触发动作由我们自己在 `contextmenu` 里判断，而不是交给 Dropdown 的
 * `contextMenu` 触发器（那条路径会无条件 `preventDefault`，空选区就没法放行）。
 *
 * ## 复用同一批纯函数
 *
 * 菜单项与工具条走同样的 `toggleBoldMark` / `applyStyleMark` / `clearInlineMarks` /
 * `insertLinkMark`，不在这里重写标记规则。测量/视口/遮罩层级见 `useInlineMenuMeasure`，
 * 落点计算见 `inlineMarkMenuMeasure`，弹层外壳见 `InlineMarkPopup`。
 */
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { triggerTargetOffset } from "../../../utils/anchoredPlacement";
import { FALLBACK_MENU_SIZE, computeInlineMenuPlacement } from "./inlineMarkMenuMeasure";
import { buildFormatItems } from "./inlineMarkMenuItems";
import { liveMenuRange, type MenuAnchor, type MenuSnapshot } from "./inlineMarkMenuSelection";
import {
  applyStyleMark,
  clearInlineMarks,
  insertLinkMark,
  toggleBoldMark,
  type InlineEdit,
} from "./inlineMarks";
import {
  richClearAttribute,
  richClearStyles,
  richSetLink,
  richToggleBold,
  richToggleColor,
  richToggleSize,
} from "../editor/inlineMarkWrite";
import type { InlineMarkCommit } from "./InlineMarkButtons";
import { useActiveWritingResume } from "../writing/activeResume";
import { requestAiPolish, requestWriting } from "../../ai-polish/aiPolishIntent";
import { targetFromFieldSelection } from "../../ai-polish/selectionTarget";
import type { CloseReason } from "../../context-menu/overlayPresenceStore";
import { useMenuDismiss } from "../../context-menu/useMenuDismiss";
import { useInlineMenuPresence } from "./useInlineMenuPresence";
import { useInlineMenuMeasure } from "./useInlineMenuMeasure";
import { InlineMarkPopup } from "./InlineMarkPopup";
import "../../../styles/inline-mark-menu.css";

/**
 * I-11：菜单外壳的隐藏样式——**落点还没算出来时连 antd 的 `.ant-dropdown` 一起隐藏**。
 *
 * 之前 `visibility: hidden` 只挂在 `popupRender` 的内层，白底圆角的外壳仍会在宿主左上角
 * 闪一帧（首帧 `targetOffset` 是 `[0, 0]`，语义是"贴宿主左上角"）。导出成纯函数是为了
 * 让结构守卫能直接断言这一条，而不必去追 antd portal 的渲染时序。
 */
export function menuRootStyle(placed: boolean): CSSProperties | undefined {
  return placed ? undefined : { visibility: "hidden" };
}

interface Props {
  onCommit: (next: InlineMarkCommit) => void;
  disabled?: boolean;
  children: ReactNode;
}

export default function InlineMarkContextMenu({ onCommit, disabled = false, children }: Props) {
  useLocale();
  /** 当前打开的简历（写作增强需要 resume_id）；`null` 时这一项不出现。 */
  const activeResumeId = useActiveWritingResume();
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<MenuSnapshot | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  /**
   * 与 `linkMode` 同步的 ref：antd 的 Dropdown 在菜单项点击的**同一拍**就上报
   * `onOpenChange(false)`，此时 `setLinkMode(true)` 还没重渲染，读 state 会是旧值
   * `false`，于是刚展开的链接输入框被立刻收起。判断必须走 ref。
   */
  const linkModeRef = useRef(false);
  /**
   * 首次关闭原因：晚到的 `onOpenChange(false)` 或重复 close 不能覆盖它。
   * 菜单 Esc 取消必须始终记为 `escape`（ISSUE-004），不能被晚一拍的 outside 盖掉。
   */
  const closingRef = useRef<CloseReason | null>(null);
  const [url, setUrl] = useState("");
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const {
    popupRef,
    menuSize,
    viewport,
    maskZIndex,
    reset: resetMeasure,
    syncViewport,
  } = useInlineMenuMeasure(open);
  /** 占用登记：菜单开着期间抑制划词条；关闭带原因释放（ISSUE-004）。 */
  const { release: releasePresence } = useInlineMenuPresence(open);

  const close = (reason: CloseReason = "programmatic") => {
    // 幂等：已关闭后再来的晚到事件（如 antd 晚一拍的 onOpenChange(false)）不再覆盖首次原因。
    if (closingRef.current !== null) return;
    closingRef.current = reason;
    releasePresence(reason);
    setOpen(false);
    linkModeRef.current = false;
    setLinkMode(false);
    setUrl("");
    setAnchor(null);
    resetMeasure();
  };

  // 滚动 / resize / 窗口失焦关闭：复用全局 useMenuDismiss 口径（菜单内部列表滚动不关）。
  useMenuDismiss(open, close, { closeOnOutsidePointer: false });

  /**
   * I-25 / DF-2：点菜单外任意处关闭。
   *
   * antd 的受控 Dropdown 只在"点击"时自己上报 onOpenChange，右键菜单常见的三种
   * 逃逸路径（在别处右键 / 点空白 / 拖选文字）都不在它的覆盖里，表现就是"点外不关"。
   * 这里用 capture 阶段的 mousedown 统一兜住：菜单里（含链接输入框）放行；
   * **宿主卡片内只放行右键**（交给 onContextMenu 重新定位），左键点卡片任何位置都关闭
   * ——此前整张卡片被当成豁免区，点同一卡片的别的字段也关不掉。
   *
   * 纸面 iframe 收不到父页面事件，那一半由 `.rf-inline-mark-mask` 透明遮罩兜住。
   */
  useEffect(() => {
    if (!open) return;
    // 注意类型：本文件导入的 `MouseEvent` 是 React 的合成事件类型，document 上的是原生事件。
    // 用 mousedown 而不是 pointerdown：指针事件在部分环境（jsdom / 老 Safari）
    // 不冒泡到 document，菜单就会"点外不关"。
    const onMouseDown = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (popupRef.current?.contains(node)) return;
      if (hostRef.current?.contains(node) && (event as globalThis.MouseEvent).button === 2) return;
      close("outside");
    };
    // capture 阶段先于父级字段编辑器的 Esc 监听：拦住默认行为并阻断冒泡 / 同级后续监听，
    // 只关本菜单，绝不连带收起编辑态（ISSUE-004 实机复核）。
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close("escape");
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDownCapture, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDownCapture, true);
    };
    // close 只做 setState，不依赖任何外部值（effect 只随 open 重挂）。
  }, [open]);

  const onContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const picked = liveMenuRange(event.target);
    // 空选区 / 非输入框：放行原生菜单（不 preventDefault、不打开）。
    if (!picked) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    // DF-3：窗口在两次右键之间缩放过时，`viewport` 仍是打开时的旧值（监听只在菜单开着时挂），
    // 会让翻转判定拿旧高度算。每次打开都先对齐当前视口。
    syncViewport();
    setAnchor({
      x: event.clientX,
      y: event.clientY,
      hostLeft: rect.left,
      hostTop: rect.top,
    });
    resetMeasure();
    setSnapshot(picked);
    closingRef.current = null;
    linkModeRef.current = false;
    setLinkMode(false);
    setUrl("");
    setOpen(true);
  };

  /**
   * DF-3 落点：下方优先，放不下翻到光标上方；落点永远用真实或兜底尺寸算，
   * `placement === null` 时 `targetOffset` 退化 `[0,0]`（贴宿主左上角，首帧闪位原因）；
   * 能不能显示由 `placed` 单独控制。
   */
  const placement = anchor
    ? computeInlineMenuPlacement(
        {
          top: anchor.y,
          left: anchor.x,
          right: anchor.x,
          bottom: anchor.y,
          width: 0,
          height: 0,
        },
        viewport,
        menuSize ?? FALLBACK_MENU_SIZE,
      )
    : null;
  /** 可见性：**测得真实尺寸之后**才显示（位置在测量期间已经按兜底尺寸算好了）。 */
  const placed = anchor !== null && placement !== null && menuSize !== null;

  // 两种方向的落点都已换算成"菜单左上角"（`placement.top` 在上方时是翻转后的顶边），
  // 所以 `points` 恒为 `["tl", "tl"]`：目标点是 Dropdown 的子元素（整张宿主卡片），
  // 经过下面的 `targetOffset` 后，它的左上角正好落在 `placement` 的左上角。
  const points: [string, string] = ["tl", "tl"];
  // `@rc-component/trigger` 的 `targetOffset` 是**从目标位置里减去**的
  // （`useAlign.js`: `targetRect.x -= targetOffsetX`），因此这里给的是
  // 「宿主左上角 − 目标落点」的差值；写反会让菜单以宿主为轴镜像偏移。
  const targetOffset: [number, number] =
    anchor && placement
      ? triggerTargetOffset(
          { left: anchor.hostLeft, top: anchor.hostTop },
          { left: placement.left, top: placement.top },
        )
      : [0, 0];

  const commit = (edit: InlineEdit) => {
    if (!snapshot || edit.text === snapshot.text) {
      close("action");
      return;
    }
    onCommit({ text: edit.text, selection: { start: edit.start, end: edit.end } });
    close("action");
  };

  const onClick: MenuProps["onClick"] = ({ key }) => {
    if (!snapshot) return;
    const { text, range } = snapshot;
    // ISSUE-010：AI 润色 / 写作增强——构造写回目标后经意图桥接交给 AiPolishLayer。
    // 菜单项 mousedown 已在容器上 preventDefault，快照 target 仍以元素 + 偏移为准，
    // 即便焦点丢失也能由 `replaceSelection` 写回。
    if (key === "writing" || key === "aiPolish") {
      const target = targetFromFieldSelection(
        snapshot.element,
        snapshot.range.start,
        snapshot.range.end,
      );
      if (!target) {
        close("action");
        return;
      }
      const x = anchor?.x ?? 0;
      const y = anchor?.y ?? 0;
      close("action");
      if (key === "writing") requestWriting(target, x, y);
      else requestAiPolish(target, x, y);
      return;
    }
    // I-13：结构化字段先走 runs（磁盘上落 `rich.runs`，不再拼接标记串）。
    if (key === "bold") {
      if (richToggleBold(range)) {
        close("action");
        return;
      }
      return commit(toggleBoldMark(text, range));
    }
    if (key === "link") {
      linkModeRef.current = true;
      setLinkMode(true);
      return;
    }
    if (key === "clear") {
      if (richClearStyles(range)) {
        close("action");
        return;
      }
      return commit(clearInlineMarks(text, range));
    }
    if (key === "size:clear") {
      if (richClearAttribute(range, { size: null })) {
        close("action");
        return;
      }
      return commit(applyStyleMark(text, range, { size: null }));
    }
    if (key === "color:clear") {
      if (richClearAttribute(range, { color: null })) {
        close("action");
        return;
      }
      return commit(applyStyleMark(text, range, { color: null }));
    }
    if (key.startsWith("size:")) {
      const size = Number(key.slice(5));
      if (richToggleSize(range, size)) {
        close("action");
        return;
      }
      return commit(applyStyleMark(text, range, { size }));
    }
    if (key.startsWith("color:")) {
      const color = key.slice(6);
      if (richToggleColor(range, color)) {
        close("action");
        return;
      }
      return commit(applyStyleMark(text, range, { color }));
    }
  };

  // ISSUE-010：格式项之后追加一条分隔线 + 写作增强（仅在简历详情作用域内）+ AI 润色。
  // 与全局右键菜单同口径：写作增强四个动作都要 resume_id，没有归属简历时不摆出来。
  const items: MenuProps["items"] = [
    ...buildFormatItems(),
    { type: "divider" as const },
    ...(activeResumeId !== null ? [{ key: "writing", label: t("writing.menu.entry") }] : []),
    { key: "aiPolish", label: t("writing.contextMenu.aiPolish") },
  ];

  const confirmLink = () => {
    if (!snapshot) return;
    const edit = insertLinkMark(snapshot.text, snapshot.range, url);
    if (!edit) return;
    // I-13：结构化字段写成 `link` run。
    if (richSetLink(snapshot.range, url.trim())) {
      close("action");
      return;
    }
    commit(edit);
  };

  return (
    <>
      {/* DF-2：透明遮罩。纸面是 iframe，父页面的 mousedown 收不到；遮罩挂在 body 上，
          比菜单弹层低一层（`maskZIndex`），因此既能盖住纸面，也不会挡住菜单自身点击。
          菜单开着时点一下纸面 = 关闭（不是"点不动的死区"），滚轮同样关闭。
          不放进弹层里：antd 的入场动画带 `transform`，`position: fixed` 会退化成
          相对弹层定位（文档 §4 DF-2 的退路）。 */}
      {open
        ? createPortal(
            <div
              className="rf-inline-mark-mask"
              aria-hidden="true"
              style={maskZIndex === null ? undefined : { zIndex: maskZIndex }}
              onMouseDown={() => close("outside")}
              onWheel={() => close("wheel")}
            />,
            document.body,
          )
        : null}
      <Dropdown
        open={open}
        trigger={[]}
        // I-25：宽度由样式表收口（此前长标签把菜单撑到半屏）。
        // antd v6 起 `overlayClassName` 已 deprecated，改用 `classNames.root`
        // （两者同时给会让类挂到不同层，宽度收口失效）。
        classNames={{ root: "rf-inline-mark-menu" }}
        // I-11：首帧落点还没算出来时，**连 antd 的外壳一起隐藏**。
        // 之前只隐藏内层 `.rf-inline-mark-popup`，白底圆角的外壳仍在宿主左上角闪一帧。
        styles={{ root: menuRootStyle(placed) }}
        menu={{ items, onClick }}
        align={{
          // 两个方向都用「菜单左上角贴目标左上角」，目标点由 `targetOffset` 换算到 `placement`。
          points,
          targetOffset,
          // antd 给 Dropdown 的内置 placement 带 `offset: token.marginXXS`（4px）；
          // 这里显式清零，否则"贴光标 4px"会实际变成 8px。
          offset: [0, 0],
          // 垂直方向由我们按实测高度决定；只保留水平方向的兜底夹取。
          overflow: { adjustX: true, adjustY: false },
        }}
        onOpenChange={(next) => {
          // 点「插入链接…」时菜单不收起（输入框挂在同一层弹层里）。
          // 用 ref 判断：同一拍里 setLinkMode 还没生效。
          if (!next && linkModeRef.current) return;
          if (!next) close("outside");
        }}
        popupRender={(menu) => (
          <InlineMarkPopup
            popupRef={popupRef}
            menu={menu}
            linkMode={linkMode}
            url={url}
            placed={placed}
            placement={placement}
            onUrlChange={setUrl}
            onConfirmLink={confirmLink}
          />
        )}
      >
        <div className="rf-inline-mark-host" ref={hostRef} onContextMenu={onContextMenu}>
          {children}
        </div>
      </Dropdown>
    </>
  );
}
