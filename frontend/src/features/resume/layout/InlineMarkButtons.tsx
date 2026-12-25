// SPDX-License-Identifier: Apache-2.0
/**
 * W07 / R-11 / F22 字符级格式工具条：加粗 / 字号 / 颜色 / 链接。
 *
 * ## 边界
 *
 * - **不持有内容**：只读当前选区（预览块选区 / 实时输入框选区 / 记忆选区），调纯规则算出
 *   新选区，再交给宿主或 `rich.runs` 写回；渲染的唯一实现仍在后端（HTML/PDF/Word 共用）。
 * - **不做第二套标记协议**：标记版全部走 `toggleBoldMark` / `applyStyleMark` / `insertLinkMark`
 *   （URL 只收 http(s) 且 ≤512；字号系数夹在 0.5–1.6，与后端 `resume_inline_style` 一致）；
 *   结构化字段优先走 `rich*`（写 `rich.runs`）。
 * - **选区从哪来（ISSUE-007：四层，逐层降级）**：预览选区 → 实时选区 → 记忆选区 → 光标；
 *   预览态没有文本域焦点，旧路径会报 `noTarget`。
 * - **焦点与菜单（ISSUE-008，照 `InlineMarkContextMenu` 的范式）**：工具栏按钮 / 菜单项容器
 *   `onMouseDown preventDefault`（自定义字号输入区在容器**外**保持可聚焦）；自定义字号用
 *   `customModeRef` 同步守卫 `Dropdown.onOpenChange`（与右键菜单 `linkModeRef` 同型）。
 * - **图标状态（ISSUE-007）**：订阅 `lastFocusedTextarea` 的选区状态版本号；三态（整段具备
 *   active / 部分或多值 mixed / 无 inactive）+ 字号徽标 + 颜色真实色点 + tooltip 带当前值，
 *   状态与文案的计算在 `inlineMarkToolbarView.ts`，按钮绘制在 `InlineMarkToolbarButton.tsx`。
 */
import { BoldOutlined, FontSizeOutlined, LinkOutlined } from "@ant-design/icons";
import { App, Button, Dropdown, Input, InputNumber, Popover, Space } from "antd";
import type { MenuProps } from "antd";
import { useRef, useState, useSyncExternalStore } from "react";
import { t } from "../../../i18n";
import {
  applyStyleMark,
  inlineColorValue,
  insertLinkMark,
  INLINE_SIZE_STEPS,
  toggleBoldMark,
  type InlineEdit,
  type InlineRange,
  type InlineStylePatch,
} from "./inlineMarks";
import {
  richClearAttribute,
  richSetLink,
  richToggleBold,
  richToggleColor,
  richToggleSize,
} from "../editor/inlineMarkWrite";
import { useLocale } from "../../../i18n/i18nContext";
import type { InlineMarkField } from "../editor/lastFocusedTextarea";
import {
  getActivePreviewField,
  getInlineMarkStateVersion,
  getPreviewRichSelection,
  getRichTargetFor,
  subscribeInlineMarkState,
  type RichFieldTarget,
} from "../editor/lastFocusedTextarea";
import {
  isInlineFormatPreviewEnabled,
  subscribeInlineFormatPreview,
} from "../editor/inlineFormatPreviewStore";
import MarkButton from "./InlineMarkToolbarButton";
import InlineMarkColorControl from "./InlineMarkColorControl";
import {
  clampToText,
  HINT_KEYS,
  previewPlaceholderText,
  readToolbarView,
  type Picked,
} from "./inlineMarkToolbarView";

export interface InlineMarkCommit {
  text: string;
  selection: { start: number; end: number };
}

interface Props {
  /** 读当前聚焦的编辑输入框；不传/返回 null = 暂无可编辑目标（点击给提示，不静默）。 */
  getTarget?: () => InlineMarkField | null;
  /**
   * 读"最近一次非空选区"（失焦后仍可用）。没有 = 不支持记忆，只按实时选区判断。
   */
  getRememberedRange?: () => InlineRange | null;
  /** 应用后写回草稿：宿主 setState(text) 并 setSelectionRange(selection)。 */
  onCommit: (next: InlineMarkCommit) => void;
  disabled?: boolean;
  className?: string;
}

function toCommit(edit: InlineEdit): InlineMarkCommit {
  return { text: edit.text, selection: { start: edit.start, end: edit.end } };
}

/** Sample value shown in the custom size box. A number, not copy, so it is not translated. */
const CUSTOM_SIZE_HINT = 0.95;

