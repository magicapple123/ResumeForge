// SPDX-License-Identifier: Apache-2.0
/** 题库生成参数表单：补充要求、每类题量、难度、是否参考个人资料。
 *
 * 抽成独立组件的原因：面板本体已贴近 500 行预算，参数表单的受控值与排布自成一块；
 * 这里只持有状态与回调，提交载荷由面板拼装。
 */
import { Input, Segmented, Space, Switch, Typography } from "antd";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { QuestionBankDifficulty, QuestionBankPerType } from "../../types";

interface Props {
  disabled: boolean;
  requirements: string;
  onRequirementsChange: (value: string) => void;
  perType: QuestionBankPerType;
  onPerTypeChange: (value: QuestionBankPerType) => void;
  difficulty: QuestionBankDifficulty;
  onDifficultyChange: (value: QuestionBankDifficulty) => void;
  includeProfile: boolean;
  onIncludeProfileChange: (value: boolean) => void;
}

const PER_TYPE_OPTIONS: { value: QuestionBankPerType; label: MessageKey }[] = [
  { value: "few", label: "questionBankPanel.form.perType.few" },
  { value: "normal", label: "questionBankPanel.form.perType.normal" },
  { value: "many", label: "questionBankPanel.form.perType.many" },
];

const DIFFICULTY_OPTIONS: { value: QuestionBankDifficulty; label: MessageKey }[] = [
  // 三个难度值是与后端一致的协议值，显示名走下面的语言包 key，不翻译 value。
  { value: "简单", label: "questionBankPanel.form.difficulty.easy" }, // i18n-ok: 协议值
  { value: "中等", label: "questionBankPanel.form.difficulty.medium" }, // i18n-ok: 协议值
  { value: "困难", label: "questionBankPanel.form.difficulty.hard" }, // i18n-ok: 协议值
  { value: "", label: "questionBankPanel.form.difficulty.any" },
];

export default function QuestionBankGenerateForm({
  disabled,
  requirements,
  onRequirementsChange,
  perType,
  onPerTypeChange,
  difficulty,
  onDifficultyChange,
  includeProfile,
  onIncludeProfileChange,
}: Props) {
  // 模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  return (
    <Space
      orientation="vertical"
      style={{ width: "100%" }}
      size="middle"
      className="question-bank-generate-form"
    >
      <Space orientation="vertical" size={4}>
        <Typography.Text strong>{t("questionBankPanel.form.requirementsLabel")}</Typography.Text>
        <Input.TextArea
          rows={3}
          maxLength={2000}
          showCount
          disabled={disabled || undefined}
          value={requirements}
          onChange={(event) => onRequirementsChange(event.target.value)}
          placeholder={t("questionBankPanel.form.requirementsPlaceholder")}
        />
      </Space>
      <Space wrap size="middle" align="center">
        <Space orientation="vertical" size={4}>
          <Typography.Text strong>{t("questionBankPanel.form.perTypeLabel")}</Typography.Text>
          <Segmented
            size="small"
            disabled={disabled || undefined}
            value={perType}
            onChange={(next) => onPerTypeChange(next as QuestionBankPerType)}
            options={PER_TYPE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.label),
            }))}
          />
        </Space>
        <Space orientation="vertical" size={4}>
          <Typography.Text strong>{t("questionBankPanel.form.difficultyLabel")}</Typography.Text>
          <Segmented
            size="small"
            disabled={disabled || undefined}
            value={difficulty}
            onChange={(next) => onDifficultyChange(next as QuestionBankDifficulty)}
            options={DIFFICULTY_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.label),
            }))}
          />
        </Space>
        <Space orientation="vertical" size={4}>
          <Typography.Text strong>{t("questionBankPanel.form.includeProfile")}</Typography.Text>
          <Switch
            checked={includeProfile}
            disabled={disabled || undefined}
            onChange={onIncludeProfileChange}
          />
        </Space>
      </Space>
    </Space>
  );
}
