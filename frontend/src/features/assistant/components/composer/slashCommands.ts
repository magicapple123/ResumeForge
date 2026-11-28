// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板的纯逻辑（台账 #26）：触发检测、过滤、token 剔除、键盘游标。
 *
 * 这一层不碰 React、不碰 DOM，所以 `slashCommands.test.ts` 能用"构造出来的字符串"
 * 把每条规则钉死。界面在 `SlashMenu.tsx`，状态机在 `useSlashCommands.ts`。
 *
 * ## 为什么命令名是中文、别名是英文 slug
 *
 * 界面语言是中文时 `/新对话` 读得懂；但用户从 Claude Code 带来的肌肉记忆是 `/clear`
 * `/new`。所以每条命令同时接受一个英文别名，命中的是**同一条**命令
 * （`SLASH_COMMANDS` 里 alias 与 label 一一对应，不做两套定义）。
 *
 * ## token 与状态解耦（有意为之）
 *
 * 从面板里选技能会插入 `/技能名 ` 这个 token，但**技能是否生效只看 `selectedSkillIds`**。
 * 用户事后把 token 文字删掉，技能仍然生效——反过来也一样，token 只是给人看的提示。
 * 因此 token 的剔除规则必须是"只剔我们自己插进去的那个名字"（见 `rememberSlashToken`），
 * 不能让用户正文里手打的 `/` 被误伤。
 */

import type { AssistantSkill } from "../../../../types";
import type { MessageKey } from "../../../../i18n";
import { REASONING_EFFORT_OPTIONS, type ReasoningEffort } from "../../../../types/assistant";

/** 面板里可执行的七个内置动作（顺序即展示顺序）。 */
export type SlashCommandId =
  | "new"
  | "clear"
  | "web"
  | "think"
  | "permission"
  | "persona"
  | "skills";

export interface SlashCommandDef {
  id: SlashCommandId;
  /** 显示名（`/` 之后那段），走语言包。 */
  labelKey: MessageKey;
  /** 英文别名（不带 `/`）：`/new` 与 `/新对话` 是同一条命令。 */
  alias: string;
  /** 一句话说明（面板第二行）。 */
  descKey: MessageKey;
}

/**
 * 命令表。**不放在语言包里**是刻意的：语言包是"文案 → 译文"的字典，
 * 而这里是一张"有哪些命令"的清单，顺序与 id 是协议的一部分。
 */
export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  {
    id: "new",
    labelKey: "assistantComposer.slash.command.new",
    alias: "new",
    descKey: "assistantComposer.slash.command.new.hint",
  },
  {
    id: "clear",
    labelKey: "assistantComposer.slash.command.clear",
    alias: "clear",
    descKey: "assistantComposer.slash.command.clear.hint",
  },
  {
    id: "web",
    labelKey: "assistantComposer.slash.command.web",
    alias: "web",
    descKey: "assistantComposer.slash.command.web.hint",
  },
  {
    id: "think",
    labelKey: "assistantComposer.slash.command.think",
    alias: "think",
    descKey: "assistantComposer.slash.command.think.hint",
  },
  {
    id: "permission",
    labelKey: "assistantComposer.slash.command.permission",
    alias: "permission",
    descKey: "assistantComposer.slash.command.permission.hint",
  },
  {
    id: "persona",
    labelKey: "assistantComposer.slash.command.persona",
    alias: "persona",
    descKey: "assistantComposer.slash.command.persona.hint",
  },
  {
    id: "skills",
    labelKey: "assistantComposer.slash.command.skills",
    alias: "skills",
    descKey: "assistantComposer.slash.command.skills.hint",
  },
];

/** 光标处命中的 `/` 触发点：`start` 是那个 `/` 的下标。 */
export interface SlashQuery {
  start: number;
  query: string;
}

/**
 * 判断光标前是否正在打一条 `/` 命令。
 *
 * 三条判据（缺一条都会误弹）：
 * 1. `/` 必须在**行首或空白之后**——`https://a/b` 与 `a/b` 里的斜杠不是命令入口；
 * 2. 从那个 `/` 到光标之间不能有空白（继续输入即过滤，打空格就退出命令态）；
 * 3. 中间不能再出现第二个 `/`（`/a/b` 视为普通正文）。
 */
export function slashQueryAt(text: string, caret: number): SlashQuery | null {
  if (!Number.isFinite(caret) || caret < 0 || caret > text.length) return null;
  const before = text.slice(0, caret);
  const match = /(^|\s)\/([^\s/]*)$/.exec(before);
  if (match === null) return null;
  const query = match[2];
  return { start: caret - query.length - 1, query };
}

/** 一条面板候选：命令与技能共用同一套键盘游标。 */
export interface SlashItemCommand {
  kind: "command";
  /** 稳定 key（React list key 与 aria-id 都用它）。 */
  key: string;
  id: SlashCommandId;
  label: string;
  description: string;
}

export interface SlashItemSkill {
  kind: "skill";
  key: string;
  skill: AssistantSkill;
  label: string;
  description: string;
  /** 已在本条消息上启用（面板右侧显示勾号，选中即取消）。 */
  selected: boolean;
}

