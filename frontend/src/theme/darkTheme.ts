// SPDX-License-Identifier: Apache-2.0
/**
 * 深色主题（A2）：与 `appTheme.ts` 并列的第二套 `ThemeConfig`。
 *
 * 为什么必须是**独立的 ThemeConfig**，而不是"浅色 token + darkAlgorithm"：
 * antd 的 `token` 覆盖发生在算法之后——此前 `ThemeProvider` 把 `appTheme.token`
 * （`colorText: #223047`、`colorTextHeading: #16365c`、`colorLink: #0958d9`）
 * 盖在 `darkAlgorithm` 的结果上，深色下正文对比度只有 1.3:1，标题几乎不可见。
 * 深色需要的是"另一套 token 值"，不是一个滤镜。
 *
 * 与浅色的契约：
 *  - 几何（圆角、控件高度、字号、行高、动效时长）与浅色完全一致，只换颜色；
 *  - `zIndexPopupBase` 必须与浅色同值（`layer.popupBase`），否则弹层与投投族的
 *    层级梯度会整体错位（见 `tokens.ts` 的长注释）；
 *  - 其余颜色交给 `darkAlgorithm` 派生，**不再写死** `#232833` 这类旧值。
 *
 * CSS 侧（`dark-tokens.css`）与这里共享同一组表面色，改色时两边一起改。
 */
import { theme as antdTheme, type ThemeConfig } from "antd";
import { layer } from "./tokens";

/**
 * 深色表面阶梯（四档）与文字三档。
 *
 * 旧版深色只有两档表面（`#1b1f27` / `#15181e`），卡片、页头、侧栏几乎同色，
 * 视觉上"糊成一块"。这版补齐"页面底 < 次级面 < 卡片面 < 浮起面"的层次。
 */
export const darkPalette = {
  /** 页面底：layout / body。 */
  page: "#14171c",
  /** 卡片面：Card / Table / Modal 容器。 */
  surface: "#1a1e24",
  /** 次级面：侧栏、页头、表头、页脚。 */
  surfaceAlt: "#15181d",
  /** 浮起面：下拉、Tooltip、Popover。 */
  surfaceElevated: "#22272f",
  /** 外壳（页头/侧栏）专用底色：比次级面再深一点点，压住边界。 */
  shell: "#171a20",
  /** 正文。 */
  textBody: "#e8ecf2",
  /** 次级文字（说明、发布时间）。 */
  textSecondary: "#aab5c4",
  /** 三级文字（caption、占位符）。 */
  textTertiary: "#909bab",
  /** 品牌文字（标题、品牌强调）。 */
  brandText: "#9dc3ef",
  /** 主按钮底（承载白字，5.2:1）。 */
  primary: "#2f6fb3",
  /** 链接。 */
  link: "#8fc0f0",
  /** 常规边框。 */
  border: "#2a2f37",
  /** 更浅的边框/分隔线。 */
  borderSubtle: "#262b33",
  /** 选中项底色（Menu / Select）：比卡片面亮一档的蓝灰。 */
  selectedBg: "#1e2836",
  /** 选中项文字。 */
  selectedText: "#a9cdf3",
  /** 表头底色。 */
  tableHeaderBg: "#20252c",
  /** 表头文字。 */
  tableHeaderText: "#cfd8e6",
  /** 表格行悬停底色。 */
  rowHoverBg: "#1f2833",
  /** 浮层（Tooltip）底色。 */
  spotlight: "#2a2f37",
  /** 收藏星标：亮琥珀，深底上才看得见。 */
  favorite: "#f0c04a",
} as const;

