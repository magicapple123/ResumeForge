// SPDX-License-Identifier: Apache-2.0
/**
 * 分段转写：VAD 切出的 16kHz 单声道 16bit WAV → **服务端任务** ``AI_TASK_KIND_TRANSCRIBE``。
 *
 * Q-10 #28 起这里不再是"一条 POST 撑着一次转写"：音频编成 base64 进任务 payload，转写
 * 在服务端跑，结果经 `interviewTaskStore` 交回。于是切页 / 关掉弹窗都不再白等——
 * 组件不在场时结果会留在 store 里，语音备忘录下次挂载时自己接上（见 `pendingText`）。
 *
 * 对调用方的契约保持不变：返回去空白后的文本；`signal` 被 abort 时抛 ``AbortError``。
 * 差别是 abort 现在**真的会取消服务端任务**（`POST /ai-tasks/{id}/cancel`）。
 *
 * **诚实的边界**：取消只保证"服务端不再等这次转写"，音频可能已经发到上游、上游仍可能
 * 计费。界面文案按这一点写（与 OCR 的 stopNote 同一口径），不谎称能退费。
 *
 * 为什么不新写 ASR 通道（#26 明确：P0 复用现有接口）：payload 的字段与后端
 * `handle_transcribe` 一一对应，业务链路仍是 `services.asr_client.transcribe_audio`。
 */
import { request } from "../../api/client";
import { cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import { t } from "../../i18n";
import {
  TRANSCRIBE_TASK_KIND,
  awaitTranscribeResult,
  failTranscribeResult,
} from "../interview/interviewTaskStore";
import { FRAME_MS, encodeWavBlob } from "./audio";

export interface TranscribeSegmentOptions {
  signal?: AbortSignal;
  language?: string;
}

/** Blob → base64（分块拼接：一次展开整个数组会在大段音频上炸调用栈）。 */
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** 用户自己按了停止（与服务端 `AbortError` 同名同形状，调用方的既有判定不用改）。 */
function abortError(): Error {
  return new DOMException("The operation was aborted.", "AbortError");
}

/** 上传一段 PCM（16kHz 单声道 16bit），返回去空白后的转写文本。 */
export async function transcribeSegment(
  pcm: Int16Array,
  options: TranscribeSegmentOptions = {},
): Promise<string> {
  if (pcm.length === 0) return "";
  if (options.signal?.aborted) throw abortError();
  const durationMs = Math.round((pcm.length / 16_000) * 1000);
  const audio = await toBase64(encodeWavBlob(pcm));

  const started = await startAiTask({
    kind: TRANSCRIBE_TASK_KIND,
    payload: {
      audio_base64: audio,
      content_type: "audio/wav",
      language: options.language ?? "zh",
      duration_ms: Math.max(durationMs, FRAME_MS),
    },
    label: t("voice.transcribe.task.label"),
    // 失败 / 取消：让等待方 reject，别让调用方永远挂在 await 上。
    onFinished: (task) => {
      if (task.status === "failed" || task.status === "cancelled") {
        failTranscribeResult(started.id, task.error || t("voiceInput.error.serviceFailed"));
      }
    },
  });

  const pending = awaitTranscribeResult(started.id);
  if (!options.signal) return (await pending).text;

  // 等待期间用户点了停止：取消服务端任务，并按 abort 语义收尾（不弹错误、不塞回内容）。
  return await new Promise<string>((resolve, reject) => {
    const onAbort = () => {
      void cancelAiTaskEntry(started.key).catch(() => undefined);
      reject(abortError());
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    pending
      .then((result) => resolve(result.text))
      .catch(reject)
      .finally(() => options.signal?.removeEventListener("abort", onAbort));
  });
}

export interface VoiceTurnCancelResult {
  cancelled: number;
  generated_chars: number;
  played_chars: number;
  rolled_back_chars: number;
}

/**
 * 26C/26D 的"软取消"：告诉服务端这一轮被打断，生成器在下一个 delta 边界停下并回滚。
 *
 * P0 不传 ``playedChars``（纯文字模式：服务端已 flush 的即为用户看到的内容）；
 * P1 接 TTS 后由播放器上报精确字符位置，接口不变。
 */
export async function cancelInterviewVoiceTurn(
  playedChars?: number,
): Promise<VoiceTurnCancelResult> {
  return request<VoiceTurnCancelResult>("/interview/voice/turns/cancel", {
    method: "POST",
    body: JSON.stringify(playedChars === undefined ? {} : { played_chars: playedChars }),
  });
}
