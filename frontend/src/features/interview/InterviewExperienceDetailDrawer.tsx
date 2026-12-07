// SPDX-License-Identifier: Apache-2.0
/**
 * 面经详情（Q11）：面经专用的阅读型抽屉。
 *
 * 为什么不复用通用 `RecordDetailDrawer`：那是「字段表 + 正文区」的表单回显形态，
 * 而面经是**要读的长文**——字段表把公司/岗位/难度拆成三行回显，标题、轮次 Tag、用户标签
 * 互相重复（「HR面」出现两次），编辑按钮还跟在滚动内容末尾。
 *
 * 这里只服务面经：Hero 元信息（来源 + 轮次 + 日期 + 难度）、正文阅读块、真实问题卡片、
 * 吸底「编辑」。内推 / 资料箱 / 提醒 / 知识库仍用通用抽屉，零改动。
 */
import { EditOutlined } from "@ant-design/icons";
import { Button, Drawer, Space, Tag, Typography } from "antd";
import EmptyState from "../../components/common/EmptyState";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { experienceRoundTypeLabelKey, experienceSourceLabelKey } from "../../i18n/enum/interview";
import type { InterviewExperience } from "../../types";
import { formatDateTime } from "../../utils/format";
import "./interviewExperienceDetail.css";

/** 抽屉宽度：比通用抽屉（520）宽一档，长正文的每行字数才落在可读区间。 */
const DETAIL_WIDTH = 600;

interface Props {
  open: boolean;
  detail: InterviewExperience | null;
  /** 关联岗位名（面板按 `detail.job_id` 从候选池查）；查不到就不渲染这一行，不显示 "-"。 */
  jobLabel?: string;
  onClose: () => void;
  onEdit: (detail: InterviewExperience) => void;
}

export default function InterviewExperienceDetailDrawer({
  open,
  detail,
  jobLabel,
  onClose,
  onEdit,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后抽屉不重渲染。
  useLocale();

  // 关闭时面板已把 detail 置空：渲染一个关闭态的空抽屉，避免读 undefined。
  if (!detail) {
    return (
      <Drawer
        open={false}
        placement="right"
        size={DETAIL_WIDTH}
        onClose={onClose}
        destroyOnHidden
      />
    );
  }

  const sourceKey = experienceSourceLabelKey(detail.source);
  const roundKey = experienceRoundTypeLabelKey(detail.round_type);
  const sourceLabel = sourceKey ? t(sourceKey) : detail.source;
  const roundLabel = detail.round_type ? (roundKey ? t(roundKey) : detail.round_type) : "";
  // 元信息一次排完：轮次、日期、难度用 `·` 连接，来源单独做 Tag。
  const metaParts = [roundLabel, detail.interview_date, detail.difficulty].filter(Boolean);
  // 用户标签只过滤与元信息**逐字相同**的项（聊天记录里第二个「HR面」就是轮次本身）。
  // 不做子串匹配：那会误删「广州」这类真实标签。
  const metaTexts = new Set([sourceLabel, ...metaParts]);
  const tags = detail.tags.filter((tag) => !metaTexts.has(tag));
  const content = detail.content ?? "";
  const hasContent = content.trim().length > 0;
  const questions = detail.questions;
  const isEmpty = !hasContent && questions.length === 0;
  const subtitle = [detail.company, detail.position].filter(Boolean).join(" · ");

  return (
    <Drawer
      className="interview-exp-detail"
      title={t("interviewExperience.detail.title")}
      placement="right"
      size={DETAIL_WIDTH}
      open={open}
      onClose={onClose}
      destroyOnHidden
      footer={
        <div className="interview-exp-detail-footer">
          <Button type="primary" icon={<EditOutlined />} onClick={() => onEdit(detail)}>
            {t("interviewExperience.action.edit")}
          </Button>
        </div>
      }
    >
      <div className="interview-exp-detail-hero">
        <div className="interview-exp-detail-meta">
          <Tag color="geekblue">{sourceLabel}</Tag>
          {metaParts.length > 0 && <span>{metaParts.join(" · ")}</span>}
        </div>
        {/* 主标题是标题栏之外唯一的语义化标题：读屏从这里接续「面经详情」。 */}
        <Typography.Title level={4} className="interview-exp-detail-title">
          {detail.title || t("interviewExperience.untitled")}
        </Typography.Title>
        {subtitle && <div className="interview-exp-detail-subtitle">{subtitle}</div>}
        {tags.length > 0 && (
          <Space size={6} wrap className="interview-exp-detail-tags">
            {tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </Space>
        )}
        {jobLabel && (
          <div className="interview-exp-detail-job">
            <span className="interview-exp-detail-job-label">
              {t("interviewExperience.field.job")}
            </span>
            <Typography.Text
              type="secondary"
              ellipsis={{ tooltip: jobLabel }}
              className="interview-exp-detail-job-value"
            >
              {jobLabel}
            </Typography.Text>
          </div>
        )}
      </div>

      {isEmpty ? (
        // 正文与问题都空：只留一句说明，不摆两个空分区标题。
        <EmptyState inline description={t("common.recordDetail.empty")} />
      ) : (
        <>
          {hasContent && (
            <section className="interview-exp-detail-section">
              <div className="interview-exp-detail-section-title">
                {t("interviewExperience.detail.content")}
              </div>
              <div className="interview-exp-detail-content">{content}</div>
            </section>
          )}
          {questions.length > 0 && (
            <section className="interview-exp-detail-section">
              <div className="interview-exp-detail-section-title">
                {t("interviewExperience.section.questions", { count: questions.length })}
              </div>
              {/* 保留 <ol>/<li> 的列表语义；序号徽标对读屏隐藏，避免"1 1 问题"重复念。 */}
              <ol className="interview-exp-detail-questions">
                {questions.map((question, index) => (
                  <li className="interview-exp-detail-question" key={`${question}-${index}`}>
                    <span className="interview-exp-detail-index" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="interview-exp-detail-question-text">{question}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <div className="interview-exp-detail-times">
            {t("interviewExperience.detail.createdUpdated", {
              created: formatDateTime(detail.created_at),
              updated: formatDateTime(detail.updated_at),
            })}
          </div>
        </>
      )}
    </Drawer>
  );
}