export default function InlineMarkButtons({
  getTarget,
  getRememberedRange: readRememberedRange,
  onCommit,
  disabled = false,
  className,
}: Props) {
  useLocale();
  const { message } = App.useApp();
  const [linkSnapshot, setLinkSnapshot] = useState<{
    text: string;
    range: InlineRange;
    richTarget?: RichFieldTarget | null;
  } | null>(null);
  const [url, setUrl] = useState("");
  const [sizeOpen, setSizeOpen] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const [customSize, setCustomSize] = useState<number | null>(null);
  /**
   * 与 `customMode` 同步的 ref：antd Dropdown 在菜单项点击的**同一拍**上报
   * `onOpenChange(false)`，此时 `setCustomMode(true)` 还没重渲染，读 state 会拿到旧值
   * 把刚展开的自定义输入区关掉（与 `InlineMarkContextMenu.linkModeRef` 完全同型）。
   */
  const customModeRef = useRef(false);

  /** 订阅选区 / 焦点 / runs 变化（ISSUE-007），按当前选区实时计算图标状态。 */
  useSyncExternalStore(
    subscribeInlineMarkState,
    getInlineMarkStateVersion,
    getInlineMarkStateVersion,
  );
  const view = readToolbarView();

  const hint = (kind: keyof typeof HINT_KEYS) => message.info(t(HINT_KEYS[kind]));

  /**
   * 开关打开时，格式提交后立即回预览（ISSUE-007）；这里给一条即时轻提示（同 key 覆盖，
   * 连续调字号不会叠成一列）。开关关着不提示：那条路径本来就不预览格式，不加噪音。
   */
  const previewEnabled = useSyncExternalStore(
    subscribeInlineFormatPreview,
    isInlineFormatPreviewEnabled,
    isInlineFormatPreviewEnabled,
  );
  const announce = (what: string) => {
    if (!previewEnabled) return;
    message.info({
      content: t("document.inlineFormat.appliedHint", { what }),
      key: "inline-format-applied",
    });
  };

  /**
   * 读这次点击要编辑哪一段：预览选区 → 实时选区 → 记忆选区 → 光标。没有目标才提示。
   *
   * 只有"连目标都没有"算硬失败：`typography.inline.noTarget`。空选区不算失败——链接
   * 需要它当插入点，其余由调用方自己决定要不要提示。
   */
  const readPicked = (): Picked | null => {
    // ISSUE-007：静态预览块里的选区优先（预览态没有文本域，旧路径只会报 noTarget）。
    const preview = getPreviewRichSelection();
    if (preview) {
      const text = preview.target.read().text;
      return {
        text,
        range: clampToText(text, preview.range),
        fromPreview: true,
        richTarget: preview.target,
      };
    }
    const target = getTarget?.() ?? null;
    if (!target) {
      // 预览块在、但没选中文字：不当成硬失败（noTarget）；交一个折叠选区给调用方，
      // requireSelection 会提示先选文字，链接也要求先选（预览里没有"光标处插入"）。
      const previewText = previewPlaceholderText();
      if (previewText !== null) {
        return {
          text: previewText,
          range: { start: previewText.length, end: previewText.length },
          fromPreview: true,
          richTarget: getActivePreviewField()?.target ?? null,
        };
      }
      hint("noTarget");
      return null;
    }
    const text = target.value;
    const rawStart = target.selectionStart ?? 0;
    const rawEnd = target.selectionEnd ?? rawStart;
    if (rawStart !== rawEnd) {
      return {
        text,
        range: clampToText(text, { start: rawStart, end: rawEnd }),
        richTarget: getRichTargetFor(target),
      };
    }
    const remembered = readRememberedRange?.() ?? null;
    if (remembered) {
      const range = clampToText(text, remembered);
      if (range.start !== range.end) return { text, range, richTarget: getRichTargetFor(target) };
    }
    // 真的没有选区：把光标位置交出去（链接用它当插入点，其余由这里拒绝）。
    const caret = Math.max(0, Math.min(rawStart, text.length));
    return { text, range: { start: caret, end: caret }, richTarget: getRichTargetFor(target) };
  };

  /** 加粗/字号/颜色/清除：必须有非空选区；没有就播一句"先选文字"。 */
  const requireSelection = (): Picked | null => {
    const picked = readPicked();
    if (!picked) return null;
    if (picked.range.start === picked.range.end) {
      hint("selectFirst");
      return null;
    }
    return picked;
  };

  /**
   * 规则层返回"未改动"（如按钮贴着已成对的标记）时不制造空历史点。
   * 返回是否真的改了（用它决定要不要弹即时提示）。
   */
  const commitIfChanged = (picked: { text: string }, edit: InlineEdit): boolean => {
    if (edit.text === picked.text) return false;
    onCommit(toCommit(edit));
    return true;
  };

  const applyStyle = (patch: InlineStylePatch) => {
    const picked = requireSelection();
    if (!picked) return;
    const override = picked.richTarget ?? null;
    // I-13：结构化字段先走 runs（落盘写 `rich.runs`）；没登记才退回标记串（兼容路径）。
    if (typeof patch.size === "number" && richToggleSize(picked.range, patch.size, override)) {
      announce(t("typography.inline.applied.size"));
      return;
    }
    if (typeof patch.color === "string" && richToggleColor(picked.range, patch.color, override)) {
      announce(t("typography.inline.applied.color"));
      return;
    }
    if (patch.size === null || patch.color === null) {
      const cleared = richClearAttribute(
        picked.range,
        {
          size: patch.size === null ? null : undefined,
          color: patch.color === null ? null : undefined,
        },
        override,
      );
      if (cleared) {
        announce(t("document.inlineFormat.clearedHint"));
        return;
      }
    }
    if (commitIfChanged(picked, applyStyleMark(picked.text, picked.range, patch))) {
      announce(
        patch.color ? t("typography.inline.applied.color") : t("typography.inline.applied.size"),
      );
    }
  };

  const applyBold = () => {
    const picked = requireSelection();
    if (!picked) return;
    if (richToggleBold(picked.range, picked.richTarget ?? null)) {
      announce(t("typography.inline.applied.bold"));
      return;
    }
    if (commitIfChanged(picked, toggleBoldMark(picked.text, picked.range))) {
      announce(t("typography.inline.applied.bold"));
    }
  };

  const applyColor = (color: { toHexString(): string }) => {
    const hex = inlineColorValue(color);
    if (hex) applyStyle({ color: hex });
  };

  const openLink = () => {
    // 链接允许空选区：URL 会被当成链接文字（insertLinkMark 的口径）。
    const picked = readPicked();
    if (!picked) return;
    if (picked.range.start === picked.range.end && picked.fromPreview) {
      // 预览块没有选区：链接只能套在选中的文字上（预览没有可插入 URL 的光标）。
      hint("selectFirst");
      return;
    }
    setUrl("");
    setLinkSnapshot({
      text: picked.text,
      range: picked.range,
      richTarget: picked.richTarget ?? null,
    });
  };

  const confirmLink = () => {
    if (!linkSnapshot) return;
    const edit = insertLinkMark(linkSnapshot.text, linkSnapshot.range, url);
    if (!edit) {
      hint("invalidUrl");
      return;
    }
    setLinkSnapshot(null);
    // I-13：结构化字段写成 `link` run（URL 不需要合法之外的任何加工）。
    if (richSetLink(linkSnapshot.range, url.trim(), linkSnapshot.richTarget ?? null)) {
      announce(t("typography.inline.applied.link"));
      return;
    }
    onCommit(toCommit(edit));
    announce(t("typography.inline.applied.link"));
  };

  /**
   * 字号菜单：常用档 + 「100%（清除）」+ 自定义。
   *
   * 100% 走"清除"而不是写 `size=1`：相对系数 1 与不写等价，但后者会在源串里留一段
   * 看不见的标记，用户再看到文本框会以为内容坏了。
   */
  const sizeItems: MenuProps["items"] = [
    ...INLINE_SIZE_STEPS.slice(0, 2).map((step) => ({
      key: String(step),
      label: `${Math.round(step * 100)}%`,
    })),
    { key: "clear", label: t("typography.inline.sizeClear") },
    ...INLINE_SIZE_STEPS.slice(2).map((step) => ({
      key: String(step),
      label: `${Math.round(step * 100)}%`,
    })),
    { type: "divider" as const },
    { key: "custom", label: t("typography.inline.sizeCustom") },
  ];

  const resetCustomSize = () => {
    customModeRef.current = false;
    setCustomMode(false);
    setCustomSize(null);
  };

  const onSizeMenuClick: MenuProps["onClick"] = ({ key }) => {
    if (key === "clear") {
      resetCustomSize();
      setSizeOpen(false);
      applyStyle({ size: null });
      return;
    }
    if (key === "custom") {
      // 同步写 ref：同一拍里 onOpenChange(false) 会来，必须让它看到"自定义模式已开"。
      customModeRef.current = true;
      setCustomMode(true);
      return;
    }
    resetCustomSize();
    setSizeOpen(false);
    applyStyle({ size: Number(key) });
  };

  const rootClass = `resume-typography-inline${className ? ` ${className}` : ""}`;
  return (
    <Space
      size={2}
      wrap
      className={rootClass}
      role="group"
      aria-label={t("typography.inline.groupAria")}
    >
      <MarkButton
        tooltip={view.bold.tooltip}
        ariaLabel={view.bold.ariaLabel}
        icon={<BoldOutlined />}
        onClick={applyBold}
        disabled={disabled}
        state={view.bold.state}
      />
      {/* R-11 / F22: inline font size and color. The mark wraps only the selection,
          it never restyles the rest of the paragraph. */}
      <Dropdown
        open={sizeOpen}
        trigger={["click"]}
        disabled={disabled}
        menu={{ items: sizeItems, onClick: onSizeMenuClick }}
        onOpenChange={(open, info) => {
          // 点「自定义字号」时菜单不该收起（自定义输入框就挂在菜单里）。
          // 用 ref 判断：同一拍里 setCustomMode 还没生效（ISSUE-008）。
          if (!open && customModeRef.current && info.source === "menu") return;
          if (!open) resetCustomSize();
          setSizeOpen(open);
        }}
        popupRender={(menu) => (
          <>
            {/* ISSUE-008：菜单项 mousedown 会夺走焦点并折叠选区；在菜单容器上拦住默认行为。
                自定义字号输入区放在这层**外**，保持可聚焦、可输入。 */}
            <div onMouseDown={(event) => event.preventDefault()}>{menu}</div>
            {customMode ? (
              <div style={{ display: "flex", gap: 6, padding: "6px 8px", alignItems: "center" }}>
                <InputNumber
                  size="small"
                  // 0.5–1.6 与后端 `resume_inline_style.MIN_SIZE / MAX_SIZE` 一致：
                  // 越界值后端按字面保留，纸面上会印出 `{@size=3}`，所以前端先夹住。
                  min={0.5}
                  max={1.6}
                  step={0.05}
                  precision={2}
                  autoFocus
                  value={customSize}
                  aria-label={t("typography.inline.sizeCustomAria")}
                  placeholder={String(CUSTOM_SIZE_HINT)}
                  onChange={(value) => setCustomSize(typeof value === "number" ? value : null)}
                />
                <Button
                  size="small"
                  type="primary"
                  disabled={customSize === null}
                  onClick={() => {
                    if (customSize === null) return;
                    const next = customSize;
                    resetCustomSize();
                    setSizeOpen(false);
                    applyStyle({ size: next });
                  }}
                >
                  {t("typography.inline.sizeApply")}
                </Button>
              </div>
            ) : null}
          </>
        )}
      >
        <span>
          <MarkButton
            tooltip={view.size.tooltip}
            ariaLabel={view.size.ariaLabel}
            icon={<FontSizeOutlined />}
            disabled={disabled}
            state={view.size.state}
          >
            {view.size.badge ? (
              <span className="rf-inline-mark-size-badge" aria-hidden="true">
                {view.size.badge}
              </span>
            ) : null}
          </MarkButton>
        </span>
      </Dropdown>
      <InlineMarkColorControl
        view={view.color}
        disabled={disabled}
        onChange={applyColor}
        onClear={() => applyStyle({ color: null })}
      />
      <Popover
        open={linkSnapshot !== null}
        trigger="click"
        placement="bottomLeft"
        title={t("typography.inline.linkTitle")}
        content={
          <Space orientation="vertical" size={6} style={{ width: 240 }}>
            <Input
              size="small"
              // 打开即落焦点：用户点图标后直接敲地址，回车就插入。
              autoFocus
              value={url}
              placeholder={t("typography.inline.linkPlaceholder")}
              aria-label={t("typography.inline.linkPlaceholder")}
              onChange={(event) => setUrl(event.target.value)}
              onPressEnter={confirmLink}
            />
            <Space size={6}>
              <Button size="small" type="primary" onClick={confirmLink}>
                {t("typography.inline.linkApply")}
              </Button>
              <Button size="small" onClick={() => setLinkSnapshot(null)}>
                {t("typography.inline.linkCancel")}
              </Button>
            </Space>
          </Space>
        }
      >
        <span>
          <MarkButton
            tooltip={view.link.tooltip}
            ariaLabel={view.link.ariaLabel}
            icon={<LinkOutlined />}
            onClick={openLink}
            disabled={disabled}
            state={view.link.state}
          />
        </span>
      </Popover>
    </Space>
  );
}
