// SPDX-License-Identifier: Apache-2.0
/**
 * 历史版本正文按需提取（T12）：未取到 / 失败 / 无文字层三态都要说清。
 *
 * 从 `ExternalResumeDetailDrawer` 拆出：抽屉本身贴 500 行预算，这段是独立的按需加载
 * 小组件，搬走后抽屉只留弹层骨架与页签编排。
 */
import { Alert } from "antd";
import { useEffect, useState } from "react";
import { getExternalResumeRevisionText } from "../../../api/externalResumes";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export interface RevisionTextViewProps {
  resumeId: number;
  revisionId: number;
}

/** 历史版本正文按需提取：未取到 / 失败 / 无文字层三态都要说清（T12）。 */
export function ExternalResumeRevisionTextView({ resumeId, revisionId }: RevisionTextViewProps) {
  useLocale();
  const [state, setState] = useState<{
    id: number;
    text: string;
    error: string;
    loading: boolean;
  }>({ id: revisionId, text: "", error: "", loading: true });

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 入参 revisionId 变化时重置首读状态，懒加载组件同口径
    setState({ id: revisionId, text: "", error: "", loading: true });
    void getExternalResumeRevisionText(resumeId, revisionId)
      .then((next) => {
        if (cancelled) return;
        setState({ id: revisionId, text: next.text, error: "", loading: false });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          id: revisionId,
          text: "",
          error: error instanceof Error ? error.message : t("externalEdit.versionView.textFailed"),
          loading: false,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId, revisionId]);

  if (state.error) {
    return <ErrorState description={state.error} />;
  }
  if (state.loading) {
    return <LoadingBlock tip={t("externalEdit.versionView.textLoading")} />;
  }
  if (state.text.trim().length === 0) {
    return <Alert type="warning" showIcon title={t("externalEdit.versionView.noText")} />;
  }
  return (
    <pre
      data-testid="external-revision-text"
      style={{
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        margin: 0,
        fontFamily: "inherit",
        fontSize: 13,
        lineHeight: 1.7,
      }}
    >
      {state.text}
    </pre>
  );
}

export default ExternalResumeRevisionTextView;
