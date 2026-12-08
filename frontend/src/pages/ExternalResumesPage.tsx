// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心 · 外部简历（独立页，清单 §1）。
 *
 * 为什么从简历中心拆出来：外部简历有自己的上传 / 预览 / 改字 / 检查链路，
 * 常驻挂在简历表格上方会把真正的主角挤出首屏，也让人误以为这是"第二套简历列表"。
 *
 * 版式约束（清单 §1.9，用户明确要求）：
 * - 页面标题**不放进 `Card title`**：antd v6 的 `.ant-card-head` 纵向内边距为 0，标题里
 *   放"标题 + 副标题"两行时文字会贴着卡片上边框（实测 1px）。标题行由
 *   `ExternalResumePanel` 的 `bare` 变体渲染在卡片**之外**，顶格问题从结构上不存在。
 * - 页面根节点不包 `<Card>`：`.app-content` 已有 `--rf-content-pad`，再套一层会出现
 *   "页内卡片贴页面边缘"的第二种顶格。
 *
 * 2026-11-10（07-1）：标题行连同上传按钮一起搬进面板（面板才知道列表是否为空，
 * 空列表时按钮只留 `EmptyState` 里那一颗）。本页只剩返回链接 + 面板。
 */
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button, Flex } from "antd";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ExternalResumeFilters } from "../features/external-resume/useExternalResumes";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import ExternalResumePanel from "./resumes/ExternalResumePanel";

export default function ExternalResumesPage() {
  useLocale();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawJobId = searchParams.get("job_id");
  const parsedJobId = Number(rawJobId);
  const filters: ExternalResumeFilters = {
    keyword: searchParams.get("keyword") ?? "",
    jobId:
      rawJobId && Number.isSafeInteger(parsedJobId) && parsedJobId > 0 ? parsedJobId : undefined,
  };
  const onFiltersChange = (next: ExternalResumeFilters) => {
    const params = new URLSearchParams(searchParams);
    const keyword = next.keyword?.trim() ?? "";
    if (keyword) params.set("keyword", keyword);
    else params.delete("keyword");
    if (next.jobId != null) params.set("job_id", String(next.jobId));
    else params.delete("job_id");
    setSearchParams(params, { replace: true });
  };
  /**
   * 返回简历中心：**去简历中心那个 URL**，不是"浏览器后退一步"。
   *
   * 外部简历的入口有六条以上（岗位 `?job_id=`、收藏 `?resume=`、提醒、助手、深链、侧栏），
   * 只有从简历中心进来时"退一步"才等于"回简历中心"——其它入口退一步会落到岗位广场或首页，
   * 与按钮文案不符。所以由入口（`ExternalResumeEntry`）把来源写进 `state.from`，这里只认它。
   *
   * `from` 的校验有三条：必须是字符串、必须指向简历中心（`/resumes` 本身或 `/resumes` 下的
   * 子路径/查询）、**不能是外部简历页自己**（否则点返回会在两个外部简历 URL 之间打转）。
   * 不满足就回落 `/resumes`：宁可丢筛选，也不能把人送去一个莫名其妙的地方。
   *
   * 用默认 `push`（不传 `replace`）：外部简历留在历史里，用户按浏览器后退还能回来。
   */
  const location = useLocation();
  const from = (location.state as { from?: unknown } | null)?.from;
  const goBack = () => {
    const target = typeof from === "string" ? from : "";
    const isResumesUrl =
      target === "/resumes" || target.startsWith("/resumes?") || target.startsWith("/resumes/");
    navigate(isResumesUrl && !target.startsWith("/resumes/external") ? target : "/resumes");
  };

  return (
    <Flex vertical gap={12}>
      {/* 纵向 flex 里按钮默认 stretch：不钉住左缘时整颗按钮横跨一行、文字居中，
          看起来像"标题上方飘着一行居中的链接"。 */}
      <Button
        type="link"
        size="small"
        style={{ alignSelf: "flex-start", paddingInline: 0 }}
        icon={<ArrowLeftOutlined aria-hidden />}
        onClick={goBack}
      >
        {t("resumesPage.external.back")}
      </Button>
      <ExternalResumePanel variant="bare" filters={filters} onFiltersChange={onFiltersChange} />
    </Flex>
  );
}
