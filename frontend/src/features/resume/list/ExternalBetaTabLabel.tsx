// SPDX-License-Identifier: Apache-2.0
/**
 * 实验性页签的标签（Q4-B）：页签名 + Beta 徽标，Tooltip 说明"仍在测试阶段"。
 *
 * 抽成小组件：抽屉页签构造保持紧凑，两个 Beta 页签（编辑 / 历史版本）共用同一份口径，
 * 不会一处写"测试"、另一处写"不稳定"。
 */
import { Space, Tag, Tooltip } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export interface ExternalBetaTabLabelProps {
  /** 页签名（已由外层 `t()` 取好）。 */
  label: string;
}

export function ExternalBetaTabLabel({ label }: ExternalBetaTabLabelProps) {
  useLocale();
  return (
    <Tooltip title={t("externalEdit.beta.tooltip")}>
      <Space size={4} wrap={false}>
        <span>{label}</span>
        <Tag data-testid="beta-tag">{t("externalEdit.beta.tag")}</Tag>
      </Space>
    </Tooltip>
  );
}

export default ExternalBetaTabLabel;
