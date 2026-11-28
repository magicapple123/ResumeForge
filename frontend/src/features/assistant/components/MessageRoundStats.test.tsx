// SPDX-License-Identifier: Apache-2.0
/** 消息底部「工具调用次数 · 用时」（#33）：格式化口径与"老消息不显示 0s"。 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import MessageRoundStats from "./MessageRoundStats";
import { formatRoundDuration } from "./roundStats";

afterEach(() => {
  cleanup();
});

describe("MessageRoundStats", () => {
  it("工具调用次数与用时拼成一行", () => {
    render(<MessageRoundStats durationMs={34_000} toolCallsCount={12} />);

    expect(screen.getByTestId("message-round-stats")).toHaveTextContent(
      `${t("assistantUi.messageList.roundStats.toolCalls", { count: 12 })} · 34s`,
    );
  });

  it("老消息没有这两个字段时整行不渲染（不显示 0s / 0 次）", () => {
    const { container } = render(<MessageRoundStats />);
    expect(container).toBeEmptyDOMElement();
  });

  it("只调用过工具、时长缺失时只显示次数", () => {
    render(<MessageRoundStats toolCallsCount={3} />);
    expect(screen.getByTestId("message-round-stats")).toHaveTextContent(
      t("assistantUi.messageList.roundStats.toolCalls", { count: 3 }),
    );
    expect(screen.getByTestId("message-round-stats").textContent).not.toContain("·");
  });

  it("一次工具都没调、只有时长时只显示时长", () => {
    render(<MessageRoundStats durationMs={5_000} toolCallsCount={0} />);
    expect(screen.getByTestId("message-round-stats")).toHaveTextContent("5s");
  });

  it("不足 1 秒写 <1s，而不是 0s", () => {
    render(<MessageRoundStats durationMs={320} />);
    expect(screen.getByTestId("message-round-stats")).toHaveTextContent("<1s");
  });

  it("0 或负数时长当作没有记录", () => {
    const { container } = render(<MessageRoundStats durationMs={0} toolCallsCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("formatRoundDuration", () => {
  it("秒、分秒与分钟三档", () => {
    expect(formatRoundDuration(1_000)).toBe("1s");
    expect(formatRoundDuration(59_000)).toBe("59s");
    // 进位到整分也照分秒写，不会写成 "60s"。
    expect(formatRoundDuration(59_600)).toBe("1m 00s");
    expect(formatRoundDuration(65_000)).toBe("1m 05s");
    expect(formatRoundDuration(3_600_000)).toBe(
      t("assistantUi.messageList.roundStats.minutes", { count: 60 }),
    );
  });

  it("非法值不产生文案", () => {
    expect(formatRoundDuration(Number.NaN)).toBe("");
    expect(formatRoundDuration(-5)).toBe("");
  });
});
