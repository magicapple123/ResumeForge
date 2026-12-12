// SPDX-License-Identifier: Apache-2.0
/** 题库生成参数表单（右栏）：每类题量、题目难度、是否参考个人资料，底部生成条。
 *
 * 抽成独立组件的原因：面板本体已贴近 500 行预算，参数表单的受控值与排布自成一块；
 * 这里只持有状态与回调，提交载荷由面板拼装。题量档位仍是后端协议值
 * `few / normal / many`（分别 3 / 5 / 8 题），界面只显示对应的题量文案。
 */
import { QuestionCircleOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { Button, Segmented, Switch, Tooltip } from "antd";
import AbortButton from "../../components/common/AbortButton";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { QuestionBankDifficulty, QuestionBankPerType } from "../../types";

/** 每类题量档位对应的题量（与后端 few=3 / normal=5 / many=8 对齐）；三类合计 = 题量 × 3。 */
const PER_TYPE_COUNT: Record<QuestionBankPerType, number> = {
  few: 3,
  normal: 5,
  many: 8,
};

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

interface Props {
  disabled: boolean;
  loading: boolean;
  perType: QuestionBankPerType;
  onPerTypeChange: (value: QuestionBankPerType) => void;
  difficulty: QuestionBankDifficulty;
  onDifficultyChange: (value: QuestionBankDifficulty) => void;
  includeProfile: boolean;
  onIncludeProfileChange: (value: boolean) => void;
  onGenerate: () => void;
  onStop: () => void;
}

export default function QuestionBankGenerateForm({
  disabled,
  loading,
  perType,
  onPerTypeChange,
  difficulty,
  onDifficultyChange,
  includeProfile,
  onIncludeProfileChange,
  onGenerate,
  onStop,
}: Props) {
  // 模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const perTypeCount = PER_TYPE_COUNT[perType];
  const estimateTotal = perTypeCount * 3;

  return (
    <div className="qb-settings">
      <div className="qb-setting-row">
        <span className="qb-setting-label">{t("questionBankPanel.form.perTypeLabel")}</span>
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
      </div>

      <div className="qb-setting-row">
        <span className="qb-setting-label">{t("questionBankPanel.form.difficultyLabel")}</span>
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
      </div>

      <div className="qb-setting-row">
        <span className="qb-setting-label">
          {t("questionBankPanel.form.includeProfile")}
          <Tooltip title={t("questionBankPanel.form.includeProfileTip")}>
            <Button
              type="text"
              aria-label={t("questionBankPanel.form.includeProfileTip")}
              className="qb-help"
              icon={<QuestionCircleOutlined />}
            />
          </Tooltip>
        </span>
        <Switch
          checked={includeProfile}
          disabled={disabled || undefined}
          onChange={onIncludeProfileChange}
        />
      </div>

      <div className="qb-bar">
        <div className="qb-estimate">
          {t("questionBankPanel.form.estimate", { count: estimateTotal })}
          <Tooltip title={t("questionBankPanel.form.estimateTip", { count: perTypeCount })}>
            <Button
              type="text"
              aria-label={t("questionBankPanel.form.estimateTip", { count: perTypeCount })}
              className="qb-help"
              icon={<QuestionCircleOutlined />}
            />
          </Tooltip>
        </div>
        <div className="qb-bar-actions">
          {loading && <AbortButton onClick={onStop} />}
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={loading}
            onClick={onGenerate}
          >
            {t("questionBankPanel.action.generate")}
          </Button>
        </div>
      </div>
    </div>
  );
}
