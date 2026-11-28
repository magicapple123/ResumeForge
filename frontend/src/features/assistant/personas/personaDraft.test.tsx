// SPDX-License-Identifier: Apache-2.0
/**
 * 草稿态视角（#22）：store 分键、hook 不发请求、建会话时随 body 上送。
 *
 * 三条一起守，缺一条都会让"草稿态选了视角"变成静默失效：
 * 1. store 按 surface 分键、取走即清空；
 * 2. `useAssistantPersona(null)` 在草稿态只写 store，绝不调 persona 接口；
 * 3. `createConversation` 真的把 `personaId` 放进 `createAssistantConversation` 的参数里
 *    （反证：把它改回无参 → 第三条红）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAssistantConversations } from "../hooks/useAssistantConversations";
import { useAssistantPersona } from "./useAssistantPersona";
import {
  clearDraftPersona,
  resetPersonaDraft,
  setDraftPersona,
  takeDraftPersona,
  useShownPersona,
} from "./personaDraft";

const apiMocks = vi.hoisted(() => ({
  createAssistantConversation: vi.fn(),
  deleteAssistantConversation: vi.fn(),
  forkAssistantConversation: vi.fn(),
  getAssistantConversation: vi.fn(),
  getEarlierAssistantMessages: vi.fn(),
  listAssistantConversations: vi.fn(),
  renameAssistantConversation: vi.fn(),
  updateAssistantConversation: vi.fn(),
}));

const personaApiMocks = vi.hoisted(() => ({
  readConversationPersona: vi.fn(),
  saveConversationPersona: vi.fn(),
}));

vi.mock("../../../api/assistant", () => apiMocks);
vi.mock("./personaApi", async () => {
  const actual = await vi.importActual<typeof import("./personaApi")>("./personaApi");
  return {
    ...actual,
    readConversationPersona: personaApiMocks.readConversationPersona,
    saveConversationPersona: personaApiMocks.saveConversationPersona,
  };
});

const fakeMessage = {
  error: vi.fn(),
  warning: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
} as unknown as ReturnType<typeof AntdApp.useApp>["message"];

beforeEach(() => {
  resetPersonaDraft();
  for (const spy of Object.values(apiMocks)) spy.mockReset();
  personaApiMocks.readConversationPersona.mockReset();
  personaApiMocks.saveConversationPersona.mockReset();
  personaApiMocks.readConversationPersona.mockResolvedValue({ persona_id: "" });
  apiMocks.listAssistantConversations.mockResolvedValue([]);
  apiMocks.createAssistantConversation.mockResolvedValue({
    id: 12,
    title: "",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    memory_off: false,
    message_count: 0,
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  });
});

afterEach(() => cleanup());

describe("personaDraft store", () => {
  it("按 surface 分键，取走即清空（新对话重置为通用）", () => {
    setDraftPersona("page", "hr_scan");
    setDraftPersona("floating", "overseas");

    expect(takeDraftPersona("page")).toBe("hr_scan");
    // 取走即清空：同一份草稿不会被第二段会话复用。
    expect(takeDraftPersona("page")).toBe("");
    // 浮窗那一份不受影响。
    expect(takeDraftPersona("floating")).toBe("overseas");
  });

  it("清空草稿后回到通用", () => {
    setDraftPersona("page", "reword");
    clearDraftPersona("page");
    expect(takeDraftPersona("page")).toBe("");
  });
});

describe("useAssistantPersona 草稿态", () => {
  it("不发 persona 请求，选完立刻生效并镜像给读方", () => {
    const { result } = renderHook(() => ({
      persona: useAssistantPersona(null, "page"),
      shown: useShownPersona("page"),
    }));

    expect(result.current.persona.personaId).toBe("");
    expect(personaApiMocks.readConversationPersona).not.toHaveBeenCalled();

    act(() => {
      void result.current.persona.setPersona("pipeline_coach");
    });

    expect(result.current.persona.personaId).toBe("pipeline_coach");
    expect(result.current.shown).toBe("pipeline_coach");
    expect(personaApiMocks.saveConversationPersona).not.toHaveBeenCalled();
  });
});

describe("createConversation 带上草稿视角", () => {
  it("body 里带 persona_id，且创建成功后草稿清空", async () => {
    setDraftPersona("page", "hr_scan");
    const { result } = renderHook(() =>
      useAssistantConversations({ message: fakeMessage, surface: "page" }),
    );

    let createdId: number | null = null;
    await act(async () => {
      createdId = await result.current.createConversation();
    });

    expect(createdId).toBe(12);
    expect(apiMocks.createAssistantConversation).toHaveBeenCalledWith(
      "",
      expect.objectContaining({ personaId: "hr_scan" }),
    );
    // 用户已定：新建对话重置为「通用」。
    expect(takeDraftPersona("page")).toBe("");
  });

  it("没选视角时上送空串（= 通用）", async () => {
    const { result } = renderHook(() =>
      useAssistantConversations({ message: fakeMessage, surface: "page" }),
    );

    await act(async () => {
      await result.current.createConversation();
    });

    expect(apiMocks.createAssistantConversation).toHaveBeenCalledWith(
      "",
      expect.objectContaining({ personaId: "" }),
    );
  });
});
