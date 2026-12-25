// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式的**右键菜单**（F22）：输入框 / 静态预览块上右键选中文字 → 复制 / 全选 /
 * 加粗 / 字号 / 颜色 / 链接 / 清除格式 / AI 润色。
 *
 * ## 为什么只有"选区非空"才接管
 *
 * 空白处的右键菜单是浏览器给的（复制/粘贴/检查等），输入框里空选区右键也常用它。
 * 所以 `onContextMenu` 先看目标选区：空选区**原样放行**——不 `preventDefault`、不开自己的菜单。
 * 只有选中了文字才拦住原生菜单。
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
 * `insertLinkMark`，不重写标记规则；测量/落点/外壳/动作分别在 `useInlineMenuMeasure`、
 * `inlineMarkMenuMeasure`、`InlineMarkPopup`、`inlineMarkMenuCommit`。
 */
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { useLocale } from "../../../i18n/i18nContext";
import { LINK_ROW_FALLBACK_HEIGHT, resolveMenuPlacement } from "./inlineMarkMenuMeasure";
import { buildMenuItems } from "./inlineMarkMenuItems";
import { useInlineMenuOutsideClose } from "./useInlineMenuOutsideClose";
import {
  readInlineMenuSelection,
  type MenuAnchor,
  type MenuSnapshot,
} from "./inlineMarkMenuSelection";
import {
  applyStyleMark,
  clearInlineMarks,
  insertLinkMark,
  toggleBoldMark,
  type InlineEdit,
} from "./inlineMarks";
import { registerPreviewField, setPreviewFieldRange } from "../editor/lastFocusedTextarea";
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
import {
  buildAiTarget,
  commitMarkupEdit,
  copySnapshotText,
  selectAllSnapshot,
} from "./inlineMarkMenuCommit";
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
  /** 与 `linkMode` 同步的 ref：点菜单项同拍 antd 就上报 `onOpenChange(false)`，读 state 会拿到旧 `false`。 */
  const linkModeRef = useRef(false);
  /** 首次关闭原因：晚到的 `onOpenChange(false)` 或重复 close 不能覆盖；菜单 Esc 恒记 `escape`（ISSUE-004）。 */
  const closingRef = useRef<CloseReason | null>(null);
  const [url, setUrl] = useState("");
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const {
    popupRef,
    menuSize,
    viewport,
    maskZIndex,
    linkRowRef,
    linkRowHeight: measuredLinkRowHeight,
    reset: resetMeasure,
    syncViewport,
  } = useInlineMenuMeasure(open, linkMode);
  /** linkMode 首帧链接行尚未实测：用估算 42px，ResizeObserver 回调实测后校准。 */
  const linkRowHeight = linkMode ? (measuredLinkRowHeight ?? LINK_ROW_FALLBACK_HEIGHT) : 0;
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

  // 点菜单外 / Esc 关闭：capture 阶段监听，菜单内与宿主右键放行（见 hook 注释）。
  useInlineMenuOutsideClose(open, { popupRef, hostRef, close });

  const onContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const picked = readInlineMenuSelection(event.target);
    // 空选区 / 非可编辑元素：放行原生菜单（不 preventDefault、不打开）。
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
    // 焦点此前落在别的真实输入框会清空活动预览条目；右键这块预览时按快照恢复活动目标
    // （工具条 / 状态读取仍认这块，不把 A 字段的选区抢过来）。
    if (picked.kind === "preview" && picked.hostElement && picked.richTarget) {
      registerPreviewField(picked.hostElement, picked.richTarget);
      setPreviewFieldRange(picked.hostElement, picked.range);
    }
    closingRef.current = null;
    linkModeRef.current = false;
    setLinkMode(false);
    setUrl("");
    setOpen(true);
  };

  // 落点 / 可见性 / targetOffset：下方优先、放不下翻上、四边夹取（纯函数见 measure 模块）。
  const { placement, placed, points, targetOffset } = resolveMenuPlacement(
    anchor,
    viewport,
    menuSize,
    { linkRowHeight },
  );

  const commitFallback = (edit: InlineEdit) => {
    if (!commitMarkupEdit(snapshot!, edit, onCommit)) return;
    close("action");
  };

  const onClick: MenuProps["onClick"] = ({ key }) => {
    if (!snapshot) return;

    if (key === "copy") {
      void copySnapshotText(snapshot);
      close("action");
      return;
    }
    if (key === "selectAll") {
      selectAllSnapshot(snapshot);
      close("action");
      return;
    }

    // ISSUE-010：AI 润色 / 写作增强——构造写回目标后经意图桥接交给 AiPolishLayer。
    if (key === "writing" || key === "aiPolish") {
      const target = buildAiTarget(snapshot);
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

    const targetOverride = snapshot.richTarget ?? null;

    // I-13：结构化字段先走 runs（磁盘上落 `rich.runs`，不再拼接标记串）。
    if (key === "bold") {
      if (richToggleBold(snapshot.range, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(toggleBoldMark(snapshot.text, snapshot.range));
      return;
    }
    if (key === "link") {
      linkModeRef.current = true;
      setLinkMode(true);
      return;
    }
    if (key === "clear") {
      if (richClearStyles(snapshot.range, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(clearInlineMarks(snapshot.text, snapshot.range));
      return;
    }
    if (key === "size:clear") {
      if (richClearAttribute(snapshot.range, { size: null }, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(applyStyleMark(snapshot.text, snapshot.range, { size: null }));
      return;
    }
    if (key === "color:clear") {
      if (richClearAttribute(snapshot.range, { color: null }, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(applyStyleMark(snapshot.text, snapshot.range, { color: null }));
      return;
    }
    if (key.startsWith("size:")) {
      const size = Number(key.slice(5));
      if (richToggleSize(snapshot.range, size, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(applyStyleMark(snapshot.text, snapshot.range, { size }));
      return;
    }
    if (key.startsWith("color:")) {
      const color = key.slice(6);
      if (richToggleColor(snapshot.range, color, targetOverride)) {
        close("action");
        return;
      }
      commitFallback(applyStyleMark(snapshot.text, snapshot.range, { color }));
    }
  };

  const confirmLink = () => {
    if (!snapshot) return;
    const edit = insertLinkMark(snapshot.text, snapshot.range, url);
    if (!edit) return;
    // I-13：结构化字段写成 `link` run。
    if (richSetLink(snapshot.range, url.trim(), snapshot.richTarget ?? null)) {
      close("action");
      return;
    }
    commitMarkupEdit(snapshot, edit, onCommit);
    close("action");
  };

  const items = buildMenuItems(activeResumeId !== null);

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
            linkRowRef={linkRowRef}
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
