// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台深链解析的单测（整改 #36）。覆盖：
 * 1. `?record=7` 强制 records 页签，无论 tab 写的是什么；
 * 2. 非法 record（abc/-1/0/空串）当作没有深链，tab 仍按白名单回落；
 * 3. 没有 record 时行为与改前逐字一致（tab 合法就用，非法回落 queue）。
 */
import { describe, expect, it } from "vitest";
import { applyDeepLink } from "./applyDeepLink";

describe("applyDeepLink（#36）", () => {
  it("record 命中就强制记录页签", () => {
    expect(applyDeepLink({ tab: "queue", record: "7" })).toEqual({
      tab: "records",
      initialRecordId: 7,
    });
    expect(applyDeepLink({ tab: "collect", record: "7" }).tab).toBe("records");
    expect(applyDeepLink({ tab: null, record: "7" }).tab).toBe("records");
  });

  it("record 只接受正整数", () => {
    expect(applyDeepLink({ tab: null, record: "007" }).initialRecordId).toBe(7);
    for (const bad of ["abc", "-1", "0", "", "1.5"]) {
      expect(applyDeepLink({ tab: "queue", record: bad })).toEqual({
        tab: "queue",
        initialRecordId: null,
      });
    }
  });

  it("没有 record 时 tab 行为与改前一致", () => {
    expect(applyDeepLink({ tab: "collect-records", record: null })).toEqual({
      tab: "collect-records",
      initialRecordId: null,
    });
    expect(applyDeepLink({ tab: "records", record: null }).tab).toBe("records");
    expect(applyDeepLink({ tab: "nope", record: null }).tab).toBe("queue");
    expect(applyDeepLink({ tab: null, record: null }).tab).toBe("queue");
  });
});
