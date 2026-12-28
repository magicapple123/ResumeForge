// SPDX-License-Identifier: Apache-2.0
/**
 * 最近动态三卡：最近岗位 / 最近生成的简历 / 最近投出去的。
 * （自 HomePage 拆出，逐字搬运，行为等价。）
 */
import { Card, Col, Listy, Row, Space, Tag, Typography } from "antd";
import { ListyItem } from "../../components/common/ListyItem";
import EmptyState from "../../components/common/EmptyState";
import { Link } from "react-router-dom";
import { formatDateTime } from "../../utils/format";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export interface HomeLatestStats {
  latest_jobs: { id: number; title: string; company: string; created_at: string }[];
  latest_resumes: { id: number; title: string; created_at: string }[];
  latest_applications: {
    id: number;
    job_title: string;
    company: string;
    status: string;
    updated_at: string;
  }[];
}

export function LatestCards({
  stats,
  applicationHref = (item) => `/apply?tab=records&record=${item.id}`,
}: {
  stats: HomeLatestStats | undefined;
  /** Browser preview can point latest applications at its local tracker deep link. */
  applicationHref?: (item: HomeLatestStats["latest_applications"][number]) => string;
}) {
  // 本组件用模块级 t()，必须订阅语言变化。
  useLocale();
  return (
    <>
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card
            title={t("homePage.latest.jobs.title")}
            extra={<Link to="/jobs">{t("homePage.action.viewAll")}</Link>}
          >
            {(stats?.latest_jobs.length ?? 0) === 0 ? (
              <EmptyState inline description={t("homePage.latest.jobs.empty")} />
            ) : (
              <Listy
                items={stats?.latest_jobs ?? []}
                rowKey={(job) => job.id}
                itemRender={(job) => (
                  <ListyItem>
                    {/* #36：整行就是一个链接（标题不再单独套 <a>，避免嵌套），点公司/时间也导航。 */}
                    <Link className="latest-row" to={`/jobs?job_id=${job.id}`}>
                      <Space>
                        <span className="latest-row-title">{job.title}</span>
                        <Tag>{job.company}</Tag>
                        <Typography.Text type="secondary">
                          {formatDateTime(job.created_at)}
                        </Typography.Text>
                      </Space>
                    </Link>
                  </ListyItem>
                )}
              />
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title={t("homePage.latest.resumes.title")}
            extra={<Link to="/resumes">{t("homePage.action.viewAll")}</Link>}
          >
            {(stats?.latest_resumes.length ?? 0) === 0 ? (
              <EmptyState inline description={t("homePage.latest.resumes.empty")} />
            ) : (
              <Listy
                items={stats?.latest_resumes ?? []}
                rowKey={(resume) => resume.id}
                itemRender={(resume) => (
                  <ListyItem>
                    <Link className="latest-row" to={`/resumes?resume_id=${resume.id}`}>
                      <Space>
                        <span className="latest-row-title">{resume.title}</span>
                        <Typography.Text type="secondary">
                          {formatDateTime(resume.created_at)}
                        </Typography.Text>
                      </Space>
                    </Link>
                  </ListyItem>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>

      {(stats?.latest_applications.length ?? 0) > 0 && (
        <Card
          style={{ marginTop: 16 }}
          title={t("homePage.latest.applications.title")}
          extra={<Link to="/tracker">{t("homePage.action.viewProgress")}</Link>}
        >
          <Listy
            items={stats?.latest_applications ?? []}
            rowKey={(item) => item.id}
            itemRender={(item) => (
              <ListyItem>
                {/* 投递记录页新建了单条读取端点，所以这里带 record= 精确打开抽屉。 */}
                <Link className="latest-row" to={applicationHref(item)}>
                  <Space>
                    <span className="latest-row-title">
                      {item.job_title || t("homePage.latest.untitledJob")}
                    </span>
                    <Tag>{item.company}</Tag>
                    <Typography.Text type="secondary">
                      {formatDateTime(item.updated_at)}
                    </Typography.Text>
                  </Space>
                </Link>
              </ListyItem>
            )}
          />
        </Card>
      )}
    </>
  );
}