export type SlashItem = SlashItemCommand | SlashItemSkill;

/** 大小写不敏感的子串匹配；`query` 为空时全部命中（输入 `/` 就看全量）。 */
export function matchesQuery(query: string, ...fields: readonly string[]): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return fields.some((field) => field.toLowerCase().includes(needle));
}

/**
 * 组装面板候选：命令在前、技能在后（与 Claude Code / Cursor 的两段一致）。
 *
 * `translate` 由调用方传入（`t`），这样本模块保持纯函数、可单测；
 * 技能按 `name` 排序，保证同一份技能库每次渲染顺序一致。
 */
export function buildSlashItems(options: {
  query: string;
  translate: (key: MessageKey) => string;
  skills: readonly AssistantSkill[];
  selectedSkillIds: ReadonlySet<number>;
}): SlashItem[] {
  const { query, translate, skills, selectedSkillIds } = options;
  const items: SlashItem[] = [];
  for (const command of SLASH_COMMANDS) {
    const label = translate(command.labelKey);
    // 中文名与英文别名都参与匹配：`/n` 能命中 `/new`，`/新` 能命中 `/新对话`。
    if (!matchesQuery(query, label, command.alias)) continue;
    items.push({
      kind: "command",
      key: `command:${command.id}`,
      id: command.id,
      label,
      description: translate(command.descKey),
    });
  }
  const ordered = [...skills].sort((left, right) => left.name.localeCompare(right.name));
  for (const skill of ordered) {
    if (!matchesQuery(query, skill.name, skill.description)) continue;
    items.push({
      kind: "skill",
      key: `skill:${skill.id}`,
      skill,
      label: skill.name,
      description: skill.description,
      selected: selectedSkillIds.has(skill.id),
    });
  }
  return items;
}

/** 键盘游标移动（`↑`/`↓` 到两端回绕）；列表为空时恒为 0。 */
export function nextActiveIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  const next = (current + delta) % length;
  return next < 0 ? next + length : next;
}

/**
 * 从这个会话里被"插入过"的技能名。
 *
 * 只在用户从面板选中技能时写入。发送前剔除 token 时**只认这里面的名字**——
 * 用户自己手打 `/usr/local`、`/api/v1` 之类不会被误删。
 */
const rememberedTokens = new Set<string>();

/** 记住一个插入过的技能名（幂等）。 */
export function rememberSlashToken(name: string): void {
  const trimmed = name.trim();
  if (trimmed !== "") rememberedTokens.add(trimmed);
}

/** 清空记忆（测试用）。 */
export function forgetSlashTokens(): void {
  rememberedTokens.clear();
}

/** 当前记住了哪些名字（测试用）。 */
export function rememberedSlashTokens(): string[] {
  return [...rememberedTokens];
}

/**
 * 剔除**行首**插入过的 `/技能名` token（连同它后面那一个空格）。
 *
 * 只处理每行第一个非空白处的 token，且只剔记住过的名字：正文其余部分逐字不动，
 * 缩进与换行都保留。
 */
export function stripSlashTokens(text: string): string {
  if (rememberedTokens.size === 0 || text === "") return text;
  return text
    .split("\n")
    .map((line) => {
      const indent = line.length - line.trimStart().length;
      if (line[indent] !== "/") return line;
      const rest = line.slice(indent + 1);
      const boundary = rest.search(/\s/);
      const token = boundary === -1 ? rest : rest.slice(0, boundary);
      if (!rememberedTokens.has(token)) return line;
      const after = boundary === -1 ? "" : rest.slice(boundary);
      // 只吃掉紧跟 token 的那一个空格，用户后面的缩进与内容原样保留。
      return line.slice(0, indent) + (after.startsWith(" ") ? after.slice(1) : after);
    })
    .join("\n");
}

/**
 * 把光标所在的那段 `/关键词` 替换成 `/技能名 ` 并返回新正文与光标位置。
 *
 * 光标落在**插入内容之后**（用户接着打字就是给技能补参数），这也是面板选中后
 * 唯一需要写回的结果。
 */
export function insertSkillToken(
  text: string,
  query: SlashQuery,
  name: string,
): { text: string; caret: number } {
  const token = `/${name} `;
  const end = query.start + 1 + query.query.length;
  return { text: text.slice(0, query.start) + token + text.slice(end), caret: query.start + token.length };
}

/** 删掉光标所在的那段 `/关键词`（命令执行后不留文字），返回新正文与光标位置。 */
export function removeSlashQuery(text: string, query: SlashQuery): { text: string; caret: number } {
  const end = query.start + 1 + query.query.length;
  return { text: text.slice(0, query.start) + text.slice(end), caret: query.start };
}

/** 「思考」命令的循环口径：与工具栏芯片同一张档位表，末端回绕到第一个。 */
export function nextReasoningEffort(current: ReasoningEffort): ReasoningEffort {
  const options = REASONING_EFFORT_OPTIONS;
  const index = options.findIndex((option) => option.value === current);
  if (index < 0) return options[0].value;
  return options[(index + 1) % options.length].value;
}
