// SPDX-License-Identifier: Apache-2.0
/**
 * VoiceButton 三态渲染：idle 是 Button、recording 刻意不是 Button（红色脉冲 + mm:ss）、
 * transcribing 转圈 +「识别中」。提示行优先显示实际错误，其次是设备提示和录音隐私。
 *
 * 状态由注入的 controller 控制：这里测的是渲染与交互，录音状态机本身在
 * hooks/useVoiceInput.test.ts 覆盖。
 *
 * R06-C 追加一条样式契约：提示行必须**脱离文档流**。它是 `inline-flex; column` 里的
 * 第二个子元素，参与高度计算时会把包裹撑高，工具栏 `align-items: center` 就会把麦克风
 * 顶得比同级控件高一截——那是这次改动要修的原始 bug，所以直接读 CSS 原文钉住它。
 */

declare const process: { cwd(): string };

function css(): string {
  return readFileSync([process.cwd(), "src", "styles", "voice-input.css"].join("/"), "utf8");
}

function interviewCss(): string {
  return readFileSync([process.cwd(), "src", "styles", "interview-voice.css"].join("/"), "utf8");
}

// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { VoiceController } from "../../hooks/useVoiceInput";
import VoiceButton from "./VoiceButton";

afterEach(cleanup);

function controller(overrides: Partial<VoiceController> = {}): VoiceController {
  return {
    status: "idle",
    seconds: 0,
    error: null,
    configured: true,
    providerHost: "asr.example.com",
    start: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    clearError: vi.fn(),
    ...overrides,
  };
}

function renderButton(
  voice: VoiceController,
  variant?: "inline" | "compact",
  recordingHint?: "inline" | "tooltip",
) {
  const onTranscribed = vi.fn();
  const view = render(
    <AntdApp>
      <VoiceButton
        voice={voice}
        variant={variant}
        recordingHint={recordingHint}
        maxSeconds={180}
        onTranscribed={onTranscribed}
      />
    </AntdApp>,
  );
  return { ...view, onTranscribed };
}

