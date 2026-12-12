// SPDX-License-Identifier: Apache-2.0
/**
 * Q-12：报告里的镜头结论"过期"时要能看出来。
 *
 * 场景：这场面试跑镜头分析时，端点还没被判定为支持图像（`vision_declared=false`），
 * 于是报告里只有一句 error、没有分数。之后能力表更新了。读取时后端会补
 * `capability_now_supported=true`——界面要把这句"现在已支持、可以重跑"说出来，
 * 同时**原样保留**当时那句 error（它是当时的事实）。
 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { CameraReportSection } from "./CameraReportSection";

const apiMocks = vi.hoisted(() => ({
  getInterviewRecordingMeta: vi.fn(),
  deleteInterviewRecording: vi.fn(),
  interviewRecordingUrl: vi.fn(() => "/api/interview/1/recording"),
}));

vi.mock("../../api/interview", () => apiMocks);

function renderSection(camera: Record<string, unknown>) {
  return render(
    <AntdApp>
      <CameraReportSection sessionId={1} camera={camera as never} />
    </AntdApp>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CameraReportSection 能力结论过期提示（Q-12）", () => {
  it("标记为现已支持时补一句说明，且仍然显示当时那条 error", () => {
    apiMocks.getInterviewRecordingMeta.mockResolvedValue(null);
    renderSection({
      score: null,
      insufficient: true,
      vision_declared: false,
      capabilities_version: 1,
      capability_now_supported: true,
      error: "vision-not-declared",
    });

    expect(
      screen.getByText(t("interviewCamera.report.capabilityNowSupported")),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t("interviewCamera.report.error", { reason: "vision-not-declared" })),
    ).toBeInTheDocument();
  });

  it("没有该标记时不出现这句说明", () => {
    apiMocks.getInterviewRecordingMeta.mockResolvedValue(null);
    renderSection({
      score: null,
      insufficient: true,
      vision_declared: false,
      error: "vision-still-unsupported",
    });

    expect(screen.queryByText(t("interviewCamera.report.capabilityNowSupported"))).toBeNull();
  });
});