export const darkTheme: ThemeConfig = {
  // 深色必须从算法出发：`colorBgElevated`、`colorFillAlter`、Tag/Alert 的语义底
  // 都由它派生。手写覆盖只补算法算不出"本产品想要的层次"的那几档。
  algorithm: antdTheme.darkAlgorithm,
  token: {
    colorPrimary: darkPalette.primary,
    colorLink: darkPalette.link,
    colorText: darkPalette.textBody,
    colorTextBase: darkPalette.textBody,
    colorTextHeading: darkPalette.brandText,
    colorTextDescription: darkPalette.textSecondary,
    colorTextSecondary: darkPalette.textSecondary,
    colorTextTertiary: darkPalette.textTertiary,
    colorTextPlaceholder: darkPalette.textTertiary,
    colorBorderSecondary: darkPalette.border,
    // 表面阶梯：页面底 / 卡片面 / 浮起面。三个都显式给，才能保证 Card、Table、
    // Modal 容器、下拉、Tooltip 落在不同的亮度上。
    colorBgLayout: darkPalette.page,
    colorBgContainer: darkPalette.surface,
    colorBgElevated: darkPalette.surfaceElevated,
    colorBgSpotlight: darkPalette.surfaceElevated,
    // 与浅色同一处修复（见 appTheme.ts 的 controlItemBgActive 注释）：Dropdown 的
    // 选中项不吃 Menu 的组件 token，深色下会由算法算出一块与浮起面同色的灰，
    // 看不出选中。给它选中项那一档蓝灰。
    controlItemBgActive: darkPalette.selectedBg,
    controlItemBgActiveHover: darkPalette.selectedBg,
    // 几何：与浅色逐项一致（只换颜色，不改排版）。
    borderRadius: 8,
    controlHeight: 40,
    fontSize: 14,
    lineHeight: 1.6,
    motionDurationFast: "0.15s",
    motionDurationMid: "0.18s",
    motionDurationSlow: "0.2s",
    motionEaseInOut: "ease-in-out",
    // 层级基准必须与浅色同值：投投族（3400+）依赖这个基准来压住容器链。
    zIndexPopupBase: layer.popupBase,
  },
  components: {
    Card: { headerFontSize: 16, headerHeight: 56, borderRadiusLG: 16 },
    Table: {
      headerBg: darkPalette.tableHeaderBg,
      headerColor: darkPalette.tableHeaderText,
      rowHoverBg: darkPalette.rowHoverBg,
      borderColor: darkPalette.border,
      // 与 `dark-tokens.css` 的 `--rf-brand-tint: #1e2836` 同值：原先那条 `!important`
      // 在深色下就是这个色，迁到 token 后视觉不变，但从此由 token 表达。
      rowSelectedBg: darkPalette.selectedBg,
      rowSelectedHoverBg: darkPalette.selectedBg,
    },
    Menu: {
      itemSelectedBg: darkPalette.selectedBg,
      itemSelectedColor: darkPalette.selectedText,
      // 尺寸三项与浅色同样留在 CSS（理由见 appTheme.ts 的 Menu 注释：组件级 token 会
      // 连带改掉下拉菜单与移动端抽屉的菜单项高度）。
      activeBarBorderWidth: 0,
    },
    // 与浅色同一处修复（见 appTheme.ts 注释）：antd 默认取 controlItemBgActive，
    // 在深色下会算成一块与表单反差刺眼的灰，这里显式给"蓝灰底 + 浅蓝字"。
    Select: {
      optionSelectedBg: darkPalette.selectedBg,
      optionSelectedColor: darkPalette.selectedText,
    },
    /**
     * 弹窗三段。注意标题条/页脚用的是**卡片面**（`surface`）而不是次级面（`surfaceAlt`）：
     * `dark-tokens.css` 里记着用户 2026-10-20 的截图反馈——更暗的 surface-alt 会在深色下
     * 变成两条"黑条"，看起来像渲染残留。token 必须与那条 CSS 同源，否则哪天删掉 CSS
     * 覆写就会把这个已修的 bug 放回来。
     *
     * 只写 `Modal.ComponentToken` 公开的键（antd 6.6.5 只有 6 个）；内边距 / 分隔线
     * 仍在 `styles/modules.css`，因为那些键只存在于 `prepareComponentToken` 的内部返回类型。
     */
    // Modal 段刻意留空：理由同 appTheme.ts —— antd 6 非 wireframe 下 headerBg /
    // footerBg 默认 transparent，上色会让每个弹窗多出两条色带；深色下 headerBg 若取
    // surface 又会与 contentBg 同色，色带变成"两条无意义的暗条"。弹窗容器的滚动布局
    // 仍由 styles/modules.css 的 max-height/flex 承担（那几个属性 antd 不声明，能生效）。
    Tooltip: { colorBgSpotlight: darkPalette.spotlight },
  },
};
