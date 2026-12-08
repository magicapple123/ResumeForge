// SPDX-License-Identifier: Apache-2.0
/**
 * 快捷键动作注册表（R5）。
 *
 * 这张表是所有快捷键相关代码的唯一事实源：keymap 的匹配、设置页的表格、localStorage
 * 的校验都从它取「有哪些动作、默认组合是什么、作用域在哪」。
 *
 * 新增动作的前提是**有真实落点**：先在一个页面或组件里用 `useShortcut(id, handler)`
 * 注册好行为，再回这里登记。快捷键表里出现"按了没反应"的条目，比少一条更糟——
 * 用户会以为是应用坏了。
 */
import type { MessageKey } from "../../i18n";
import { SHELL_GESTURE_LABEL_KEYS } from "../shell/shellGestureMessages";
import { hasSelectedText } from "../tou-tou/touTouSelection";

/**
 * 当前是否在助手页（整页或投投浮窗所在的路由）。
 *
 * 台账 #33 把 `Cmd/Ctrl+K` 定给助手输入框，而全站搜索（W15）也用这一组——
 * 两处都注册时全局搜索先命中（它监听在 window 捕获阶段），助手那条永远收不到。
 * 取舍：**助手页内让位给输入框**（用户此刻就在对话里），其余页面仍是全站搜索。
 * 只判 pathname，不做路由订阅：这个判断每次按键时读一次最新值。
 */
export function isAssistantRoute(path?: string): boolean {
  const current = path ?? (typeof window === "undefined" ? "" : window.location.pathname);
  return current === "/assistant" || current.startsWith("/assistant/");
}

/** 动作的作用域：只用于设置页展示与代码阅读，拦截判断由"有没有注册 handler"决定。 */
export type ShortcutScope = "form" | "page" | "global" | "jobs";

/** 动作 id（也是 localStorage 里的键）。新增动作必须同时有真实落点（见文件头）。 */
export type ShortcutActionId =
  | "undo"
  | "redo"
  | "save"
  | "search"
  | "selectionPanel"
  | "assistant"
  | "newJob"
  | "toggleTheme"
  | "openSettings"
  | "openSkills"
  | "exportPdf"
  | "newResume"
  | "switchDataset"
  | "prevPage"
  | "nextPage"
  | "focusAssistant"
  | "commandPalette"
  | "refreshView"
  | "goHome"
  | "showHints"
  | "openMail"
  | "openJobs"
  | "openTracker"
  | "toggleSider";

export interface ShortcutAction {
  id: ShortcutActionId;
  /** 设置页展示名（语言包 key）；显示时走 `t(action.labelKey)`。 */
  labelKey: MessageKey;
  /** 默认组合（`mod` 在 macOS 上是 Command，其它平台是 Ctrl）。 */
  defaultKeys: string[];
  scope: ShortcutScope;
  /** Only eligible while its runtime context is present. */
  when?: () => boolean;
  /**
   * 复用同一个组合键时的**上下文说明**（显示在设置页键位旁）。
   *
   * 没有 `sharedKeyGroup` 的动作不要填：单独一条键位不需要解释"什么时候生效"，
   * 多一行字只会把表格撑高。
   */
  conditionKey?: MessageKey;
  /**
   * 互斥复用组（例如 `"mod+k"`）：同组的动作共用组合键、按 `when` 二选一，
   * 彼此**不判冲突**（见 `matchShortcut.findConflict`）。
   *
   * 这只是把"哪几条动作互斥"登记成数据，业务事实仍由各自的 `when` 保证。
   */
  sharedKeyGroup?: string;
}

/** 作用域显示名（协议值是 `ShortcutScope`，这里的值只是语言包 key）。 */
export const SCOPE_LABEL_KEYS: Record<ShortcutScope, MessageKey> = {
  form: "shortcutSettings.scope.form",
  page: "shortcutSettings.scope.page",
  global: "shortcutSettings.scope.global",
  jobs: "shortcutSettings.scope.jobs",
};

