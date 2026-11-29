// SPDX-License-Identifier: Apache-2.0
/**
 * F36 的页面级不变量：发送后 / 切换会话后，岗位与简历必须一起被丢掉。
 *
 * 这两条很容易只做一半（清了岗位忘了简历、发送清了切会话忘了清），而后果是
 * 「对话 A 的岗位跟着对话 B 的下一条消息发出去」——在界面上完全看不出来。
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  useAssistantContextSelection,
  useContextResetOnSwitch,
} from "./useAssistantContextSelection";

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}

describe("assistant context selection (F36)", () => {
  it("reads the deep link on the first frame", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("job_id=7&resume_id=9")),
      { wrapper },
    );
    expect(result.current.jobIds).toEqual([7]);
    expect(result.current.resumeRefs).toEqual(["internal:9"]);
  });

  it("accepts the composite deep link and keeps external resumes external", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("resume_ref=external:7")),
      { wrapper },
    );
    expect(result.current.resumeRefs).toEqual(["external:7"]);
  });

  it("drops a malformed resume_ref instead of half-selecting it", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("resume_ref=external:0")),
      { wrapper },
    );
    expect(result.current.resumeRefs).toEqual([]);
  });

  it("ignores invalid ids instead of selecting #0", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("job_id=abc")),
      { wrapper },
    );
    expect(result.current.jobIds).toEqual([]);
  });

  it("clears both selections together", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("job_id=7&resume_id=9")),
      { wrapper },
    );
    act(() => result.current.clearContextRefs());
    expect(result.current.jobIds).toEqual([]);
    expect(result.current.resumeRefs).toEqual([]);
  });

  it("sets jobs and resume refs as arrays", () => {
    const { result } = renderHook(
      () => useAssistantContextSelection(new URLSearchParams("")),
      { wrapper },
    );
    act(() => result.current.setJobIds([7, 11]));
    act(() => result.current.setResumeRefs(["internal:9", "external:7"]));
    expect(result.current.jobIds).toEqual([7, 11]);
    expect(result.current.resumeRefs).toEqual(["internal:9", "external:7"]);
  });

  it("clears before running the original sidebar action", () => {
    const order: string[] = [];
    const clear = vi.fn(() => order.push("clear"));
    const create = vi.fn(() => order.push("create"));
    const select = vi.fn(() => order.push("select"));

    const { result } = renderHook(() => useContextResetOnSwitch(clear, create, select));

    act(() => result.current.handleCreate());
    act(() => result.current.handleSelect(12));

    expect(order).toEqual(["clear", "create", "clear", "select"]);
    expect(select).toHaveBeenCalledWith(12);
  });
});
