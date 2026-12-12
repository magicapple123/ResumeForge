// SPDX-License-Identifier: Apache-2.0
/**
 * 题库生成区左栏：目标岗位、面试简历并排，补充要求横跨两列。
 *
 * 数据与选中状态都在 `useQuestionBankMaterials` 里（题库、面试两处共用同一份），这里只负责
 * 排布。简历侧只有 `source === "record"` 才渲染下拉：否则会出现「上边选了记录、下边还留着
 * 上次粘贴的文本」，用户分不清哪份会被用。
 *
 * 岗位侧不再有「导入文件」：岗位的正经入口是岗位广场按链接导入，再给一个上传 JD 的入口
 * 只会让同一件事有两个入口（`allowFile={false}` 把整块来源开关去掉）。
 */
import { Input, Select, Typography } from "antd";
import {
  MaterialSourceField,
  MaterialSourceToggle,
} from "../../pages/interview/MaterialSourceField";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { useQuestionBankMaterials } from "./useQuestionBankMaterials";

const REQUIREMENTS_MAX = 2000;

interface Props {
  materials: ReturnType<typeof useQuestionBankMaterials>;
  disabled: boolean;
  requirements: string;
  onRequirementsChange: (value: string) => void;
}

export default function QuestionBankMaterialBar({
  materials,
  disabled,
  requirements,
  onRequirementsChange,
}: Props) {
  useLocale();
  return (
    <div className="qb-materials">
      <div className="qb-field">
        <div className="qb-field-label">
          <Typography.Text strong>{t("questionBankPanel.form.jobLabel")}</Typography.Text>
        </div>
        <Select
          allowClear
          style={{ width: "100%" }}
          placeholder={t("questionBankPanel.select.jobPlaceholder")}
          value={materials.jobId}
          onChange={materials.setJobId}
          disabled={disabled || undefined}
          {...materials.jobSelect.selectProps}
        />
        <MaterialSourceField
          kind="job"
          mode="record"
          material={null}
          disabled={disabled || undefined}
          allowFile={false}
          onModeChange={() => undefined}
          onMaterialChange={() => undefined}
        />
      </div>

      <div className="qb-field">
        <div className="qb-field-label">
          <Typography.Text strong>{t("questionBankPanel.form.resumeLabel")}</Typography.Text>
          <MaterialSourceToggle
            mode={materials.resumeSource}
            disabled={disabled}
            onChange={materials.setResumeSource}
          />
        </div>
        {materials.resumeSource === "record" && (
          <Select
            allowClear
            style={{ width: "100%" }}
            placeholder={t("questionBankPanel.select.resumePlaceholder")}
            value={materials.resumeValue}
            disabled={disabled || undefined}
            {...materials.resumeSelect.selectProps}
          />
        )}
        <MaterialSourceField
          kind="resume"
          mode={materials.resumeSource}
          material={materials.resumeMaterial}
          disabled={disabled || undefined}
          showSwitch={false}
          onModeChange={materials.setResumeSource}
          onMaterialChange={materials.setResumeMaterial}
        />
      </div>

      <div className="qb-notes">
        <div className="qb-field-label">
          <Typography.Text strong>{t("questionBankPanel.form.requirementsLabel")}</Typography.Text>
          <Typography.Text className="qb-optional">
            {t("questionBankPanel.form.requirementsOptional")}
          </Typography.Text>
        </div>
        <div className="qb-notes-editor">
          <Input.TextArea
            rows={3}
            maxLength={REQUIREMENTS_MAX}
            disabled={disabled || undefined}
            value={requirements}
            onChange={(event) => onRequirementsChange(event.target.value)}
            placeholder={t("questionBankPanel.form.requirementsPlaceholder")}
          />
          <span className="qb-notes-count">
            {requirements.length} / {REQUIREMENTS_MAX}
          </span>
        </div>
      </div>
    </div>
  );
}
