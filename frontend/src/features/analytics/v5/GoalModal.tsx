// SPDX-License-Identifier: Apache-2.0
/**
 * 每周投递目标弹窗（V5）。
 *
 * 目标值存本数据集（0 = 取消目标，不是"目标为零次"）；保存失败就地反馈，不改旧值。
 * 弹窗带提交动作，蒙层点击不关闭；保存中忽略 Esc。
 */
import { useState } from "react";
import { App, Button, InputNumber, Modal } from "antd";
import { putAnalyticsWeeklyGoal } from "../../../api/analytics";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { currentWeekRange } from "./format";

const MAX_WEEKLY_GOAL = 100;

interface GoalModalProps {
  open: boolean;
  target: number;
  thisWeekCount: number;
  onClose: () => void;
  onSaved: (target: number) => void;
}

export default function GoalModal({
  open,
  target,
  thisWeekCount,
  onClose,
  onSaved,
}: GoalModalProps) {
  useLocale();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<number | null>(open ? target : null);
  const [saving, setSaving] = useState(false);

  const [prevOpen, setPrevOpen] = useState(open);

  // 每次从关到开时以服务端值为草稿，关闭后不残留上一次的输入。
  // 用「渲染期按上一次 open 调整 state」而不是 useEffect：同样在打开的那一帧重置草稿，
  // 但不会多一轮 effect→setState 的级联渲染（react-hooks/set-state-in-effect）。
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setDraft(target);
  }

  const range = currentWeekRange();

  const save = async () => {
    if (saving || draft === null) return;
    setSaving(true);
    try {
      const saved = Number(draft) || 0;
      await putAnalyticsWeeklyGoal(saved);
      message.success(t("analyticsPage.v5.goal.saved"));
      onSaved(saved);
      onClose();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("analyticsPage.v5.goal.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t("analyticsPage.v5.goal.title")}
      open={open}
      mask={{ closable: false }}
      onCancel={() => {
        if (!saving) onClose();
      }}
      footer={
        <Button
          type="primary"
          loading={saving}
          disabled={draft === null}
          onClick={() => void save()}
        >
          {t("analyticsPage.v5.goal.save")}
        </Button>
      }
    >
      <p>
        {t("analyticsPage.v5.goal.body", {
          month: new Date().getMonth() + 1,
          from: range.monday,
          to: range.sunday,
          count: thisWeekCount,
        })}
      </p>
      <InputNumber
        min={0}
        max={MAX_WEEKLY_GOAL}
        precision={0}
        value={draft}
        onChange={(value) => setDraft(Number(value) || 0)}
        aria-label={t("analyticsPage.v5.goal.inputLabel")}
        disabled={saving || undefined}
      />
      {"\u3000"}
      {t("analyticsPage.v5.goal.unit")}
      <p>{t("analyticsPage.v5.goal.zeroHint")}</p>
    </Modal>
  );
}