describe("VoiceButton", () => {
  it("空闲态是麦克风 Button，点击开始录音", () => {
    const voice = controller();
    renderButton(voice);
    const button = screen.getByRole("button", { name: t("voiceInput.aria.start") });
    fireEvent.click(button);
    expect(voice.start).toHaveBeenCalledTimes(1);
    // 未录音、未配置齐全时不显示隐私提示。
    expect(
      screen.queryByText(t("voiceInput.hint.privacy", { host: "asr.example.com" })),
    ).toBeNull();
  });

  it("录音中是红色脉冲 + mm:ss，且不是 antd Button；下方显示隐私提示", () => {
    const voice = controller({ status: "recording", seconds: 65 });
    renderButton(voice);
    const control = screen.getByRole("button", { name: t("voiceInput.aria.stop") });
    expect(control.className).not.toContain("ant-btn");
    expect(control.textContent).toContain("01:05");
    expect(
      screen.getByText(t("voiceInput.hint.privacy", { host: "asr.example.com" })),
    ).toBeInTheDocument();
    fireEvent.click(control);
    expect(voice.stop).toHaveBeenCalledTimes(1);
  });

  it("转写中显示「识别中」", () => {
    const voice = controller({ status: "transcribing" });
    renderButton(voice);
    expect(screen.getByText(t("voiceInput.status.transcribing"))).toBeInTheDocument();
  });

  /**
   * #8 的根因是"申请麦克风期间按钮没有任何反馈"，用户会再点一下把录音掐死。
   * 这一态必须 disabled 且有明确文案——否则同样的 bug 会以别的方式回来。
   */
  it("打开麦克风期间按钮 disabled 并显示「正在打开麦克风…」", () => {
    const voice = controller({ status: "starting" });
    renderButton(voice);
    const button = screen.getByRole("button", { name: t("voiceInput.aria.start") });
    expect(button).toBeDisabled();
    expect(screen.getByText(t("voiceInput.status.starting"))).toBeInTheDocument();
    fireEvent.click(button);
    expect(voice.start).not.toHaveBeenCalled();
  });

  it("未配置时不占行内提示；点击不调 start，并在 tooltip 显示指路文案", async () => {
    const voice = controller({ configured: false, providerHost: "" });
    const { container } = renderButton(voice);
    expect(container.querySelector(".voice-input-hint")).toBeNull();
    expect(screen.queryByText(new RegExp(t("voiceInput.hint.notConfigured")))).toBeNull();

    const button = screen.getByRole("button", { name: t("voiceInput.aria.start") });
    fireEvent.click(button);
    expect(voice.clearError).toHaveBeenCalledTimes(1);
    expect(voice.start).not.toHaveBeenCalled();

    const expectedTip = `${t("voiceInput.hint.notConfigured")} · ${t("voiceInput.hint.notConfiguredHelp")}`;
    expect(await screen.findByText(expectedTip)).toBeInTheDocument();
    // 未配置时不显示隐私提示。
    expect(screen.queryByText(t("voiceInput.hint.privacy", { host: "" }))).toBeNull();
  });

  it("旧的未配置错误仍可通过键盘打开提示，且不占行内空间", async () => {
    const voice = controller({
      configured: false,
      providerHost: "",
      error: { code: "not_configured", message: t("voiceInput.error.notConfigured") },
    });
    const { container } = renderButton(voice);
    expect(container.querySelector(".voice-input-hint")).toBeNull();

    fireEvent.focus(screen.getByRole("button", { name: t("voiceInput.aria.start") }));
    const expectedTip = `${t("voiceInput.hint.notConfigured")} · ${t("voiceInput.hint.notConfiguredHelp")}`;
    expect(await screen.findByText(expectedTip)).toBeInTheDocument();
  });

  it("悬停能打开未配置提示，点击后固定提示，再次点击可关闭", async () => {
    const voice = controller({ configured: false });
    renderButton(voice);
    const button = screen.getByRole("button", { name: t("voiceInput.aria.start") });

    fireEvent.mouseEnter(button);
    const expectedTip = `${t("voiceInput.hint.notConfigured")} · ${t("voiceInput.hint.notConfiguredHelp")}`;
    expect(await screen.findByText(expectedTip)).toBeInTheDocument();
    fireEvent.click(button);
    fireEvent.mouseLeave(button);
    expect(button).toHaveAttribute("aria-describedby");
    fireEvent.click(button);
    expect(button).not.toHaveAttribute("aria-describedby");
  });

  it("错误态显示具体原因（不同错误各有独立文案）", () => {
    const voice = controller({
      error: { code: "permission_denied", message: t("voiceInput.error.permissionDenied") },
    });
    renderButton(voice);
    expect(screen.getByText(t("voiceInput.error.permissionDenied"))).toBeInTheDocument();
  });

  it("compact 形态只给控件本身（Space.Compact 内不塞提示行）", () => {
    const voice = controller({ status: "recording", seconds: 3 });
    renderButton(voice, "compact");
    expect(screen.getByRole("button", { name: t("voiceInput.aria.stop") })).toBeInTheDocument();
    expect(
      screen.queryByText(t("voiceInput.hint.privacy", { host: "asr.example.com" })),
    ).toBeNull();
  });

  it("compact 形态把未配置处理交给追问卡，鼠标提示仍显示录音时长", async () => {
    const voice = controller({ configured: false });
    const { container } = renderButton(voice, "compact");
    const button = screen.getByRole("button", { name: t("voiceInput.aria.start") });
    fireEvent.mouseEnter(button);
    expect(
      await screen.findByText(t("voiceInput.tooltip.start", { seconds: 180 })),
    ).toBeInTheDocument();
    expect(container.querySelector(".voice-input-hint")).toBeNull();

    fireEvent.click(button);
    expect(voice.clearError).toHaveBeenCalledTimes(1);
    expect(voice.start).toHaveBeenCalledTimes(1);
  });

  it("提示行不在文档流里：包裹 relative + 提示行 absolute（否则把工具栏顶高）", () => {
    const wrapper = /\.voice-input \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(wrapper).toContain("position: relative");

    const hint = /\.voice-input-hint \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(hint).toContain("position: absolute");
    expect(hint).toContain("top: calc(100% + 4px)");
    expect(hint).toContain("pointer-events: none");
  });

  it("提示行贴右缘并按单行优先排（贴左缘会被压成竖条、盖住发送键）", () => {
    const hint = /\.voice-input-hint \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    // 绝对定位元素只给 left 时，宽度按"左侧到包含块右缘"的可用空间收缩；
    // 麦克风紧贴视口右缘，可用空间只剩几十像素 → 长句变成每行四五个字的竖条。
    expect(hint).toContain("right: 0");
    expect(hint).not.toContain("left: 0");
    expect(hint).toContain("width: max-content");
    // 只在窄栏才折行，且折行时不许超出视口。
    expect(hint).toContain("max-width: min(340px, calc(100vw - 16px))");
  });

  it("面试页的提示行仍是「在流里」（基类改成绝对定位后必须显式恢复）", () => {
    // 注意：文件里还有一条**旧的** `.interview-followup .voice-input-hint`（只管 display/margin），
    // 所以不能用 indexOf 找第一条同名规则，必须匹配「两个选择器成组」的那条。
    const restore =
      /\.interview-composer-actions \.voice-input-hint,\s*\.interview-followup \.voice-input-hint \{([\s\S]*?)\}/.exec(
        interviewCss(),
      )?.[1] ?? "";
    expect(restore).toContain("position: static");
    expect(restore).toContain("width: auto");
    expect(restore).toContain("max-width: none");
  });

  it("空闲态用 1px 透明边框防悬停抖动；录音态的红描边胶囊保持不变", () => {
    const style = css();
    const idle = /\.voice-input-button \{([\s\S]*?)\}/.exec(style)?.[1] ?? "";
    expect(idle).toContain("border: 1px solid transparent;");
    expect(idle).not.toContain("border: none");
    expect(idle).toContain("padding-inline: 14px;");
    expect(idle).toContain("transition: background-color 0.12s ease;");
    expect(idle).not.toContain("transition: all");
    expect(idle).toContain("background: transparent;");

    const hover =
      /\.voice-input-button:not\(:disabled\):hover,\s*\.voice-input-button\.ant-btn:not\(:disabled\):not\(\.ant-btn-disabled\):hover \{([\s\S]*?)\}/.exec(
        style,
      )?.[1] ?? "";
    expect(hover).toContain("border-color: transparent;");
    expect(hover).toContain("background: var(--rf-surface-alt);");

    const recording = /\.voice-recording-button \{([\s\S]*?)\}/.exec(style)?.[1] ?? "";
    expect(recording).toContain("border: 1px solid var(--rf-danger)");
  });
});

