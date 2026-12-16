// SPDX-License-Identifier: Apache-2.0
/**
 * 照片大小控件：40–240%，步进 2%，读数写百分比。
 *
 * ## #7：读写绝对尺寸，读数仍是「经典基准百分比」
 *
 * 底层写 `format_config.photo_width_em / photo_height_em`（绝对 em，HTML 走
 * `--photo-w-em / --photo-h-em`，PDF/Word 由 `resolve_layout` 直接当 ratio 用），
 * 所以切模板实际尺寸不变。读数仍写百分比，但 100% 固定 = 经典模板 6.3×8.0em；
 * 未设过时由父组件按当前模板默认宽折算成%展示（如 scholar ≈79%），来源提示「跟随模板」。
 *
 * ## 为什么读数写 `115%` 而不是 `1.15x`
 *
 * 用户想的是"照片多大"，不是"系数多少"。UI 层因此全程用**整数百分比**，提交前按模板
 * 宽高比换算出宽高 em。
 *
 * ## 为什么不设"过大警告"
 *
 * `2.4×` 时经典模板的照片约 56×71mm，页头由溢出提示兜底。写死一条警告只会变成噪音，而
 * "装不下就报溢出"这条既有口径已经兜住了真正的后果（§6.1：参数即呈现，不自动缩照片）。
 */
import { MinusOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Slider, Space, Tooltip, Typography } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import {
  ABSOLUTE_SIZE_BOUNDS,
  CLASSIC_BASE_EM,
  clampAbsoluteSize,
} from "../../../utils/resumeAbsoluteSize";
import { photoSizeProbeCss } from "../../../utils/resumeFormatProbe";
import ParamResetButton from "./ParamResetButton";
import "./resume-measure-photo.css";

/**
 * 提交防抖（毫秒）。与页边距 / 行距同值：一次提交就要后端重渲染一次。
 *
 * #7：照片尺寸是**绝对 em**（`--photo-w-em` / `--photo-h-em`），探针按当前模板宽高比
 * 换算两个变量，拖动中与松手后是同一套几何。
 */
const COMMIT_DEBOUNCE_MS = 120;

/** 滑杆的百分比区间与步长（经典基准 6.3em = 100%）：40%–240%。 */
const MIN_PERCENT = Math.round(
  (ABSOLUTE_SIZE_BOUNDS.photo_width_em[0] / CLASSIC_BASE_EM.photoWidth) * 100,
);
const MAX_PERCENT = Math.round(
  (ABSOLUTE_SIZE_BOUNDS.photo_width_em[1] / CLASSIC_BASE_EM.photoWidth) * 100,
);
const PERCENT_STEP = 2;

interface Props {
  /** 当前照片大小（整数百分比，40–240）。 */
  value: number;
  /** 用户是否设过覆盖：没设过时显示来源标签。 */
  customized: boolean;
  /**
   * 这份简历是否有照片。`false` 时滑杆禁用并写清原因；`undefined`（生成前配置阶段拿不到
   * 内容）**不禁用**——只是没有即时预览，滑块仍然可用。
   */
  hasPhoto?: boolean;
  disabled?: boolean;
  /** 没设过覆盖时显示的来源标签：随模板。 */
  defaultHint?: string;
  /** 「恢复到打开时的值」：`visible` 为真时占用来来源胶囊那一格。 */
  restore?: { visible: boolean; onReset: () => void };
  /** 传百分比 = 写入覆盖；传 `null` = 删掉覆盖（回到 100% 随模板）。 */
  onChange: (percent: number | null) => void;
  /** 拖动中的即时反馈：`:root { --photo-w-em: …; --photo-h-em: …; }`。空串 = 清掉探针。 */
  onProbe?: (css: string) => void;
  /**
   * 当前模板的默认照片框 高/宽 比（如 classic 8/6.3、scholar 1）：拖动时按它把宽度换算成
   * 高度（与后端 `withPhotoPercent` 同一规则）。不传时按经典比例兜底。
   */
  aspectRatio?: number;
  /**
   * WF-13：「边框与位置」按钮。传了就并进这一格，占第二行（左内边距对齐滑杆起点），
   * 于是左栏只出现一个「照片」标签；不传时这一格与旧版完全一致。
   */
  frameSlot?: ReactNode;
}

