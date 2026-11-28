// SPDX-License-Identifier: Apache-2.0
/**
 * 深链 `?reminder=N` 的详情抽屉（整改 #18）。
 *
 * 旧实现把整个提醒面板弹出来只为了取数（后端没有单条查询，只能拉列表），用户从首页
 * 「近期提醒」点进来会同时看到面板 + 抽屉两层。现在后端有 `GET /api/reminders/{id}`，
 * 这里只取这一条、只开抽屉；**面板一个像素都不出现**。
 *
 * 四个出口都回报宿主、由宿主清掉 URL 参数：
 * - 关闭 / 完成 → 停在求职进度页，什么都不留；
 * - 编辑 → 宿主打开面板并直接进入这一条的编辑态（用户主动点的，弹面板可预期）；
 * - 「查看全部提醒」→ 宿主打开面板（唯一主动开面板的入口）；
 * - 取不到（已软删）→ 提示原因并清参数，不给空抽屉。
 */
import { App } from "antd";
import { useEffect, useRef, useState } from "react";
import { getReminder, updateReminder } from "../../api/reminders";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Reminder } from "../../types";
import { useJobSearchSelect, useTrackSearchSelect } from "../../hooks/remoteSearchOptions";
import { useResumeRefSelect } from "../../hooks/useResumeRefSelect";
import ReminderDetailDrawer from "./ReminderDetailDrawer";
import {
  linkedLabelOf,
  reminderResumeHref,
  reminderResumeLabel,
  reminderResumeValue,
} from "./reminderResumeLink";

interface Props {
  reminderId: number;
  /** 关闭（× / 完成 / 查无此条）：宿主清掉 `reminder` 参数。 */
  onClose: () => void;
  /** 转编辑：宿主打开面板并让它进入这一条的编辑态。 */
  onEdit: (id: number) => void;
  /** 「查看全部提醒」：宿主打开面板。 */
  onViewAll: () => void;
}

export default function ReminderDeepLinkDetail({ reminderId, onClose, onEdit, onViewAll }: Props) {
  useLocale();
  const { message } = App.useApp();
  // 关联对象只回查显示名（与面板同口径）：抽屉不自己拉列表，只按 id 补候选。
  const trackSelect = useTrackSearchSelect();
  const jobSelect = useJobSearchSelect();
  const resumeSelect = useResumeRefSelect();
  const [detail, setDetail] = useState<Reminder | null>(null);
  const [busy, setBusy] = useState(false);
  // 宿主的 onClose 每次渲染都是新引用：放进 ref，取数 effect 只跟随 reminderId。
  // 否则一次 setDetail 就会让 effect 重跑，进而反复取数 / 反复 toast。
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    let cancelled = false;
    void getReminder(reminderId)
      .then((row) => {
        if (!cancelled) setDetail(row);
      })
      .catch(() => {
        if (cancelled) return;
        message.warning(t("trackerPage.reminder.notFound"));
        closeRef.current();
      });
    return () => {
      cancelled = true;
    };
  }, [reminderId, message]);

  useEffect(() => {
    if (!detail) return;
    void trackSelect.ensure(detail.track_id);
    void jobSelect.ensure(detail.job_id);
    void resumeSelect.ensure(reminderResumeValue(detail), detail.external_resume_name);
    // hook 的回调引用稳定，只跟随详情目标变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const markDone = () => {
    if (!detail || busy) return;
    setBusy(true);
    void updateReminder(detail.id, { status: "done" })
      .then(() => {
        message.success(t("homePage.reminders.toast.done"));
        onClose();
      })
      .catch(() => message.error(t("reminder.toast.updateFailed")))
      .finally(() => setBusy(false));
  };

  const resumeLabel = detail
    ? reminderResumeLabel(detail, resumeSelect.textOfRef(reminderResumeValue(detail)))
    : undefined;

  return (
    <ReminderDetailDrawer
      detail={detail}
      trackLabel={linkedLabelOf(trackSelect.options, detail?.track_id)}
      jobLabel={linkedLabelOf(jobSelect.options, detail?.job_id)}
      resumeLabel={resumeLabel}
      resumeHref={detail ? reminderResumeHref(detail) : undefined}
      onMarkDone={markDone}
      onEdit={() => {
        if (detail) onEdit(detail.id);
      }}
      onViewAll={onViewAll}
      onClose={onClose}
    />
  );
}
