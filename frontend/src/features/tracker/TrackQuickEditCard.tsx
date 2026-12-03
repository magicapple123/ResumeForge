// SPDX-License-Identifier: Apache-2.0
/**
 * 快速编辑卡（#13）：在进度行上就地改「阶段说明 / 下一步（含截止日期）」。
 *
 * 为什么是 Popover 而不是弹窗：这两项是行内的一两句话，改一次要开表单弹窗、找字段、
 * 保存，成本远高于价值；悬停行就能改，改完这一行还是这一行。
 *
 * 三条设计约束：
 *
 * 1. **一个专端点、三个字段**：保存只发 `PATCH /tracker/{id}/quick-fields`，不碰 status /
 *    简历关联 / 渠道 / 链接 / 投递日期——整份 PUT 会用本地旧快照覆盖别人刚改的字段。
 * 2. **可编辑文本必须是 `<button type="button">`**：行内文字原本是 `<span>`，直接挂 onClick
 *    键盘用户永远用不了；按钮还让读屏报出"这是可编辑的"，`aria-label` 里带上可见文字
 *    （`编辑阶段说明：一面已过`）——无障碍名必须含可见文字，否则 axe 判 name 不匹配。
 * 3. **选中文字不触发**：用户常在这行文字上划选复制（公司名、一句备注），mouseup 之后
 *    浏览器仍留着选区；此时若照常打开浮层，复制就被打断了。所以开浮层前看一次
 *    `window.getSelection()`。
 *
 * 本文件同时导出触发器（`TrackQuickEditTrigger`）与浮层内容（`TrackQuickEditCard`）：
 * 触发器只管"用哪个入口、给什么无障碍名"，内容只管三个输入框与保存。TrackCard 只维护
 * 一个 `focus`（哪一栏打开），三个入口共用本次会话的这同一张卡。
 */
import { Button, DatePicker, Input, Popover } from "antd";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Track } from "../../types";
import type { QuickSaveResult, TrackQuickFields } from "./useTrackQuickEdit";

/** 打开时聚焦哪一栏（由点的是哪个入口决定）。 */
export type QuickFocusField = "stage" | "next" | "date";

/**
 * 行级快速编辑绑定：TrackCard 只维护一个 `focus`，三处入口共用。
 *
 * `save` 缺省（只读复用，例如别的页面拿这一行做预览）时触发器退化成纯文本。
 */
export interface QuickEditBinding {
  enabled: boolean;
  focus: QuickFocusField | null;
  setFocus: (field: QuickFocusField | null) => void;
  saving: boolean;
  save?: (track: Track, fields: TrackQuickFields) => Promise<QuickSaveResult>;
}

interface CardProps {
  track: Track;
  initialFocus: QuickFocusField;
  saving: boolean;
  onSave: (fields: TrackQuickFields) => Promise<QuickSaveResult>;
  onCancel: () => void;
}

/**
 * 浮层内容：三个字段 + 保存/取消。
 *
 * 保存失败**不关闭**：错误留在卡里（用户输入还在），重试不用重新打字。
 * 成功由调用方负责关闭（它还要发撤销 Toast、刷新列表）。
 */
export function TrackQuickEditCard({ track, initialFocus, saving, onSave, onCancel }: CardProps) {
  // 模块级 t()：订阅语言变化，否则切语言后卡里的字段名停在旧文案。
  useLocale();
  const [stageNote, setStageNote] = useState(track.stage_note);
  const [nextAction, setNextAction] = useState(track.next_action);
  const [nextDate, setNextDate] = useState<Dayjs | null>(
    track.next_action_date ? dayjs(track.next_action_date) : null,
  );
  const [error, setError] = useState<string | null>(null);
  // 同步的提交标记：`saving` 是异步 state，双击时第二次已读到旧值。
  const submitting = useRef(false);
  const stageRef = useRef<ComponentRef<typeof Input>>(null);
  const nextRef = useRef<ComponentRef<typeof Input>>(null);
  const dateRef = useRef<ComponentRef<typeof DatePicker>>(null);

  // 点哪个入口就落在哪一栏：省掉"打开后再找一下输入框"的一步。
  useEffect(() => {
    if (initialFocus === "stage") stageRef.current?.focus();
    else if (initialFocus === "next") nextRef.current?.focus();
    else dateRef.current?.focus();
  }, [initialFocus]);

  const submit = async () => {
    if (submitting.current || saving) return;
    submitting.current = true;
    setError(null);
    const result = await onSave({
      stage_note: stageNote,
      next_action: nextAction,
      next_action_date: nextDate ? nextDate.format("YYYY-MM-DD") : "",
    });
    submitting.current = false;
    // 成功时调用方已经关闭浮层；只有失败要留在这里显示原因。
    if (!result.ok) setError(result.error ?? t("trackerUi.quick.saveFailed"));
  };

  const fields: { key: QuickFocusField; label: string; node: ReactNode }[] = [
    {
      key: "stage",
      label: t("trackerUi.quick.field.stageNote"),
      node: (
        <Input
          ref={stageRef}
          value={stageNote}
          maxLength={64}
          placeholder={t("trackerUi.quick.placeholder.stageNote")}
          onChange={(event) => setStageNote(event.target.value)}
          onPressEnter={() => void submit()}
        />
      ),
    },
    {
      key: "next",
      label: t("trackerUi.quick.field.nextAction"),
      node: (
        <Input
          ref={nextRef}
          value={nextAction}
          maxLength={255}
          placeholder={t("trackerUi.quick.placeholder.nextAction")}
          onChange={(event) => setNextAction(event.target.value)}
          onPressEnter={() => void submit()}
        />
      ),
    },
    {
      key: "date",
      label: t("trackerUi.quick.field.date"),
      node: (
        <DatePicker
          ref={dateRef}
          value={nextDate}
          format="YYYY-MM-DD"
          allowClear
          placeholder={t("trackerUi.quick.placeholder.date")}
          onChange={(value) => setNextDate(value)}
        />
      ),
    },
  ];

  return (
    <div
      className="track-quick-edit"
      role="group"
      aria-label={t("trackerUi.quick.dialogLabel", { name: track.company || track.title })}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      {fields.map((field) => (
        <label className="track-quick-field" key={field.key}>
          <span className="track-quick-field-label">{field.label}</span>
          {field.node}
        </label>
      ))}
      {error && (
        <div className="track-quick-error" role="alert">
          {error}
        </div>
      )}
      <div className="track-quick-actions">
        <Button size="small" autoInsertSpace={false} onClick={onCancel} disabled={saving}>
          {t("trackerUi.quick.cancel")}
        </Button>
        <Button
          size="small"
          type="primary"
          autoInsertSpace={false}
          loading={saving}
          disabled={saving}
          onClick={submit}
        >
          {t("trackerUi.quick.save")}
        </Button>
      </div>
    </div>
  );
}

