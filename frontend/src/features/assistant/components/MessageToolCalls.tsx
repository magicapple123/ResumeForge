// SPDX-License-Identifier: Apache-2.0
/**
 * 兼容导出（#26）：工具调用现在由 `MessageProcess` 渲染——与思考过程合成一条
 * 「执行过程」，整块可收、每步可单独展开。保留这个名字是因为
 * `AssistantMessageContent` 仍在再导出它、既有测试也从这里取组件。
 */
import type { AssistantToolCall } from "../../../types";
import MessageProcess from "./MessageProcess";

export function MessageToolCalls({ calls }: { calls: AssistantToolCall[] }) {
  return <MessageProcess calls={calls} />;
}
