// SPDX-License-Identifier: Apache-2.0
/**
 * 麦克风按钮四态（计划 §6 T12；starting 见需求 #8）：
 *
 * - 空闲：麦克风图标按钮，hover 提示单段上限；
 * - 打开中（starting）：**disabled +「正在打开麦克风…」**。申请麦克风是异步的，
 *   这一态存在的唯一目的就是让"点一下没反应"不再发生——用户不会去点第二下，
 *   录音也就不会被掐死在 0.1 秒；
 * - 录音中：**不是 Button**——红色脉冲点 + mm:ss。同一行里往往已经有 danger 的
 *   「停止本轮」，再来一颗红 Button 会让人分不清哪个是哪个；
 * - 转写中：转圈 +「识别中」，此时点它没有意义（loading 天然挡住点击）。
 *
 * 下方 12px 提示行只在 inline 形态出现：录音中显示「音频会发送到 <host>」（隐私告知），
 * 出错时显示对应错误文案（未配置不再占行，改在麦克风 Tooltip 中指路）。错误提示本身是
 * **可关闭控件**（01，见 `VoiceErrorHint`）：点它或按 Enter/空格就清掉这一条。
 * compact 形态（面试追问的 Space.Compact 里）只给控件本身，提示与错误由所在卡片排版——
 * 紧凑容器里塞不下一行提示。
 *
 * #9：`recordingHint` 决定录音隐私告知落在哪。
 * - `"inline"`（默认，面试页）：录音中在控件下方排一行提示；
 * - `"tooltip"`（助手输入区）：**不渲染**那一行——助手输入区是绝对定位的浮层，提示会
 *   压在输入框文字上（实测浮层顶到 textarea 里）。隐私告知改挂到空闲态麦克风 Tooltip
 *   与录音胶囊的 `title`/`aria-label` 上，读屏与悬停都能拿到 host。
 *   错误与设备提示两条在任何模式下都照常渲染：它们是"出了事必须看见"的信息。
 *
 * R06-C：inline 形态的空间提示行是**绝对定位**的（见 `styles/voice-input.css`），不再
 * 参与 `.voice-input` 的高度计算——此前它作为第二行子元素把整个包裹撑高，而工具栏是
 * `align-items: center`，于是麦克风被顶得比同级控件高出一截。
 *
 * 父组件需要联动（例如录音中禁用「提交回答」）时，自己调 useVoiceInput 并把结果作为
 * voice 注入；不注入时组件内部自己持有一个 controller（助手输入框就是这种用法）。
 */

