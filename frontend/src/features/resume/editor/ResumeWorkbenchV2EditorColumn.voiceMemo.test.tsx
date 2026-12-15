// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-004 接线测试：制作台「口述一条」改为实验性功能（默认关）。
 *
 * - 关闭：不渲染入口，也不请求 `/api/transcribe/status`；
 * - 开启：入口立即出现；关闭：立即消失（订阅同一份 localStorage 开关）。
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetExperimentalFeaturesForTests,
  setExperimentalFeature,
} from "../../experimental/experimentalFeatures";
import { makeDocument } from "../document/documentFixtures";
import ResumeWorkbenchV2EditorColumn from "./ResumeWorkbenchV2EditorColumn";

const getTranscribeStatus = vi.fn().mockResolvedValue({ max_seconds: 60 });
vi.mock("../../interview-voice/asrApi", () => ({
  getTranscribeStatus: (...args: unknown[]) => getTranscribeStatus(...args),
}));
vi.mock("../../profile/library/api", () => ({ getCurrentProjection: vi.fn() }));

beforeEach(() => {
  resetExperimentalFeaturesForTests();
  getTranscribeStatus.mockClear();
});

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
});

function renderEditor() {
  return render(<ResumeWorkbenchV2EditorColumn document={makeDocument()} onChange={() => {}} />);
}

describe("ResumeWorkbenchV2EditorColumn · resumeVoiceMemo experimental gate", () => {
  it("关闭时不渲染口述入口，也不请求转写状态", () => {
    renderEditor();
    expect(screen.queryByRole("button", { name: /口述一条/ })).not.toBeInTheDocument();
    expect(getTranscribeStatus).not.toHaveBeenCalled();
  });

  it("开启后立即出现入口，关闭后立即消失", async () => {
    renderEditor();
    expect(screen.queryByRole("button", { name: /口述一条/ })).not.toBeInTheDocument();

    await act(async () => {
      setExperimentalFeature("resumeVoiceMemo", true);
    });
    expect(await screen.findByRole("button", { name: /口述一条/ })).toBeInTheDocument();
    expect(getTranscribeStatus).toHaveBeenCalled();

    await act(async () => {
      setExperimentalFeature("resumeVoiceMemo", false);
    });
    expect(screen.queryByRole("button", { name: /口述一条/ })).not.toBeInTheDocument();
  });
});
