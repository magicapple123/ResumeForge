// SPDX-License-Identifier: Apache-2.0
/** 面试复盘第二步：答题思路 + 短板/追问（只读展示或编辑）+ 反向优化入口。
 *
 * 从 InterviewReviewPanel 拆出（Q3）。拆出去的是**整块答题思路卡**：它同时承担"展示模型
 * 结果"和"收集反向优化的两个输入"，与设定卡的状态互不相干，放在一起只会让两边都读不下去。
 *
 * 两种状态（Q13）：
 * - 历史查看态（`historyMode`）：短板/追问默认**只读列表**，点「编辑短板与追问」才出现输入框。
 *   历史详情不该长得像一张裸露的表单——用户是来复盘的，不是来填表的。
 * - 工作态（新建复盘）：两个输入框始终可编辑，用户正在录入，不需要只读/编辑切换。
 *
 * 无论哪种状态，手填的值**只用于本次「反向优化」**，不写回历史记录的 `analysis`；
 * 编辑态那句小字必须留着，否则用户改完切换记录发现丢失会以为功能坏了。
 */
import { SaveOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { Button, Card, Input, Space, Typography } from "antd";
import { useState } from "react";
import type { ReactNode } from "react";
import AbortButton from "../../components/common/AbortButton";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { OPTIMIZE_ITEM_LIMIT } from "./normalizeReview";
import type { InterviewAnalysis } from "../../types";

/** 只读展示：每行一条，空行过滤；一条都没有时给「未记录」，不留空白区。 */
function ReadOnlyLines({ label, text }: { label: string; text: string }) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return (
    <div style={{ marginBottom: 12 }}>
      <Typography.Text strong>{label}</Typography.Text>
      {lines.length > 0 ? (
        <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
          {lines.map((line, index) => (
            <li key={`${line}-${index}`}>{line}</li>
          ))}
        </ul>
      ) : (
        <div>
          <Typography.Text type="secondary">{t("interviewReview.inputs.empty")}</Typography.Text>
        </div>
      )}
    </div>
  );
}