import { AudioOutlined, CloseOutlined, StopOutlined } from "@ant-design/icons";
import { Button, Tooltip, Typography } from "antd";
import { useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { useVoiceInput, type VoiceController } from "../../hooks/useVoiceInput";
import { formatVoiceSeconds } from "./voiceFormat";
import "../../styles/voice-input.css";

/**
 * 可关闭的错误提示（01）。
 *
 * 用户报的原话是"点这段红字应该能关掉"。所以提示本身就是控件：点它、或在它上面按
 * Enter/空格 → `clearError()`。三个约束：
 *
 * 1. **只管关提示**：不清草稿、不触发录音（它和麦克风是并列的两个元素，结构上点不到）；
 * 2. **键盘等价**：antd Button 本身就能聚焦，这里再显式处理 Enter/空格并 `preventDefault`
 *    ——否则原生按钮激活会再补一次 click，`clearError()` 被调两遍；`stopPropagation`
 *    还顺手挡住面试页那条"Enter 提交"的全局快捷键；
 * 3. **下一次错误照常出现**：清的是 controller 里那一条，不是"以后别再报"。
 */
function VoiceErrorHint({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useLocale();
  const dismissHint = t("assistantComposer.voice.dismissHint");
  return (
    <Tooltip title={dismissHint}>
      <Button
        type="text"
        size="small"
        danger
        className="voice-input-hint voice-input-hint--dismiss"
        aria-label={t("assistantComposer.voice.dismissAria", { message })}
        onClick={onDismiss}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
        }}
      >
        <span className="voice-input-hint-text">{message}</span>
        <CloseOutlined className="voice-input-hint-close" aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}

/** 提示行：错误优先（未配置已收进 Tooltip 不再占行），其次一次性提示，然后是录音中的隐私告知。 */
function VoiceHint({
  voice,
  recordingHint = "inline",
}: {
  voice: VoiceController;
  recordingHint?: "inline" | "tooltip";
}) {
  if (voice.error && voice.error.code !== "not_configured") {
    return <VoiceErrorHint message={voice.error.message} onDismiss={voice.clearError} />;
  }
  // 设备回退这类提示不是错误（录音仍在进行），所以走 warning 而不是 danger。
  if (voice.notice) {
    return (
      <Typography.Text type="warning" className="voice-input-hint">
        {voice.notice}
      </Typography.Text>
    );
  }
  // #9：tooltip 模式下隐私告知挂在胶囊的 title / aria-label 上，这里不再占一行。
  if (recordingHint === "tooltip") return null;
  if (voice.status === "recording") {
    if (!voice.providerHost) return null;
    return (
      <Typography.Text type="secondary" className="voice-input-hint">
        {t("voiceInput.hint.privacy", { host: voice.providerHost })}
      </Typography.Text>
    );
  }
  return null;
}

export interface VoiceButtonProps {
  /** 转写成功后的文字；只回调，绝不替调用方提交。 */
  onTranscribed: (text: string) => void;
  maxSeconds?: number;
  disabled?: boolean;
  /** inline = 自带提示行（答题框/助手输入区）；compact = 只给控件（Space.Compact 内）。 */
  variant?: "inline" | "compact";
  /**
   * 录音中隐私告知的位置（#9）：inline = 控件下方一行（面试页）；tooltip = 挂到 Tooltip
   * 与胶囊的 title/aria-label（助手输入区，那里没有第二行的位置）。
   */
  recordingHint?: "inline" | "tooltip";
  /** 外层已持有 controller 时注入（面试页要据此禁用提交 / 拦截 Enter）。 */
  voice?: VoiceController;
}

export function VoiceButton({
  onTranscribed,
  maxSeconds = 180,
  disabled,
  variant = "inline",
  recordingHint = "inline",
  voice,
}: VoiceButtonProps) {
  useLocale();
  const ownVoice = useVoiceInput({
    maxSeconds,
    onTranscribed,
    probeStatus: !voice,
  });
  const active = voice ?? ownVoice;
  const [guidance, setGuidance] = useState<"closed" | "open" | "pinned">("closed");
  const recording = active.status === "recording";
  const transcribing = active.status === "transcribing";
  // starting = 已经在申请麦克风、但 recorder.start() 还没成功。这段时间按钮必须
  // disabled + 有明确文案：否则"点一下没反应"会让用户再点一下，正是 #8 的根因。
  const starting = active.status === "starting";

  // #9：tooltip 模式下录音胶囊自己要把隐私告知说清楚（title 给鼠标、aria-label 给读屏）。
  const stopLabel =
    recordingHint === "tooltip" && active.providerHost
      ? t("voiceInput.recording.stopWithHost", { host: active.providerHost })
      : t("voiceInput.aria.stop");

  if (recording) {
    const recordingButton = (
      <button
        type="button"
        className={
          variant === "compact"
            ? "voice-recording-button voice-recording-button--compact"
            : "voice-recording-button"
        }
        aria-label={stopLabel}
        title={stopLabel}
        onClick={active.stop}
      >
        <span className="voice-recording-dot" aria-hidden="true" />
        <span className="voice-recording-time">{formatVoiceSeconds(active.seconds)}</span>
        <StopOutlined className="voice-recording-stop" aria-hidden="true" />
      </button>
    );
    if (variant === "compact") return recordingButton;
    return (
      // #8：这个分支只在录音时渲染，`is-recording` 因此恒为真——槽位按它锁回 92px 定宽。
      <span className="voice-input is-recording">
        {recordingButton}
        <VoiceHint voice={active} recordingHint={recordingHint} />
      </span>
    );
  }

  const notConfigured = active.configured === false;
  const showSetupGuidance = notConfigured && variant === "inline";
  const guidancePinned = guidance === "pinned";
  const tooltipTitle = showSetupGuidance
    ? `${t("voiceInput.hint.notConfigured")} · ${t("voiceInput.hint.notConfiguredHelp")}`
    : // #9：tooltip 模式把"音频发到哪"写进悬停提示——那是助手输入区里唯一的告知位置。
      recordingHint === "tooltip" && active.providerHost
      ? t("voiceInput.tooltip.startPrivacy", { seconds: maxSeconds, host: active.providerHost })
      : t("voiceInput.tooltip.start", { seconds: maxSeconds });

  const button = (
    <Tooltip
      title={tooltipTitle}
      // A click pins the guidance past pointer leave. Ant Design still handles outside clicks.
      trigger={
        showSetupGuidance ? (guidancePinned ? "click" : ["hover", "focus", "click"]) : undefined
      }
      open={showSetupGuidance ? guidance !== "closed" : undefined}
      onOpenChange={showSetupGuidance ? (open) => setGuidance(open ? "open" : "closed") : undefined}
    >
      <Button
        // 空闲态是**文字型**控件（1px 透明边框占位 + 透明底，hover 才给浅底）：工具栏右侧它挨着
        // 无边框的 chip 与圆形发送键，带边框的按钮在那排里显得格格不入。
        // 录音态刻意不动——那颗红描边胶囊是"正在录音"的唯一视觉信号。
        // compact 形态（面试追问的 Space.Compact 里）保持默认按钮：紧凑条本身负责拼接边框。
        type={variant === "compact" ? "default" : "text"}
        className={
          variant === "compact"
            ? "voice-input-button voice-input-button--compact"
            : "voice-input-button"
        }
        icon={<AudioOutlined />}
        loading={transcribing || starting}
        disabled={disabled || starting || undefined}
        aria-label={t("voiceInput.aria.start")}
        onClick={() => {
          if (notConfigured) active.clearError();
          if (showSetupGuidance) {
            setGuidance(guidancePinned ? "closed" : "pinned");
            return;
          }
          active.start();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && showSetupGuidance && guidance !== "closed") {
            setGuidance("closed");
            event.stopPropagation();
          }
        }}
      >
        {transcribing ? t("voiceInput.status.transcribing") : null}
        {starting ? t("voiceInput.status.starting") : null}
      </Button>
    </Tooltip>
  );
  if (variant === "compact") return button;
  return (
    <span className="voice-input">
      {button}
      <VoiceHint voice={active} recordingHint={recordingHint} />
    </span>
  );
}

export default VoiceButton;