/**
 * 01：错误提示**本身**是可关闭控件。
 *
 * 用户要的是"点这段红字就关掉"，所以这里钉四件事：点击/Enter/空格都调 `clearError()`、
 * 关闭动作不碰草稿也不开始录音、清掉的只是这一条（下一次错误照常出现）、
 * 以及键盘可达所需的 role 与可访问名称。
 */
describe("语音错误提示点击关闭（01）", () => {
  const noHeard = t("voiceInput.error.noHeard");
  const noHeardAria = t("assistantComposer.voice.dismissAria", { message: noHeard });

  function errorHint() {
    return screen.getByRole("button", { name: noHeardAria });
  }

  it("点提示本身关闭这条错误：不清草稿、不开始录音", () => {
    const voice = controller({ error: { code: "no_heard", message: noHeard } });
    const { onTranscribed } = renderButton(voice);

    const hint = errorHint();
    expect(hint).toHaveTextContent(noHeard);
    fireEvent.click(hint);

    expect(voice.clearError).toHaveBeenCalledTimes(1);
    expect(voice.start).not.toHaveBeenCalled();
    // 草稿由外层持有：这个动作不许回调转写，也就不会改正文。
    expect(onTranscribed).not.toHaveBeenCalled();
  });

  it("Enter 与空格同样关闭，且只关一次（不重复触发）", () => {
    const voice = controller({ error: { code: "no_heard", message: noHeard } });
    renderButton(voice);

    fireEvent.keyDown(errorHint(), { key: "Enter" });
    expect(voice.clearError).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(errorHint(), { key: " " });
    expect(voice.clearError).toHaveBeenCalledTimes(2);
  });

  it("提示是可达的按钮（role + 名称里带原文与关闭动作）", () => {
    const voice = controller({ error: { code: "no_heard", message: noHeard } });
    renderButton(voice);

    const hint = errorHint();
    expect(hint.tagName).toBe("BUTTON");
    expect(hint).toBeEnabled();
    // 名称 = 原文 + 关闭动作（只有原文就会被误读成"一段静态红字"）。
    expect(hint.getAttribute("aria-label")).toBe(noHeardAria);
    expect(hint.getAttribute("aria-label")).not.toBe(noHeard);
  });

  it("关掉后同一位置不再有提示；下一次错误仍会显示", () => {
    const voice = controller({ error: { code: "no_heard", message: noHeard } });
    const view = renderButton(voice);
    fireEvent.click(errorHint());
    expect(voice.clearError).toHaveBeenCalledTimes(1);
    view.unmount();

    // 清掉之后（controller 里 error 变 null）不渲染任何提示行。
    const cleared = renderButton(controller());
    expect(cleared.container.querySelector(".voice-input-hint")).toBeNull();
    cleared.unmount();

    // 新一轮错误（另一条文案）照常出现，并且仍然可关。
    const next = t("voiceInput.error.timeout");
    const again = renderButton(controller({ error: { code: "timeout", message: next } }));
    expect(screen.getByText(next)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: t("assistantComposer.voice.dismissAria", { message: next }),
      }),
    );
    expect(again.onTranscribed).not.toHaveBeenCalled();
  });

  it("录音中出错也是可关闭的那一条（同一组件，位置不变）", () => {
    const voice = controller({
      status: "recording",
      seconds: 6,
      error: { code: "timeout", message: noHeard },
    });
    renderButton(voice);
    // 录音胶囊仍在，错误提示挂在它旁边，且可点。
    expect(screen.getByRole("button", { name: t("voiceInput.aria.stop") })).toBeInTheDocument();
    fireEvent.click(errorHint());
    expect(voice.clearError).toHaveBeenCalledTimes(1);
    expect(voice.stop).not.toHaveBeenCalled();
  });

  it("样式契约：基类不吃事件，可关闭那一档必须接住点击", () => {
    const base = /^\.voice-input-hint \{([\s\S]*?)\}/m.exec(
      css().replace(/\n\/\*[\s\S]*?\*\//g, ""),
    )?.[1];
    expect(base).toContain("pointer-events: none");

    const dismiss = /\.voice-input-hint--dismiss \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(dismiss).toContain("pointer-events: auto");
    expect(dismiss).toContain("cursor: pointer");
  });
});