export default function PhotoScaleControl({
  value,
  customized,
  hasPhoto,
  disabled = false,
  defaultHint,
  restore,
  onChange,
  onProbe,
  frameSlot,
  aspectRatio = CLASSIC_BASE_EM.photoHeight / CLASSIC_BASE_EM.photoWidth,
}: Props) {
  useLocale();
  const [dragging, setDragging] = useState<number | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 没有照片时系数是**惰性**的（PDF/Word 连页头空间都不预留，见设计 §6.3）：
  // 所以"拖不动"不是功能缺失，而是"这一项对这份简历没有意义"。
  const noPhoto = hasPhoto === false;
  const locked = disabled || noPhoto;

  // 父组件确认了新值之后交回权威值，避免滑块停在中间态。
  const signature = `${value}:${customized}`;
  const [prevSignature, setPrevSignature] = useState(signature);
  if (prevSignature !== signature) {
    setPrevSignature(signature);
    setDragging(null);
  }

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  /**
   * 夹进滑杆区间（40–240）并取整到百分比。
   *
   * 读数以经典模板基准 6.3em 为 100%：同一读数在任何模板下对应同一绝对宽度。
   */
  const normalize = (value: number): number => {
    if (!Number.isFinite(value)) return 100;
    return Math.round(Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, value)));
  };

  const shown = normalize(dragging ?? value);

  const commit = (next: number) => {
    if (noPhoto) return;
    const rounded = normalize(next);
    setDragging(rounded);
    // 即时反馈先于提交：探针写的就是后端 `format_css` 会写的那对 `:root` 变量。
    const widthEm = clampAbsoluteSize(
      "photo_width_em",
      (CLASSIC_BASE_EM.photoWidth * rounded) / 100,
    );
    const heightEm = clampAbsoluteSize("photo_height_em", widthEm * aspectRatio);
    onProbe?.(photoSizeProbeCss(widthEm, heightEm));
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onChange(rounded);
    }, COMMIT_DEBOUNCE_MS);
  };

  const reset = () => {
    if (!customized) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDragging(null);
    onProbe?.("");
    // 删键而不是写回 100：存储里"没调过"只有一种形态，以后模板改默认策略时才会跟着变。
    onChange(null);
  };

  return (
    // WF-13：标签 / 控件 / 尾部是这一格的**直接子级**（不再是 Space 的三段）。
    // 制作台参数栏（`styles/resume-workbench-controls.css`）原本就是按
    // 「直接子级三段 = 三列 grid」对齐滑杆的；合并后要保持同一条竖线，
    // 这一层必须继续暴露这三段（见 resume-measure-photo.css 的三列覆盖）。
    <div className="resume-measure-photo">
      {/* 双击标题恢复默认（与行距 / 页边距 / 字号同一套交互）。
          提示走 Tooltip 而不是原生 title：后者只对鼠标可见，键盘 / 读屏用户拿不到
          "这里可双击"这条唯一可发现性信息。 */}
      <Tooltip title={t("resume.photo.scale.resetTooltip")}>
        <span
          className="resume-measure-label"
          role="button"
          tabIndex={0}
          aria-label={t("resume.photo.scale.resetLabel")}
          onDoubleClick={reset}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            reset();
          }}
        >
          {t("resume.photo.scale.label")}
        </span>
      </Tooltip>
      <Space size={2} align="center">
        <Button
          size="small"
          type="text"
          icon={<MinusOutlined />}
          aria-label={t("resume.photo.scale.decrease")}
          disabled={locked || shown <= MIN_PERCENT}
          onClick={() => commit(shown - PERCENT_STEP)}
        />
        <Slider
          className="resume-photo-scale-slider"
          min={MIN_PERCENT}
          max={MAX_PERCENT}
          step={PERCENT_STEP}
          value={shown}
          disabled={locked}
          aria-label={t("resume.photo.scale.sliderLabel")}
          ariaLabelForHandle={t("resume.photo.scale.sliderLabel")}
          tooltip={{ formatter: (value) => (value == null ? "" : `${Math.round(value)}%`) }}
          // 宽度可收缩：`flex-basis` 70px 是"舒服的宽度"，但下限必须是 0——滑杆写死
          // `minWidth: 56` 时，内联样式优先级高于任何 CSS 规则，制作台左栏（三列 grid）
          // 在 360–380px 时这一行会横向溢出 10px，把「+」画到读数胶囊底下。
          // 弹窗里这条下限本来也走不到：那里的滑杆宽度由 `.is-stacked .ant-slider`
          // 的 `width: 200px` 决定（200 > 56），压缩只在侧栏这类窄宿主里发生。
          style={{ flex: "1 1 70px", minWidth: 0, margin: "0 2px" }}
          onChange={commit}
        />
        <Button
          size="small"
          type="text"
          icon={<PlusOutlined />}
          aria-label={t("resume.photo.scale.increase")}
          disabled={locked || shown >= MAX_PERCENT}
          onClick={() => commit(shown + PERCENT_STEP)}
        />
      </Space>
      {/* 读数仍显示（`100%`）：禁用态下"这一项现在是多少"依然是有用的信息。 */}
      <span className="resume-measure-tail">
        <Typography.Text type="secondary" className="resume-measure-value">
          {shown}%
        </Typography.Text>
        {/* 没有照片时这个位置写原因，而不是留空：滑杆灰着又没有任何解释，用户会以为
              控件坏了。位置始终占着，读数才不会左右跳。 */}
        <span className={`resume-measure-source${customized && !noPhoto ? " is-empty" : ""}`}>
          {noPhoto ? (
            t("resume.photo.scale.noPhoto")
          ) : restore?.visible ? (
            // 改过之后这一格由 ↺ 接管（与行距/页边距同一处入口）。
            <ParamResetButton label={t("resume.photo.scale.label")} onReset={restore.onReset} />
          ) : customized ? (
            ""
          ) : (
            (defaultHint ?? t("resume.photo.scale.hintTemplate"))
          )}
        </span>
      </span>
      {frameSlot ? <div className="resume-measure-photo-slot">{frameSlot}</div> : null}
    </div>
  );
}
