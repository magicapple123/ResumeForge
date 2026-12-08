// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心筛选栏的「外部简历 N」入口（清单 §1.3 第 3 条）。
 *
 * 单独成组件是为了避开 `ResumesPage` 的行数预算（改前 483/500）：入口自己取计数，
 * 页面只多一行 JSX。
 *
 * 计数用 `page_size: 1` 拿 `total`，**不拉全量**；每次挂载取一次——从子页返回时
 * `ResumesPage` 会重新挂载，上传/删除后数字自然刷新，不需要额外的失效机制。
 * 数量为 0 时按钮仍在（否则空态入口永远找不到），只是不带数字。
 */
import { Button } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import { listExternalResumes } from "../../api/externalResumes";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export default function ExternalResumeEntry() {
  useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { data } = useApi(() => listExternalResumes({ page_size: 1 }), []);
  const total = data?.total ?? 0;
  // 记下来源（pathname + search）：外部页的「返回简历中心」据此还原筛选/页码。
  // `location.search` 里已经有 keyword / job_id / page / page_size / sort，不用另存。
  const openExternal = () =>
    navigate("/resumes/external", {
      state: { from: location.pathname + location.search },
    });
  // 不额外挂 aria-label：可见文本「外部简历 5」本身就是最好的可访问名。
  // 曾试过「外部简历，共 5 份」，但 axe 的 label-content-name-mismatch（serious）
  // 要求可访问名包含可见文本，两个措辞对不上就会红。
  return (
    <Button onClick={openExternal}>
      {total > 0
        ? t("resumesPage.external.entryWithCount", { count: total })
        : t("resumesPage.external.entry")}
    </Button>
  );
}
