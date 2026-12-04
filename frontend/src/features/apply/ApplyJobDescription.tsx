// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位正文三段（岗位描述 / 任职要求 / 其他招聘信息）——投递台「投递队列」与「投递记录」
 * 两个详情抽屉共用的一份渲染（问题 005）。
 *
 * 背景：两个抽屉此前只显示「岗位名 + 公司」，用户要看自己投的是什么岗，只能跳回岗位广场。
 * 现在两处都渲染本组件，**同一个 hook（`useQueueJobDetail`）+ 同一套段落结构**，不各写一份。
 *
 * 结构为什么长这样：段落的边框、底色、图标配色与正文换行沿用岗位广场的
 * `job-detail-text-section` / `job-detail-text`（`src/styles/jobs.css`），与
 * `features/jobs/JobDetailDrawer.tsx` 里的 `TextSection` 是同一套类名——同一个岗位在
 * 岗位广场与本页看起来一致，用户不用重新认一遍排版。`job-detail-text` 带
 * `white-space: pre-wrap`：JD 里的 `\n`（「1. 2. 3.」的分行）必须留住，塌行会连成一坨。
 *
 * 四种边界都由本组件吃掉，宿主抽屉只负责把它挂上去：
 * - 加载中：Skeleton（不留空白，也不假装"没有描述"）；
 * - 失败：一句原因 + 「重试」（重试就是同 jobId 再发一次）；
 * - `jobId` 为空：岗位已删除，**不发请求**，直说看不到；
 * - 三段全空：提示去岗位广场用「补齐详情」补抓，而不是一片空白。
 */
import { CheckCircleOutlined, FileTextOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { Alert, Button, Skeleton, Typography } from "antd";
import type { ReactNode } from "react";
import EmptyState from "../../components/common/EmptyState";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Job } from "../../types";
import { useQueueJobDetail } from "./useQueueJobDetail";
import "./applyJobDescription.css";

/**
 * 四种边界的提示文案都走语言包（`applyQueue.jobDetail.*`）：同一句话由队列抽屉与记录
 * 抽屉共用，中英必须同步；段落标题复用岗位广场的 `jobDetail.section.*`。
 */

/** 与 `jobs.css` 的 `--description` / `--requirements` / `--additional` 三个修饰类一一对应。 */
type SectionVariant = "description" | "requirements" | "additional";

interface JobTextSection {
  variant: SectionVariant;
  title: string;
  icon: ReactNode;
  /** 已 trim 的正文；空串表示这一段没采集到。 */
  text: string;
}

/**
 * 三段正文，空段直接剔掉（验收：空段不渲染，不留空标题）。
 *
 * 顺序固定「岗位描述 → 任职要求 → 其他招聘信息」：与岗位广场一致，也与 HR 写 JD 的顺序
 * 一致。备注（`note`）不在这里——那是用户自己写的笔记，属于岗位广场的编辑视角。
 */
function buildSections(job: Job): JobTextSection[] {
  const candidates: JobTextSection[] = [
    {
      variant: "description",
      title: t("jobDetail.section.description"),
      icon: <FileTextOutlined />,
      text: (job.description ?? "").trim(),
    },
    {
      variant: "requirements",
      title: t("jobDetail.section.requirements"),
      icon: <CheckCircleOutlined />,
      text: (job.requirements ?? "").trim(),
    },
    {
      variant: "additional",
      title: t("jobDetail.section.extra"),
      icon: <InfoCircleOutlined />,
      text: (job.additional_info ?? "").trim(),
    },
  ];
  return candidates.filter((section) => section.text !== "");
}

export default function ApplyJobDescription({
  jobId,
  className,
}: {
  /** 岗位 id；`null`（含旧响应缺这个键）= 岗位已删除，只剩标题快照，不发请求。 */
  jobId: number | null | undefined;
  /** 宿主附加的类名（记录抽屉里用来和下一段拉开间距）。 */
  className?: string;
}) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后段落标题停在旧文案。
  useLocale();
  const { job, loading, error, missing, reload } = useQueueJobDetail(jobId);

  // `jobId == null`（快照里就没有）与 404（后端说这个岗位没了）是同一种用户处境：
  // 都说「岗位已删除」，不给重试——重试只会再 404 一次。
  if (jobId == null || missing) {
    return <EmptyState inline description={t("applyQueue.jobDetail.deletedJob")} />;
  }

  if (loading) {
    return (
      <div className="apply-jd-loading" data-testid="apply-jd-loading">
        <Skeleton active title={false} paragraph={{ rows: 6 }} />
      </div>
    );
  }

  // `!job` 兜底：理论上 loading 为假且无错误时一定拿到 job，但状态机不靠这个假设。
  if (error || !job) {
    return (
      <div data-testid="apply-jd-error">
        <Alert
          type="error"
          showIcon
          title={t("applyQueue.jobDetail.loadFailed")}
          description={error || undefined}
          action={
            <Button size="small" onClick={reload} data-testid="apply-jd-retry">
              {t("applyQueue.jobDetail.action.retry")}
            </Button>
          }
        />
      </div>
    );
  }

  const sections = buildSections(job);
  if (sections.length === 0) {
    // 三段全空：这是"没采集到"，不是"这个岗位没有要求"——给一条能照做的下一步。
    return <EmptyState inline description={t("applyQueue.jobDetail.empty")} />;
  }

  return (
    <div
      className={`apply-jd-block${className ? ` ${className}` : ""}`}
      data-testid="apply-jd-block"
    >
      {sections.map((section) => (
        <section
          key={section.variant}
          className={`job-detail-text-section job-detail-text-section--${section.variant}`}
        >
          <div className="job-detail-section-heading">
            <span className="job-detail-section-icon">{section.icon}</span>
            <Typography.Text strong>{section.title}</Typography.Text>
          </div>
          {/* `job-detail-text` 带 pre-wrap：JD 里的 \n 必须留住，塌行会把「1. 2. 3.」连成一坨。 */}
          <Typography.Paragraph className="job-detail-text">{section.text}</Typography.Paragraph>
        </section>
      ))}
    </div>
  );
}
