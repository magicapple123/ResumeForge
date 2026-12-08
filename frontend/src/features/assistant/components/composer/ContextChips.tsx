// SPDX-License-Identifier: Apache-2.0
/**
 * 输入区的关联上下文（岗位 / 简历）：**只渲染已选的 chip**。
 *
 * R06-A：未选时那枚「+ 关联岗位或简历」虚线按钮删掉了——入口统一收到工具栏最左的 `+`
 * 面板（`composer/AddMenu.tsx`）。这里只剩"已经关联了什么"的可读反馈 + 一键取消。
 *
 * F36：取数与标题口径下沉到 `useAssistantContextRefs`（页面持有），这里只负责显示——
 * 发送时页面要用同一份标题做乐观气泡的「本轮引用」快照，两处各算一次迟早不一致。
 *
 * #12：岗位 / 简历都可多选，每份各一枚 chip，点 × 只移除那一份。
 *
 * 都没选时返回 `null`：父容器是 `display: grid; gap: 12px`，渲染一个空 div 会白多
 * 一行间距（空对话里最显眼的就是这种空档）。
 */

import { CloseOutlined, LinkOutlined } from "@ant-design/icons";
import { Button, Tag } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";

interface Props {
  jobIds: number[];
  /** T29：简历用复合引用（`internal:12` / `external:7`），空数组 = 没选。 */
  resumeRefs: string[];
  jobLabels: string[];
  resumeLabels: string[];
  onJobIdsChange: (ids: number[]) => void;
  onResumeRefsChange: (refs: string[]) => void;
  /** 邮件中心「交给投投分析」带入的邮件上下文（只读 chip，可移除）。 */
  mailContextLabel?: string;
  onClearMailContext?: () => void;
}

export default function ContextChips({
  jobIds,
  resumeRefs,
  jobLabels,
  resumeLabels,
  onJobIdsChange,
  onResumeRefsChange,
  mailContextLabel,
  onClearMailContext,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();

  if (jobIds.length === 0 && resumeRefs.length === 0 && !mailContextLabel) return null;

  const removeJob = (id: number) => onJobIdsChange(jobIds.filter((item) => item !== id));
  const removeResume = (ref: string) =>
    onResumeRefsChange(resumeRefs.filter((item) => item !== ref));

  return (
    <div className="assistant-context-chips">
      {jobIds.map((id, index) => (
        <Tag key={id} className="assistant-context-chip" icon={<LinkOutlined />}>
          <span className="assistant-context-chip-text">{jobLabels[index]}</span>
          <Button
            type="text"
            size="small"
            className="assistant-context-chip-close"
            aria-label={t("assistantComposer.context.removeJob")}
            icon={<CloseOutlined />}
            onClick={() => removeJob(id)}
          />
        </Tag>
      ))}
      {resumeRefs.map((ref, index) => (
        <Tag key={ref} className="assistant-context-chip" icon={<LinkOutlined />}>
          <span className="assistant-context-chip-text">{resumeLabels[index]}</span>
          <Button
            type="text"
            size="small"
            className="assistant-context-chip-close"
            aria-label={t("assistantComposer.context.removeResume")}
            icon={<CloseOutlined />}
            onClick={() => removeResume(ref)}
          />
        </Tag>
      ))}
      {mailContextLabel ? (
        <Tag className="assistant-context-chip" icon={<LinkOutlined />}>
          <span className="assistant-context-chip-text">{mailContextLabel}</span>
          <Button
            type="text"
            size="small"
            className="assistant-context-chip-close"
            aria-label={t("assistantComposer.mailContext.removeAria")}
            icon={<CloseOutlined />}
            onClick={onClearMailContext}
          />
        </Tag>
      ) : null}
    </div>
  );
}
