// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「质量检测」面板（Q3）：文本检查 / 风险扫描 / ATS 检测三合一。
 *
 * 为什么从详情弹层里搬出来：`ExternalResumeDetailDrawer` 已经贴着 500 行硬闸门，而质量检测
 * 自带三套状态（文本检查的加载缓存、风险扫描的模块 store、ATS 的按需检测）——留在抽屉里
 * 既顶行数，也让"改一个字要动整个弹层"。
 *
 * 三件事的边界各不相同，别混：
 * - **文本检查**：纯规则、按"当前文件"缓存（`file_id` 变即重取），打开这一页就有结论；
 * - **风险扫描**：可能调模型，挂载不发请求，用户点「开始扫描」才走 `/ai-tasks`；
 * - **ATS 检测**：纯本地可证明的 `format` / `keyword` 两项，**不展示信息位置**（外部只有
 *   一段纯文本，没有可靠依据），无 JD 时总分为 `None`，界面显示「—」。
 *
 * 看历史版本时整页只给一条提示：结论与检测都只对"当前版本"成立，沿用旧结果会误导。
 */
import { Alert, Tabs } from "antd";
import { checkExternalResumeAts, getExternalResumeAnalysis } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useApi } from "../../../hooks/useApi";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import AtsCheckPanel from "../preview/AtsCheckPanel";
import ResumeRiskPanel from "../preview/ResumeRiskPanel";
import { ExternalResumeCheckList } from "./ExternalResumeCheckList";

interface Props {
  record: ExternalResumeDetail;
  /** 正在看的历史版本 id；非 null 时整页只提示"结论只对当前版本成立"。 */
  revisionId: number | null;
}

export default function ExternalResumeQualityPanel({ record, revisionId }: Props) {
  useLocale();
  const canCheck = revisionId === null && record.has_text;
  // `file_id` 进 deps：改字 / 恢复版本都会换文件，结论必须按新正文重取（不能复用旧 slot）。
  const { data, loading, error, reload } = useApi(
    () => getExternalResumeAnalysis(record.id),
    [record.id, record.file_id, canCheck],
    {
      enabled: canCheck,
      refreshOnRequest: false,
    },
  );

  if (revisionId !== null) {
    return <Alert type="info" showIcon title={t("resumesPage.external.revisionCheckNotice")} />;
  }

  if (!record.has_text) {
    return (
      <Alert
        type="warning"
        showIcon
        title={t("resumesPage.external.textEmpty")}
        description={t("resumesPage.external.checkNoText")}
      />
    );
  }

  const textCheck = () => {
    // 错误要排在 loading 前面：失败时 `data` 永远是 `undefined`，先判 loading 会
    // 把「请求失败」渲染成永不结束的转圈，用户连重试入口都看不到。
    if (error) {
      return <ErrorState description={error} onRetry={() => void reload()} />;
    }
    if (loading || data === undefined) {
      return <LoadingBlock tip={t("resumesPage.external.checkLoading")} />;
    }
    if (data.warnings.length > 0) {
      return <Alert type="warning" showIcon title={data.warnings[0]} />;
    }
    return <ExternalResumeCheckList analysis={data} />;
  };

  return (
    <div data-testid="external-quality-tabs">
      <Tabs
        items={[
          {
            key: "text",
            label: t("externalEdit.quality.tabText"),
            children: <div data-testid="external-quality-text">{textCheck()}</div>,
          },
          {
            key: "risk",
            label: t("externalEdit.quality.tabRisk"),
            children: (
              <ResumeRiskPanel
                resumeId={record.id}
                scope="external"
                contentSignature={`${record.file_id}:${record.text_chars}`}
              />
            ),
          },
          {
            key: "ats",
            label: t("externalEdit.quality.tabAts"),
            children: (
              <div data-testid="external-quality-ats">
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  title={t("externalEdit.quality.atsNotice")}
                />
                <AtsCheckPanel
                  resumeId={record.id}
                  jobId={record.job_id ?? undefined}
                  runCheck={(jdText) => checkExternalResumeAts(record.id, jdText)}
                  hiddenCategories={["position"]}
                />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
