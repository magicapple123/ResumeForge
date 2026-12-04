// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的筛选栏：新建 / 交付存档 / 外部简历入口、**公司**筛选、关键词筛选、
 * 岗位深链标签、排序复位与场景建议。
 *
 * 001（2026-12-04）：这一栏的筛选维度从「岗位」换成「公司」——用户找人写简历时想的是
 * "投给哪家公司"，而内部简历库里一个岗位通常只有一份，按岗位筛选等于挑一行。
 * 外部简历页仍然按岗位筛选（那里一家公司会有多份同岗位文件），两页有意不同。
 *
 * `?job_id=N` 深链（`/resumes?job_id=N`，从岗位页跳过来）仍然生效，但它**不再是**
 * 一个可选下拉：深链进来时在旁边显示一枚可清除的「岗位：X」标签，清除只删 `job_id`，
 * 不动公司 / 关键词 / 关联关系（它们是互相独立的维度）。标签里的岗位名按 id 回查，
 * 查不到（岗位进了回收站 / 真删了）就显示 `#id`——筛选照常生效，界面不自相矛盾。
 */
import { CloseOutlined } from "@ant-design/icons";
import { Button, Select, Space, Tag } from "antd";
import { useEffect, useState } from "react";
import { getJob } from "../../api/jobs";
import { FilterResetSlot } from "../../components/common/FilterResetSlot";
import ResumeCenterAiEntry from "../../features/career-scenarios/ResumeCenterAiEntry";
import ResumeScenarioSuggestion from "../../features/career-scenarios/ResumeScenarioSuggestion";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import CompanyFilterSelect, { type CompanyFilterValue } from "./CompanyFilterSelect";
import ExternalResumeEntry from "./ExternalResumeEntry";
import ResumeSearchInput from "./ResumeSearchInput";

/**
 * 岗位深链标签（`?job_id=`）：名称按 id 回查。
 *
 * 回查结果连带记下它对应的 id：换了个岗位就不该继续沿用旧名字。失败时降级成 `#id`，
 * 筛选仍然生效——不这么做，用户会看到"标签空白但列表是过滤过的"。
 */
function JobFilterTag({ jobId, onClear }: { jobId: number; onClear: () => void }) {
  useLocale();
  const [resolved, setResolved] = useState<{ id: number; label: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getJob(jobId)
      .then((job) => {
        if (cancelled) return;
        setResolved({ id: jobId, label: job.title || `#${jobId}` });
      })
      .catch(() => {
        if (cancelled) return;
        setResolved({ id: jobId, label: `#${jobId}` });
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const label = resolved && resolved.id === jobId ? resolved.label : `#${jobId}`;

  return (
    <Tag
      className="rf-job-filter-tag"
      data-testid="resume-job-filter-tag"
      closable
      closeIcon={<CloseOutlined aria-label={t("resumesPage.jobFilter.clear")} />}
      onClose={onClear}
    >
      {t("resumesPage.jobFilter.tag", { job: label })}
    </Tag>
  );
}

interface Props {
  keyword: string;
  /** `?job_id=` 深链的岗位（只读：本栏不再提供"选岗位"）。 */
  jobId: number | undefined;
  /** 公司筛选的当前值（`{ company }` / `{ empty: true }` / 未筛选）。 */
  companyFilter: CompanyFilterValue | undefined;
  hasJobFilter: boolean | undefined;
  /**
   * 当前排序是否已离开默认值——**由页面判定**，因为本页有两套排序（折叠视图的本地
   * 组级排序 / 平铺视图的服务端排序），哪个在屏幕上就复位哪个。筛选栏只负责"离开
   * 默认才出现复位按钮"，不认识排序状态本身。
   */
  sortChanged: boolean;
  onNewResume: () => void;
  onOpenArchive: () => void;
  onCompanyFilterChange: (next: CompanyFilterValue | undefined) => void;
  /** 清除 `?job_id=` 深链（只删这一个参数）。 */
  onJobFilterClear: () => void;
  onKeywordCommit: (keyword: string) => void;
  onHasJobFilterChange: (value: boolean | undefined) => void;
  onSortReset: () => void;
}

export default function ResumeFilterBar({
  keyword,
  jobId,
  companyFilter,
  hasJobFilter,
  sortChanged,
  onNewResume,
  onOpenArchive,
  onCompanyFilterChange,
  onJobFilterClear,
  onKeywordCommit,
  onHasJobFilterChange,
  onSortReset,
}: Props) {
  useLocale();
  return (
    <FilterResetSlot
      changed={sortChanged}
      hint={t("resume.sort.resetHint")}
      label={t("resumesPage.sort.reset")}
      onReset={onSortReset}
      bar={
        <Space wrap size={16} align="center" className="rf-filter-bar">
          <Button type="primary" onClick={onNewResume}>
            {t("resumesPage.page.newResume")}
          </Button>
          <ResumeCenterAiEntry />
          <Button onClick={onOpenArchive}>{t("resumesPage.page.deliveryArchive")}</Button>
          {/* 第 1 条：外部简历不再常驻本页，改为独立页入口（带数量）。 */}
          <ExternalResumeEntry />
          {/* 公司筛选只有一处表达（001）：下拉自己显示已选公司、自己带一个清除入口。 */}
          <CompanyFilterSelect value={companyFilter} onChange={onCompanyFilterChange} />
          {/* 岗位深链（`?job_id=`）仍生效，但只以只读标签出现、只清除自己。 */}
          {jobId !== undefined ? <JobFilterTag jobId={jobId} onClear={onJobFilterClear} /> : null}
          <ResumeSearchInput keyword={keyword} onCommit={onKeywordCommit} />
          <Select
            allowClear
            placeholder={t("resumesPage.filter.jobRelation")}
            aria-label={t("resumesPage.filter.jobRelationAria")}
            style={{ width: 140 }}
            value={hasJobFilter}
            onChange={onHasJobFilterChange}
            options={[
              { value: true, label: t("resumesPage.filter.hasJob") },
              { value: false, label: t("resumesPage.filter.general") },
            ]}
          />
          {/* A2 场景建议入口：悬停/点击才浮出说明，只提供入口，不调用模型、不按场景
              过滤任何已有简历。 */}
          <ResumeScenarioSuggestion />
        </Space>
      }
    />
  );
}
