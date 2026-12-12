// SPDX-License-Identifier: Apache-2.0
/** 台账草稿的行列表：勾选 + 三个可编辑字段。从 ClaimDraftModal 抽出来只为行数预算。 */
import { Checkbox, Input } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ClaimPayload } from "../../types";

export interface DraftRow {
  key: number;
  checked: boolean;
  payload: ClaimPayload;
}

interface Props {
  rows: DraftRow[];
  onToggle: (key: number, checked: boolean) => void;
  onChange: (key: number, patch: Partial<DraftRow["payload"]>) => void;
}

export default function ClaimDraftRows({ rows, onToggle, onChange }: Props) {
  // 模块级 t() 必须靠 useLocale 订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  return (
    <div className="claim-draft-list">
      {rows.map((row) => (
        <div key={row.key} className="claim-draft-row">
          <Checkbox
            checked={row.checked}
            onChange={(event) => onToggle(row.key, event.target.checked)}
          />
          <div className="claim-draft-fields">
            <Input
              value={row.payload.title}
              onChange={(event) => onChange(row.key, { title: event.target.value })}
              placeholder={t("claimDraftModal.placeholder.title")}
              maxLength={200}
            />
            <Input.TextArea
              rows={2}
              value={row.payload.source_fact}
              onChange={(event) => onChange(row.key, { source_fact: event.target.value })}
              placeholder={t("claimDraftModal.placeholder.sourceFact")}
            />
            <Input.TextArea
              rows={2}
              value={row.payload.candidate_wording}
              onChange={(event) => onChange(row.key, { candidate_wording: event.target.value })}
              placeholder={t("claimDraftModal.placeholder.candidateWording")}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
