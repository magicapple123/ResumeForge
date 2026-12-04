// SPDX-License-Identifier: Apache-2.0
/**
 * 视觉结果的待审阅卡片（#17C / #8）。
 *
 * 为什么"必须审阅后才覆盖"：截图识别会读错数字与公司名，而草稿可能是用户已经改过的。
 * 所以这里永远并排显示「当前草稿」与「视觉识别」，点「应用」才写回，「放弃」什么都不动
 * ——原文字结果始终在草稿里，可回看。
 *
 * 每条结果**各自一张卡**（#8-3）：两条重抓同时待审阅时，卡片头各自写清岗位名与唯一来源，
 * 不会因为后返回的那条把前一条挤掉。应用后这张卡不消失，而是转成"已应用"摘要——
 * 手册要求把"因你改过而没被覆盖的字段"标在审阅结果里，卡一收就看不见了。
 *
 * 形态是**页内卡片**而不是再开一个弹窗：本弹窗同类容器已经有一个，叠层守卫不允许第二层。
 */
import { Button, Space, Tag, Tooltip, Typography } from "antd";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  buildVisualDiff,
  VISUAL_LONG_FIELDS,
  type VisualFieldKey,
  type VisualReview,
} from "./useVisualRecapture";

/** 字段 → 展示名。已迁移领域复用既有 key，避免同一实体出现两个中文名。 */
const FIELD_LABELS: Record<VisualFieldKey, MessageKey> = {
  title: "jobsImport.column.title",
  company: "jobsImport.column.company",
  location: "jobsImport.column.location",
  salary: "jobsImport.column.salary",
  job_type: "jobDetail.field.jobType",
  status: "jobDetail.field.status",
  posted_at: "jobsImport.column.postedAt",
  description: "jobDetail.section.description",
  requirements: "jobDetail.section.requirements",
  additional_info: "jobsImport.visual.field.additionalInfo",
};

const LONG_TEXT_LIMIT = 80;

/** 字段名兜底：`outcome.kept` 是 `string[]`，理论上有未知键时也不能让 `t()` 拿到 undefined。 */
function fieldLabel(field: string): MessageKey {
  return FIELD_LABELS[field as VisualFieldKey] ?? "jobsImport.column.title";
}

function shorten(field: string, value: string): string {
  if (!VISUAL_LONG_FIELDS.has(field)) return value;
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > LONG_TEXT_LIMIT ? `${flat.slice(0, LONG_TEXT_LIMIT)}…` : flat;
}

interface Props {
  review: VisualReview;
  onApply: () => void;
  onDiscard: () => void;
  /** 已应用的那张卡收起来（它已经完成使命）。 */
  onClose: () => void;
}

export function ImportUrlVisualReview({ review, onApply, onDiscard, onClose }: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const diffs = buildVisualDiff(review.current, review.result.row.data);
  const imageKb = Math.max(1, Math.round(review.result.image.bytes / 1024));
  const applied = review.outcome;

  return (
    <section className="jobs-import-visual" aria-label={t("jobsImport.visual.reviewTitle")}>
      <div className="jobs-import-visual-head">
        <Typography.Text strong>{t("jobsImport.visual.reviewTitle")}</Typography.Text>
        <Tag color={applied ? "green" : "gold"}>{review.label}</Tag>
        <Typography.Text type="secondary" className="jobs-import-hint">
          {t("jobsImport.visual.meta", {
            model: review.result.model,
            width: review.result.image.width,
            height: review.result.image.height,
            kb: imageKb,
          })}
        </Typography.Text>
      </div>
      <Tooltip title={review.url}>
        <Typography.Text type="secondary" className="jobs-import-visual-url">
          {review.url}
        </Typography.Text>
      </Tooltip>

      {applied ? (
        <>
          <Typography.Text type="secondary" className="jobs-import-hint">
            {t("jobsImport.visual.appliedKept", { count: applied.kept.length })}
          </Typography.Text>
          <ul className="jobs-import-visual-list">
            {applied.kept.map((field) => (
              <li key={field} className="jobs-import-visual-row is-kept">
                <span className="jobs-import-visual-label">{t(fieldLabel(field))}</span>
                <Typography.Text type="secondary" className="jobs-import-result-value">
                  {shorten(field, review.current[field] ?? "") || t("jobsImport.visual.noValue")}
                </Typography.Text>
                <Tag color="default">{t("jobsImport.visual.kept")}</Tag>
                <span />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <Typography.Text type="secondary" className="jobs-import-hint">
            {t("jobsImport.visual.reviewHint")}
          </Typography.Text>
          {diffs.length === 0 ? (
            <Typography.Text type="secondary">{t("jobsImport.visual.empty")}</Typography.Text>
          ) : (
            <ul className="jobs-import-visual-list">
              <li className="jobs-import-visual-row is-head" aria-hidden="true">
                <span className="jobs-import-visual-label">{t("jobsImport.visual.fieldName")}</span>
                <Typography.Text type="secondary">
                  {t("jobsImport.visual.fieldCurrent")}
                </Typography.Text>
                <Typography.Text type="secondary">
                  {t("jobsImport.visual.fieldVisual")}
                </Typography.Text>
                <span />
              </li>
              {diffs.map((diff) => (
                <li
                  key={diff.field}
                  className={
                    diff.same ? "jobs-import-visual-row is-same" : "jobs-import-visual-row"
                  }
                >
                  <span className="jobs-import-visual-label">{t(FIELD_LABELS[diff.field])}</span>
                  <Tooltip title={diff.current}>
                    <Typography.Text type="secondary" ellipsis>
                      {shorten(diff.field, diff.current) || t("jobsImport.visual.noValue")}
                    </Typography.Text>
                  </Tooltip>
                  <Tooltip title={diff.visual}>
                    <Typography.Text strong={!diff.same} ellipsis>
                      {shorten(diff.field, diff.visual)}
                    </Typography.Text>
                  </Tooltip>
                  {diff.same ? (
                    <Tag color="default">{t("jobsImport.visual.same")}</Tag>
                  ) : (
                    <Tag color="gold">{t("jobsImport.visual.changed")}</Tag>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {review.result.warnings.length > 0 ? (
        <ul className="job-recognition-warnings">
          {review.result.warnings.map((warning) => (
            <li key={warning}>
              <Typography.Text type="secondary">{warning}</Typography.Text>
            </li>
          ))}
        </ul>
      ) : null}

      <Space className="jobs-import-visual-actions" wrap>
        {applied ? (
          <Button onClick={onClose}>{t("jobsImport.visual.close")}</Button>
        ) : (
          <>
            <Button type="primary" onClick={onApply}>
              {t("jobsImport.visual.apply")}
            </Button>
            <Button onClick={onDiscard}>{t("jobsImport.visual.discard")}</Button>
          </>
        )}
      </Space>
    </section>
  );
}
