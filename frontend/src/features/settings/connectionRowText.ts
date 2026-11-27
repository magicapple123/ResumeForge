// SPDX-License-Identifier: Apache-2.0
/**
 * 「外部连接」行里那些**只产出字符串**的小函数（从 `ConnectionListRow.tsx` 拆出）。
 *
 * 为什么单独一份：行组件已经贴着 500 行预算（硬闸门），而 #9 还要给它加
 * 「深链落点自动进编辑」那一段。这几个函数是**纯字符串映射**（没有任何状态、没有 DOM），
 * 与行的布局、写路径都不相干，整段切出来后两者都还有余量。
 *
 * `ConnectionRowVariant` 仍然声明在行组件里（`ConnectionRow.tsx` 那份兼容转发也在引它），
 * 这里只 `import type`——编译后不留 require，不构成运行时循环依赖。
 */

import { t } from "../../i18n";
import type { ConnectionItem } from "../../types";
import { connectionItemHint, connectionProtectionLabel } from "./connectionLabels";
import type { ConnectionRowVariant } from "./ConnectionListRow";

/** 主按钮文案：未配置 →「设置」；已配置 →「更换」；系统来源 →「修改」。 */
export function primaryLabel(item: ConnectionItem, variant: ConnectionRowVariant): string {
  if (variant === "value") return t("connections.action.primary.modify");
  if (item.status === "not_configured") return t("connections.action.primary.set");
  return t("connections.action.primary.change");
}

/**
 * 掩码的**展示**字形：`****` → `••••`。
 *
 * 只在这一层替换：`connectionMaskedText` 的输出（协议值 / hint）一个字符都不动，
 * 写路径与断言仍然看到原来的星号。视觉上四颗星在正文字体里像乱码，点号在等宽字体里
 * 是一列整齐的方块。
 */
export function maskedDisplay(text: string): string {
  return text.replace(/\*+/g, (run) => "•".repeat(run.length));
}

/**
 * 未配置行的值位：一句"接下来该做什么"。
 *
 * 会话 Key（`protection === "memory_only"`）与其它来源的写语义相反（留空=沿用），
 * 所以它拿另一句；判断依据是**协议值**而不是 id，新增一种内存型来源自动跟上。
 */
export function emptyValueHint(item: ConnectionItem): string {
  if (item.protection === "memory_only") return t("settingsUi.connections.value.sessionHint");
  return t("settingsUi.connections.value.emptyHint");
}

/**
 * 一行连接的全部说明（I-28）：原来是一个 `Popover` + 自绘 `RowDetails`，现在拼成一段
 * 带换行的纯文本交给 `HintDetail`——默认仍是"点开看"，但提示模式下会原地展开。
 * 三段原文一字不改；`pre-line` 让换行符保持换行，视觉上与原来的三行一致。
 */
export function rowHintText(item: ConnectionItem, variant: ConnectionRowVariant): string {
  const protection = connectionProtectionLabel(item);
  return [
    connectionItemHint(item),
    `${t("connections.hint.storage", { label: protection })}${
      item.protection_description ? ` · ${item.protection_description}` : ""
    }`,
    variant === "value" ? t("connections.system.factoryValue", { value: item.default_value }) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * 深链点名到的这一行要不要**自动进编辑态**（#9）。
 *
 * 三条同时成立才进：
 * 1. 地址栏的 `#anchor` 就是它（`autoEdit` 由 `ConnectionsCard` 算好）；
 * 2. 这一行有就地编辑器（`editable`）——语音转写 / 语义检索是**多 profile** 行，
 *    编辑入口在各自的卡片里，这里只能滚过来 + 高亮，不该硬开一个空输入框；
 * 3. 它**还没有值**（`not_configured`）。已保存的 Key（例如「大模型 API Key」）不该被
 *    自动打开编辑器：密钥永不回填，打开的是一个空框 + 「保存」，手一抖就把在用的 Key
 *    覆盖掉了。
 */
export function shouldAutoEdit(item: ConnectionItem, autoEdit: boolean | undefined): boolean {
  if (autoEdit !== true) return false;
  return item.editable && item.status === "not_configured";
}
