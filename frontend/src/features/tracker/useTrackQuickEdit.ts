// SPDX-License-Identifier: Apache-2.0
/**
 * 快速编辑「阶段说明 / 下一步 / 截止日期」（#13）：`PATCH /tracker/{id}/quick-fields` + 5 秒撤销。
 *
 * ## 为什么不是一个通用保存器
 *
 * 卡片上的 Popover 只改这三项，所以命中一个专端点：`PUT /tracker/{id}` 是**整份替换**
 * （要回传 job_id / resume_id / channel / link / applied_at），改一句话就会撞上「内外简历
 * 互斥」校验，也会用本地旧快照覆盖别人刚改的字段。这与 `useTrackStatusChange` 同一条思路。
 *
 * ## 撤销 = 把旧值再 PATCH 回去
 *
 * 不写 `track_event`（后端约定：时间线只记阶段变化），所以撤销也不是"删事件"。
 * 三字段整体覆盖，旧值全量回传即恢复原样。
 *
 * ## 连点防护
 *
 * `inFlight` 是 **ref**：state 更新是异步的，双击时第二次点击读到的往往还是旧 state。
 * 按行 id 记集合而不是一个布尔量——A 行还在飞时去改 B 行是合法操作。
 */
import { useCallback, useRef, useState } from "react";
import { patchTrackQuickFields, type TrackQuickFieldsPayload } from "../../api/tracker";
import { t } from "../../i18n";
import { useToast } from "../../hooks/useToast";
import type { Track } from "../../types";

/** Popover 里三个输入框的取值（空串 = 清空；日期空串 = 没有截止日期）。 */
export type TrackQuickFields = TrackQuickFieldsPayload;

/** 保存结果：成功由调用方关闭 Popover；失败带文案保持打开。 */
export type QuickSaveResult = { ok: true } | { ok: false; error?: string };

export interface TrackQuickEditApi {
  /** 正在提交的行 id（`null` = 没有进行中的提交）；该行的 Popover 进 loading。 */
  savingId: number | null;
  /** 把三个字段整体写回；成功后刷新列表与顶部构成条，并给 5 秒撤销。 */
  save: (track: Track, fields: TrackQuickFields) => Promise<QuickSaveResult>;
}

export interface TrackQuickEditOptions {
  /** 成功与撤销后统一失效重拉：列表与顶部构成条要一起刷新（同状态就地改）。 */
  onChanged: () => void | Promise<unknown>;
}

/** 只挑这三个字段：撤销时要把旧值原样送回去，不能顺手带上别的字段。 */
function quickFieldsOf(track: Track): TrackQuickFields {
  return {
    stage_note: track.stage_note,
    next_action: track.next_action,
    next_action_date: track.next_action_date,
  };
}

export function useTrackQuickEdit({ onChanged }: TrackQuickEditOptions): TrackQuickEditApi {
  const toast = useToast();
  const [savingId, setSavingId] = useState<number | null>(null);
  // 同步的"在飞行中"标记：state 异步，挡不住双击（同一行会写两次、发两个撤销卡）。
  const inFlight = useRef<Set<number>>(new Set());

  const save = useCallback(
    async (track: Track, fields: TrackQuickFields): Promise<QuickSaveResult> => {
      const normalized: TrackQuickFields = {
        stage_note: fields.stage_note.trim(),
        next_action: fields.next_action.trim(),
        next_action_date: fields.next_action_date,
      };
      // 三个值都没动：直接关掉，不发一次明知无变化的请求（后端也会 no-op）。
      const before = quickFieldsOf(track);
      if (
        before.stage_note === normalized.stage_note &&
        before.next_action === normalized.next_action &&
        before.next_action_date === normalized.next_action_date
      ) {
        return { ok: true };
      }
      // 这一行已在提交中：连点不产生第二次写入。
      if (inFlight.current.has(track.id)) return { ok: false };
      inFlight.current.add(track.id);
      setSavingId(track.id);
      try {
        await patchTrackQuickFields(track.id, normalized);
        await onChanged();
        toast.undo(
          t("trackerUi.quick.saved"),
          {
            label: t("toast.undo.label"),
            onClick: async () => {
              try {
                await patchTrackQuickFields(track.id, before);
                await onChanged();
                toast.success(t("trackerUi.quick.undone"));
              } catch {
                // 撤销失败要说清楚（这条记录现在停在新值），不要静默吞掉。
                toast.error(t("trackerUi.quick.undoFailed"));
              }
            },
          },
          // 同一行连续保存只留一张卡：key 绑在行 id 上。
          { key: `track-quick-${track.id}` },
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : t("trackerUi.quick.saveFailed"),
        };
      } finally {
        inFlight.current.delete(track.id);
        setSavingId((current) => (current === track.id ? null : current));
      }
    },
    [onChanged, toast],
  );

  return { savingId, save };
}