/** 入口形态：两种"有内容"的文本（阶段说明 / 下一步）、日期 chip、两种空态虚线胶囊。 */
export type QuickTriggerVariant = "stage" | "next" | "chip" | "stageEmpty" | "nextEmpty";

const VARIANT_CLASS: Record<QuickTriggerVariant, string> = {
  // 复用 tracker-board.css 里已有的排版（颜色/字号/前置圆点），这里只补"它是个按钮"。
  stage: "track-stage-note track-quick-trigger",
  next: "track-card-next-text track-quick-trigger",
  chip: "track-card-date-chip track-quick-chip",
  stageEmpty: "track-quick-placeholder",
  nextEmpty: "track-quick-placeholder",
};

const VARIANT_FIELD: Record<QuickTriggerVariant, QuickFocusField> = {
  stage: "stage",
  next: "next",
  chip: "date",
  stageEmpty: "stage",
  nextEmpty: "next",
};

interface TriggerProps {
  quick: QuickEditBinding;
  track: Track;
  variant: QuickTriggerVariant;
  /** 记录名：空态胶囊的 aria 用它说明"改的是哪一行的哪一项"。 */
  name: string;
  children: ReactNode;
}

/**
 * 一个入口 = 一个受控 Popover + 一个原生按钮。
 *
 * `open` 由 TrackCard 的单一 `focus` 决定：三个入口互斥，不会同时挂两张卡。
 * 选中文字时**不打开**（`onOpenChange` 里先看选区）——用户是在复制，不是在编辑。
 */
export function TrackQuickEditTrigger({ quick, track, variant, name, children }: TriggerProps) {
  const { enabled, focus, setFocus, saving, save } = quick;
  const field = VARIANT_FIELD[variant];

  if (!enabled || !save) {
    // 只读复用：这里只是一个 `<span>`，点不开任何东西，所以带 `is-static` 让 CSS 把光标
    // 退回文本、并去掉"这里能改"的悬停下划线（#08：手形只给真正可点的入口）。
    return <span className={`${VARIANT_CLASS[variant]} is-static`}>{children}</span>;
  }

  const handleSave = async (fields: TrackQuickFields) => {
    const result = await save(track, fields);
    // 成功即关闭：撤销 Toast 与列表刷新由 hook 负责，这里只管这张卡。
    if (result.ok) setFocus(null);
    return result;
  };

  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      destroyOnHidden
      open={focus === field}
      onOpenChange={(next) => {
        // 正在划选这段文字：这次点击是复制的收尾动作，不是"要改它"。
        if (next && window.getSelection()?.toString()) return;
        setFocus(next ? field : null);
      }}
      content={
        <TrackQuickEditCard
          track={track}
          initialFocus={field}
          saving={saving}
          onSave={handleSave}
          onCancel={() => setFocus(null)}
        />
      }
    >
      <button
        type="button"
        className={VARIANT_CLASS[variant]}
        aria-haspopup="dialog"
        aria-expanded={focus === field}
        aria-label={
          variant === "stageEmpty"
            ? t("trackerUi.quick.aria.addStage", { name })
            : variant === "nextEmpty"
              ? t("trackerUi.quick.aria.addNext", { name })
              : variant === "stage"
                ? t("trackerUi.quick.aria.editStage", { text: track.stage_note })
                : variant === "next"
                  ? t("trackerUi.quick.aria.editNext", { text: track.next_action })
                  : t("trackerUi.quick.aria.editDate", { text: track.next_action_date })
        }
      >
        {children}
      </button>
    </Popover>
  );
}