/**
 * #8：助手输入区的语音槽位此前一律 `flex: 0 0 92px`——空闲时那颗 30px 麦克风被撑成
 * 92px 宽的空白，chip 与发送键之间多出 62px，窄栏里还把工具栏挤成两行。改成空闲按内容宽、
 * 录音态锁回 92px 之后，开始/结束录音只有 chip 平移，发送键不动。
 *
 * #9：助手输入区不排第二行提示（绝对定位的提示会压在 textarea 文字上），隐私告知改挂
 * 空闲态 Tooltip 与录音胶囊的 title/aria-label；错误与设备提示两种模式都照常渲染。
 */
describe("VoiceButton 槽位宽度与隐私告知位置（#8 / #9）", () => {
  const host = "asr.example.com";

  it("录音态的包裹带 is-recording，空闲态不带（CSS 靠这个类锁回定宽）", () => {
    const idle = renderButton(controller());
    expect(idle.container.querySelector(".voice-input")).not.toBeNull();
    expect(idle.container.querySelector(".voice-input.is-recording")).toBeNull();
    cleanup();

    const recording = renderButton(controller({ status: "recording", seconds: 5 }));
    const wrapper = recording.container.querySelector(".voice-input");
    expect(wrapper?.className).toContain("is-recording");
  });

  it("槽位 CSS：空闲按内容宽、录音态 92px 定宽，两种状态都底边对齐", () => {
    const idle = /\.assistant-composer \.voice-input \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(idle).toContain("flex: 0 0 auto");
    expect(idle).not.toContain("flex: 0 0 92px");
    expect(idle).toContain("align-items: flex-end");

    const recording =
      /\.assistant-composer \.voice-input\.is-recording \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(recording).toContain("flex: 0 0 92px");
  });

  it("默认 inline 模式录音时仍渲染行内隐私提示（面试页不回归）", () => {
    const voice = controller({ status: "recording", seconds: 3 });
    renderButton(voice);
    expect(screen.getByText(t("voiceInput.hint.privacy", { host }))).toBeInTheDocument();
  });

  it("tooltip 模式不渲染行内隐私提示，改挂空闲 Tooltip 与录音胶囊的 title/aria-label", async () => {
    const idle = renderButton(controller(), undefined, "tooltip");
    const mic = screen.getByRole("button", { name: t("voiceInput.aria.start") });
    fireEvent.mouseEnter(mic);
    expect(
      await screen.findByText(t("voiceInput.tooltip.startPrivacy", { seconds: 180, host })),
    ).toBeInTheDocument();
    // 空闲态本来也没有提示行，这里钉住的是"隐私告知已经换了位置"。
    expect(idle.container.querySelector(".voice-input-hint")).toBeNull();
    cleanup();

    const recording = renderButton(
      controller({ status: "recording", seconds: 9 }),
      undefined,
      "tooltip",
    );
    const label = t("voiceInput.recording.stopWithHost", { host });
    const capsule = screen.getByRole("button", { name: label });
    expect(capsule).toHaveAttribute("title", label);
    expect(recording.container.querySelector(".voice-input-hint")).toBeNull();
    expect(recording.container.textContent).not.toContain(t("voiceInput.hint.privacy", { host }));
  });

  it("tooltip 模式下错误与设备提示照常渲染（出事必须看见）", () => {
    const failed = renderButton(
      controller({
        error: { code: "permission_denied", message: t("voiceInput.error.permissionDenied") },
      }),
      undefined,
      "tooltip",
    );
    expect(failed.container.querySelector(".voice-input-hint")?.textContent).toContain(
      t("voiceInput.error.permissionDenied"),
    );
    cleanup();

    // 设备提示来自 hook（不是语言包），这里只要它照常出现。
    const noticeText = "Microphone fallback notice";
    const notice = renderButton(
      controller({ status: "recording", seconds: 4, notice: noticeText }),
      undefined,
      "tooltip",
    );
    expect(notice.container.querySelector(".voice-input-hint")?.textContent).toContain(noticeText);
  });
});