export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  { id: "undo", labelKey: "shortcutSettings.action.undo", defaultKeys: ["mod+z"], scope: "form" },
  {
    id: "redo",
    labelKey: "shortcutSettings.action.redo",
    defaultKeys: ["mod+shift+z", "mod+y"],
    scope: "form",
  },
  { id: "save", labelKey: "shortcutSettings.action.save", defaultKeys: ["mod+s"], scope: "page" },
  {
    id: "search",
    labelKey: "shortcutSettings.action.search",
    defaultKeys: ["mod+k"],
    scope: "global",
    // 助手页让位（见 `isAssistantRoute` 的说明）：那里 ⌘K 归输入框。
    when: () => !hasSelectedText() && !isAssistantRoute(),
    // 与 `selectionPanel` 共用 `mod+k`：两条的 `when` 互斥（有选中 / 没选中），
    // 所以这一对**不是**重复绑定，`sharedKeyGroup` 让冲突检测放行同组动作。
    sharedKeyGroup: "mod+k",
    conditionKey: "shortcutSettings.condition.noSelection",
  },
  {
    id: "selectionPanel",
    labelKey: "touTou.panel.title",
    defaultKeys: ["mod+k"],
    scope: "global",
    when: () => hasSelectedText(),
    sharedKeyGroup: "mod+k",
    conditionKey: "shortcutSettings.condition.selection",
  },
  {
    id: "assistant",
    labelKey: "shortcutSettings.action.assistant",
    defaultKeys: ["mod+j"],
    scope: "global",
  },
  {
    id: "newJob",
    labelKey: "shortcutSettings.action.newJob",
    defaultKeys: ["mod+alt+n"],
    scope: "jobs",
  },
  // 下面四个是 R8 新增的"全局动作"：都在 `GlobalShortcuts` / 预览组件里有真实落点，
  // 不是只占一行表（按了没反应的快捷键比没有更糟）。
  {
    id: "toggleTheme",
    labelKey: "shortcutSettings.action.toggleTheme",
    defaultKeys: ["mod+alt+d"],
    scope: "global",
  },
  {
    id: "openSettings",
    labelKey: "shortcutSettings.action.openSettings",
    defaultKeys: ["mod+alt+s"],
    scope: "global",
  },
  {
    id: "openSkills",
    labelKey: "shortcutSettings.action.openSkills",
    defaultKeys: ["mod+alt+k"],
    scope: "global",
  },
  {
    id: "exportPdf",
    labelKey: "shortcutSettings.action.exportPdf",
    defaultKeys: ["mod+shift+e"],
    scope: "page",
  },
  // R8 第二批：落点分别是简历中心、页头数据集菜单、当前列表分页、求职助手。
  {
    id: "newResume",
    labelKey: "shortcutSettings.action.newResume",
    defaultKeys: ["mod+shift+n"],
    scope: "page",
  },
  {
    id: "switchDataset",
    labelKey: "shortcutSettings.action.switchDataset",
    defaultKeys: ["mod+shift+d"],
    scope: "global",
  },
  {
    id: "prevPage",
    labelKey: "shortcutSettings.action.prevPage",
    defaultKeys: ["mod+["],
    scope: "page",
  },
  {
    id: "nextPage",
    labelKey: "shortcutSettings.action.nextPage",
    defaultKeys: ["mod+]"],
    scope: "page",
  },
  {
    id: "focusAssistant",
    labelKey: "shortcutSettings.action.focusAssistant",
    defaultKeys: ["mod+/"],
    scope: "global",
  },
  // W15/D13 命令面板（制作台内）。mod+k 已被全站搜索占用（既有用户习惯与测试），
  // 命令面板采用 VSCode 同款 mod+shift+p；两个动作都能在设置页改键。
  {
    id: "commandPalette",
    // 动作名走语言包；这条以前挂着 i18n-ok 豁免，本项目已迁移。
    labelKey: "shortcutSettings.action.commandPalette",
    defaultKeys: ["mod+shift+p"],
    scope: "page",
  },
  // P5-3（13-3/13-4）：品牌图标手势的键盘兜底。遮罩、弹层、抽屉打开时图标被挡住，
  // 双击/三击完全不可达，所以这两个组合必须有真实落点（`features/shell/useBrandMarkGesture.ts`
  // 里用 `useShortcut` 注册）。文案在 `messages/*.shellGestures.ts` 自己的命名空间里，
  // 由 `features/shell/shellGestureMessages.ts` 登记（不改聚合表）。
  {
    id: "refreshView",
    labelKey: SHELL_GESTURE_LABEL_KEYS.refreshView,
    defaultKeys: ["alt+r"],
    scope: "global",
  },
  {
    id: "goHome",
    labelKey: SHELL_GESTURE_LABEL_KEYS.goHome,
    defaultKeys: ["alt+home"],
    scope: "global",
  },
  {
    // I-18：提示模式的开关（不是"打开帮助页"）。按住 alt+h 进入后所有 `ⓘ` 展开，
    // 再按一次退出——所以它的落点是 `help-mode` 那个全局单例，不需要页面配合。
    id: "showHints",
    labelKey: "shortcutSettings.action.showHints",
    defaultKeys: ["alt+h"],
    scope: "global",
  },
  // 条目 16：全局导航 + 侧栏折叠。前三个的落点在 `features/shell/GlobalShortcuts.tsx`；
  // `toggleSider` 必须注册在 `AppShell`（`useSiderCollapse` 是组件局部 state，换个组件
  // 注册只会拿到第二份 state，按下去侧栏不会动）。
  //
  // 追加在表尾是刻意的：这张表的顺序就是 `findBindingActionId` 的匹配顺序，
  // 插进中间会改变已有组合键的命中优先级（`mod+b` 等与既有动作无重叠，追加最安全）。
  {
    id: "openMail",
    labelKey: "shortcutSettings.action.openMail",
    defaultKeys: ["mod+alt+m"],
    scope: "global",
  },
  {
    id: "openJobs",
    labelKey: "shortcutSettings.action.openJobs",
    defaultKeys: ["mod+alt+j"],
    scope: "global",
  },
  {
    id: "openTracker",
    labelKey: "shortcutSettings.action.openTracker",
    defaultKeys: ["mod+alt+g"],
    scope: "global",
  },
  {
    id: "toggleSider",
    labelKey: "shortcutSettings.action.toggleSider",
    defaultKeys: ["mod+b"],
    scope: "global",
  },
];

export const SHORTCUT_ACTION_IDS: readonly ShortcutActionId[] = SHORTCUT_ACTIONS.map(
  (action) => action.id,
);

/** localStorage 里只认这些 id；其它键一律丢弃（旧版本残留、手改坏的数据都走这条路）。 */
export function isShortcutActionId(value: string): value is ShortcutActionId {
  return SHORTCUT_ACTION_IDS.includes(value as ShortcutActionId);
}

export function findShortcutAction(id: string): ShortcutAction | undefined {
  return SHORTCUT_ACTIONS.find((action) => action.id === id);
}

/** 每个动作各自一份默认组合的**副本**，避免调用方原地改到常量。 */
export function defaultShortcutBindings(): Record<ShortcutActionId, string[]> {
  const bindings = {} as Record<ShortcutActionId, string[]>;
  for (const action of SHORTCUT_ACTIONS) {
    bindings[action.id] = [...action.defaultKeys];
  }
  return bindings;
}
