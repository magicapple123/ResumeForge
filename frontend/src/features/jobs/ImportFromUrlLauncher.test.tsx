// SPDX-License-Identifier: Apache-2.0
/**
 * 「从链接导入」入口（#16C）与桌面菜单（#34B）的接线 + 实验性开关显隐。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import {
  resetExperimentalFeaturesForTests,
  setExperimentalFeature,
} from "../experimental/experimentalFeatures";
import { OPEN_JOB_IMPORT_EVENT, requestJobUrlImport } from "../desktop/desktopJobImport";
import { ImportFromUrlLauncher } from "./ImportFromUrlLauncher";

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
});

beforeEach(() => {
  resetExperimentalFeaturesForTests();
});

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <AntdApp>
      <MemoryRouter>{children}</MemoryRouter>
    </AntdApp>
  );
}

function renderLauncher() {
  return render(<ImportFromUrlLauncher onImported={vi.fn()} />, { wrapper: Wrapper });
}

describe("ImportFromUrlLauncher 的实验开关（默认关闭）", () => {
  it("默认关闭不渲染按钮；菜单请求不发事件、不留待打开标记（之后开启也不误弹）", () => {
    const listener = vi.fn();
    window.addEventListener(OPEN_JOB_IMPORT_EVENT, listener);
    try {
      renderLauncher();
      expect(
        screen.queryByRole("button", { name: new RegExp(t("jobsImport.launcher")) }),
      ).toBeNull();

      act(() => {
        requestJobUrlImport();
      });
      expect(listener).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();

      // 之后开启实验开关：不应消费到关闭期间残留的“待打开”标记。
      act(() => {
        setExperimentalFeature("jobUrlImport", true);
      });
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      window.removeEventListener(OPEN_JOB_IMPORT_EVENT, listener);
    }
  });

  it("开启后按钮带 Beta 徽标；开启态打开弹窗后关掉开关，按钮与弹窗一起卸载", async () => {
    act(() => {
      setExperimentalFeature("jobUrlImport", true);
    });
    renderLauncher();

    const button = screen.getByRole("button", { name: new RegExp(t("jobsImport.launcher")) });
    expect(button.textContent).toContain(t("externalEdit.beta.tag"));

    fireEvent.click(button);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    act(() => {
      setExperimentalFeature("jobUrlImport", false);
    });
    expect(screen.queryByRole("button", { name: new RegExp(t("jobsImport.launcher")) })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ImportFromUrlLauncher 的菜单入口（#34B，开关已开启）", () => {
  beforeEach(() => {
    setExperimentalFeature("jobUrlImport", true);
  });

  it("页面按钮打开弹窗（既有行为）", async () => {
    renderLauncher();
    fireEvent.click(screen.getByText(t("jobsImport.launcher")));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("桌面菜单的窗口事件打开同一个弹窗（launcher 已挂载的情况）", async () => {
    renderLauncher();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => {
      requestJobUrlImport();
    });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    // 事件名是跨模块契约（标题栏与这里必须逐字一致）。
    expect(OPEN_JOB_IMPORT_EVENT).toBe("resumeforge:open-job-import");
  });

  it("从别的页面跳过来：挂载时消费「待打开」标记，弹窗自动打开", async () => {
    act(() => {
      requestJobUrlImport();
    });
    renderLauncher();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
