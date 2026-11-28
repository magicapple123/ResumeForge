// SPDX-License-Identifier: Apache-2.0
/**
 * MCP 文案的取用入口（`i18n/messages/zh-CN.mcp.ts` 的双语登记）。
 *
 * 为什么在功能目录里自带登记而不是把键加进 `messages/zh-CN.ts` 的聚合：本批次
 * `messages/zh-CN.ts` / `messages/en-US.ts` / `zh-CN.namespaces.ts` 由别的泳道独占写入
 * （两边同时改同一张聚合表=互相覆盖），而语言包本身必须成对出现（`messageNamespaces`
 * 守卫按文件名配对）。自带登记把"归属"收进本文件：谁 import 它，谁就顺带拿到这批文案。
 *
 * 编译期的 `MessageKey` 是 `keyof ZhCNMessages`（只认聚合表），本命名空间没进聚合表，
 * 所以下面有一处**唯一**的类型断言；运行时的查找是真正的语言包查找（`translate`），
 * 切语言、占位符、缺失告警全部照旧。同一模式见 `features/shell/shellGestureMessages.ts`。
 */
import { registerLanguagePack, translate } from "../../i18n";
import type { MessageKey, MessageParams } from "../../i18n";
import { getSnapshot } from "../../i18n/localeStore";
import enUSMcp from "../../i18n/messages/en-US.mcp";
import zhCNMcp from "../../i18n/messages/zh-CN.mcp";

registerLanguagePack("zh-CN", asLanguagePack(zhCNMcp));
registerLanguagePack("en-US", asLanguagePack(enUSMcp));

export type McpMessageKey = keyof typeof zhCNMcp;

type LanguagePack = Parameters<typeof registerLanguagePack>[1];

function asMessageKey(key: McpMessageKey): MessageKey {
  return key as unknown as MessageKey;
}

function asLanguagePack(pack: typeof zhCNMcp | typeof enUSMcp): LanguagePack {
  return pack as unknown as LanguagePack;
}

/** 取 MCP 设置文案（跟随当前界面语言）。 */
export function tMcp(key: McpMessageKey, params?: MessageParams): string {
  return translate(getSnapshot().locale, asMessageKey(key), params);
}