export default function ReviewAnalysisCard({
  analysis,
  weaknessesText,
  followUpsText,
  onWeaknessesChange,
  onFollowUpsChange,
  truncated,
  canOptimize,
  optimizing,
  onOptimize,
  onAbort,
  resumeField,
  onSave,
  saving,
  resetKey,
  historyMode = false,
}: {
  analysis: InterviewAnalysis;
  /** 两个输入框的文本（`\n` 分隔）；空串表示"没填过"。 */
  weaknessesText: string;
  followUpsText: string;
  onWeaknessesChange: (text: string) => void;
  onFollowUpsChange: (text: string) => void;
  /** 超过后端 `MAX_OPTIMIZE_ITEMS`：已截断，提示用户而不是等 422。 */
  truncated: boolean;
  canOptimize: boolean;
  optimizing: boolean;
  onOptimize: () => void;
  onAbort: () => void;
  /** 历史查看态才在这里补一次简历来源；新建时的在设定卡里。 */
  resumeField?: ReactNode;
  /** 只有"刚生成的分析"才需要手点保存；历史记录已经是保存过的。 */
  onSave?: () => void;
  saving?: boolean;
  /** 切记录时重挂载输入框（自动高度的内部状态不跨记录）。 */
  resetKey: string | number;
  /** 历史查看态：短板/追问默认只读，点「编辑」才出输入框。 */
  historyMode?: boolean;
}) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const [editingInputs, setEditingInputs] = useState(false);
  // 进入编辑前的文本快照：取消时按它写回，所以只在"进入编辑"时取一次。
  const [snapshot, setSnapshot] = useState({ weaknesses: "", followUps: "" });

  // 切记录用渲染期守卫重置编辑态（Compiler 规范：不用 useEffect 里 setState）。
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setEditingInputs(false);
  }

  const startEditing = () => {
    setSnapshot({ weaknesses: weaknessesText, followUps: followUpsText });
    setEditingInputs(true);
  };
  const cancelEditing = () => {
    onWeaknessesChange(snapshot.weaknesses);
    onFollowUpsChange(snapshot.followUps);
    setEditingInputs(false);
  };

  const readOnly = historyMode && !editingInputs;

  return (
    <Card
      size="small"
      title={t("interviewReview.card.analysis")}
      extra={
        // 一个按钮同时作用于两个分区：分开两个小按钮反而让人以为它们各改各的。
        historyMode && !editingInputs ? (
          <Button type="link" size="small" onClick={startEditing}>
            {t("interviewReview.action.editInputs")}
          </Button>
        ) : null
      }
    >
      <Typography.Paragraph strong>{analysis.framework}</Typography.Paragraph>
      {analysis.key_points.length > 0 && (
        <>
          <Typography.Text strong>{t("interviewReview.section.keyPoints")}</Typography.Text>
          <ul>
            {analysis.key_points.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
      <div key={resetKey} style={{ marginTop: 8 }}>
        {readOnly ? (
          <>
            <ReadOnlyLines label={t("interviewReview.field.weaknesses")} text={weaknessesText} />
            <ReadOnlyLines label={t("interviewReview.field.followUps")} text={followUpsText} />
          </>
        ) : (
          <>
            <Typography.Text strong>{t("interviewReview.field.weaknesses")}</Typography.Text>
            <Input.TextArea
              aria-label={t("interviewReview.field.weaknesses")}
              value={weaknessesText}
              autoSize={{ minRows: 2, maxRows: 6 }}
              placeholder={t("interviewReview.placeholder.weaknesses")}
              onChange={(event) => onWeaknessesChange(event.target.value)}
              style={{ marginTop: 4, marginBottom: 12 }}
            />
            <Typography.Text strong>{t("interviewReview.field.followUps")}</Typography.Text>
            <Input.TextArea
              aria-label={t("interviewReview.field.followUps")}
              value={followUpsText}
              autoSize={{ minRows: 2, maxRows: 6 }}
              placeholder={t("interviewReview.placeholder.followUps")}
              onChange={(event) => onFollowUpsChange(event.target.value)}
              style={{ marginTop: 4 }}
            />
            {historyMode && (
              <>
                <Space wrap style={{ marginTop: 8 }}>
                  <Button size="small" type="primary" onClick={() => setEditingInputs(false)}>
                    {t("interviewReview.action.done")}
                  </Button>
                  <Button size="small" onClick={cancelEditing}>
                    {t("interviewReview.action.cancel")}
                  </Button>
                </Space>
                <div style={{ marginTop: 6 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t("interviewReview.editInputs.note")}
                  </Typography.Text>
                </div>
              </>
            )}
          </>
        )}
      </div>
      {truncated && (
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="warning">
            {t("interviewReview.optimize.truncated", { limit: OPTIMIZE_ITEM_LIMIT })}
          </Typography.Text>
        </div>
      )}
      {resumeField && <div style={{ marginTop: 12 }}>{resumeField}</div>}
      <Space wrap style={{ marginTop: 12 }}>
        <Button
          icon={<ThunderboltOutlined />}
          loading={optimizing}
          disabled={!canOptimize}
          onClick={onOptimize}
        >
          {t("interviewReview.action.optimize")}
        </Button>
        {optimizing && <AbortButton onClick={onAbort} />}
        {onSave && (
          <Button icon={<SaveOutlined />} loading={saving} onClick={onSave}>
            {t("interviewReview.action.save")}
          </Button>
        )}
        <Typography.Text type="secondary">{t("interviewReview.optimize.note")}</Typography.Text>
      </Space>
      {!canOptimize && (
        // 三档数据过去只由模型产出，历史记录里常常两个数组都空；
        // 说清"该怎么让它变可点"，而不是让用户对着灰按钮猜。
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="secondary">
            {t("interviewReview.optimize.needInput")}
          </Typography.Text>
        </div>
      )}
    </Card>
  );
}
