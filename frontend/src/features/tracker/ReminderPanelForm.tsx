// SPDX-License-Identifier: Apache-2.0
/**
 * 提醒新建 / 编辑表单弹窗（#02 拆分）：`FormModal` + `ReminderFormFields` 的薄外壳。
 *
 * 提交动作仍在 `ReminderPanel`（成功后要整表重拉），这里只负责弹窗骨架与字段注入；
 * 拆出去是为了把面板压回单文件 500 行预算内。
 */
import FormModal from "../../components/common/FormModal";
import ReminderFormFields, { type ReminderForm } from "./ReminderFormFields";
import type { FormInstance } from "antd";
import type { useJobSearchSelect, useTrackSearchSelect } from "../../hooks/remoteSearchOptions";
import type { useResumeRefSelect } from "../../hooks/useResumeRefSelect";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface ReminderPanelFormProps {
  open: boolean;
  editing: boolean;
  saving: boolean;
  taskCardsEnabled: boolean | null;
  form: FormInstance<ReminderForm>;
  trackSelect: ReturnType<typeof useTrackSearchSelect>;
  jobSelect: ReturnType<typeof useJobSearchSelect>;
  resumeSelect: ReturnType<typeof useResumeRefSelect>;
  onCancel: () => void;
  onSubmit: () => void;
}

export default function ReminderPanelForm({
  open,
  editing,
  saving,
  taskCardsEnabled,
  form,
  trackSelect,
  jobSelect,
  resumeSelect,
  onCancel,
  onSubmit,
}: ReminderPanelFormProps) {
  useLocale();
  return (
    <FormModal
      title={editing ? t("reminder.modal.edit") : t("reminder.action.create")}
      open={open}
      onCancel={onCancel}
      onSubmit={onSubmit}
      submitting={saving}
      okText={t("reminder.modal.save")}
      width={520}
    >
      <ReminderFormFields
        form={form}
        editing={editing}
        taskCardsEnabled={taskCardsEnabled}
        trackSelect={trackSelect}
        jobSelect={jobSelect}
        resumeSelect={resumeSelect}
      />
    </FormModal>
  );
}
