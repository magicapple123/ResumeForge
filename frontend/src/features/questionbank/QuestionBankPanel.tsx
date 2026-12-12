// SPDX-License-Identifier: Apache-2.0
/** 个性化题库（R-11）：基于岗位 + 简历 + 台账基线即时生成三类题。
 *
 * 只展示后端算好的题目，**即时计算、不落库**。生成成功后**自动保存**为历史（无需手点保存），
 * 也保留「保存题库」手动按钮。下方「历史题库」回看某次生成的三类题并可删除；点「查看详情」
 * 会用与刚生成时完全相同的渲染路径打开该条历史记录，「参考答案」按钮可点、生成结果写回同一条记录。
 *
 * 旧版历史记录若为纯文本（groups 是字符串），仅做兼容展示并提示"仅可查看"，不崩。
 */
import {
  CopyOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Alert, App, Breadcrumb, Button, Card, Flex, Space, Tag, Typography } from "antd";
import LoadingBlock from "../../components/common/LoadingBlock";
import EmptyState from "../../components/common/EmptyState";
import { deleteQuestionBank, listQuestionBanks } from "../../api/interview";
import { useQuestionBankAnswers } from "../interview/useQuestionBankAnswers";
import AbortButton from "../../components/common/AbortButton";
import { useQuestionBankGeneration } from "./useQuestionBankGeneration";
import { useApi } from "../../hooks/useApi";
import { useBatchSelection } from "../../hooks/useBatchSelection";
import type { QuestionBankOut, QuestionBankRecord } from "../../types";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { formatServerTime } from "../../utils/serverTime";
import QuestionGroupCards from "./QuestionGroupCards";
import BankHistoryCard from "./BankHistoryCard";
import QuestionBankMaterialBar from "./QuestionBankMaterialBar";
import QuestionBankGenerateForm from "./QuestionBankGenerateForm";
import { useQuestionBankHistoryView } from "./useQuestionBankHistoryView";
import {
  useQuestionBankMaterials,
  type QuestionBankInterviewContext,
} from "./useQuestionBankMaterials";

interface Props {
  onStartSession?: (questions: string[], context?: QuestionBankInterviewContext) => void;
  /** 历史记录富还原：传入一条已保存的题库记录后，用完全相同的渲染路径展示并允许"参考答案"回写。 */
  record?: QuestionBankRecord | null;
  /** 点击历史条目里的「查看详情」时回调，由父组件接管选中。 */
  onOpenRecord?: (record: QuestionBankRecord) => void;
  /** 退出历史查看时回调。 */
  onCloseRecord?: () => void;
}

export default function QuestionBankPanel({
  onStartSession,
  record,
  onOpenRecord,
  onCloseRecord,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块不重渲染。
  useLocale();
  const { message, modal } = App.useApp();
  const materials = useQuestionBankMaterials();
  const { historyRef, openRecord, closeRecord } = useQuestionBankHistoryView(
    record,
    onOpenRecord,
    onCloseRecord,
  );
  const banks = useApi(listQuestionBanks, []);
  // 生成的状态机（任务、回填、停止、参数草稿）整体在 hook 里：面板只剩渲染与历史记录。
  const {
    data,
    error,
    saving,
    loading,
    generatedContext,
    savedRecordId,
    requirements,
    setRequirements,
    perType,
    setPerType,
    difficulty,
    setDifficulty,
    includeProfile,
    setIncludeProfile,
    startGeneration,
    stopGeneration,
    saveCopy,
  } = useQuestionBankGeneration({ materials, record, banks, message, modal });

  // 历史富还原：用历史记录的 groups 充当展示数据；否则用刚生成的结果。
  const viewData: QuestionBankOut | null = record
    ? {
        job_id: record.job_id,
        job_title: record.job_title,
        company: record.company,
        resume_id: record.resume_id,
        resume_title: record.resume_title,
        groups: record.groups as QuestionBankOut["groups"],
        llm_used: true,
        notes: [],
      }
    : data;

  // 旧版纯文本记录（groups 为字符串）兼容：只展示提示，不崩。
  const legacyText = record && typeof record.groups === "string" ? record.groups : null;

  const startSession = () => {
    if (!data || !onStartSession) return;
    const questions = data.groups.flatMap((group) => group.questions.map((item) => item.question));
    onStartSession(questions, generatedContext);
  };

  const batch = useBatchSelection<number>();

  /** 批量删除：确认后逐条走同一个删除接口，全部完成再刷新一次。 */
  const removeSelected = () => {
    const ids = [...batch.selectedIds];
    if (ids.length === 0) return;
    modal.confirm({
      title: t("questionBankPanel.confirm.bulkDeleteTitle"),
      content: t("questionBankPanel.confirm.bulkDeleteBody", {
        count: ids.length,
        note: t("common.note.trashRecovery"),
      }),
      okText: t("common.action.delete"),
      okButtonProps: { danger: true },
      onOk: async () => {
        const results = await Promise.allSettled(
          (banks.data ?? [])
            .filter((bank) => batch.isSelected(bank.id))
            .map((bank) => deleteQuestionBank(bank.id)),
        );
        const failed = results.filter((item) => item.status === "rejected").length;
        if (failed === 0)
          message.success(t("questionBankPanel.toast.deletedMany", { count: ids.length }));
        else
          message.warning(
            t("questionBankPanel.toast.deletedPartial", {
              ok: ids.length - failed,
              failed,
            }),
          );
        batch.exitSelecting();
        await banks.reload();
      },
    });
  };

  const removeBank = async (id: number) => {
    try {
      await deleteQuestionBank(id);
      message.success(t("questionBankPanel.toast.deleted"));
      await banks.reload();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("questionBankPanel.error.delete"));
    }
  };

  /** 展开/收起某道题的参考答案；展开时带上当前选中的岗位与简历作为背景。查看历史记录时，生成结果写回该记录。 */
  // 参考答案 / 我的作答的状态机整体在 hook 里（面板文件已贴行数预算）。
  const answers = useQuestionBankAnswers({
    groups: viewData?.groups ?? null,
    targetId: record?.id ?? savedRecordId,
    jobId: record ? record.job_id : data ? data.job_id : (materials.payload.job_id ?? null),
    resumeId: record ? record.resume_id : data ? data.resume_id : (materials.resumeId ?? null),
    writeBackFailedText: t("questionBankPanel.error.answerWriteBack"),
    generateFailedText: t("questionBankPanel.error.answer"),
    reviewFailedText: t("questionBankPanel.error.reviewAnswer"),
    onWarn: (text) => message.warning(text),
  });

  const total = Array.isArray(viewData?.groups)
    ? viewData.groups.reduce((sum, group) => sum + group.questions.length, 0)
    : 0;

  return (
    <Space orientation="vertical" style={{ width: "100%" }} size="middle">
      {record && (
        <Flex justify="space-between" align="center" gap={12} wrap>
          <Space orientation="vertical" size={4}>
            <Breadcrumb
              items={[
                { title: t("interview.tab.questionBank") },
                { title: t("questionBankPanel.history.breadcrumb", { id: record.id }) },
              ]}
            />
            <Typography.Text type="secondary">
              {formatServerTime(record.created_at)}
            </Typography.Text>
          </Space>
          {closeRecord && (
            <Button size="small" onClick={closeRecord}>
              {t("questionBankPanel.history.back")}
            </Button>
          )}
        </Flex>
      )}

      {!record && (
        <Card size="small" title={t("questionBankPanel.page.title")}>
          <QuestionBankMaterialBar materials={materials} disabled={loading} />
          <QuestionBankGenerateForm
            disabled={loading}
            requirements={requirements}
            onRequirementsChange={setRequirements}
            perType={perType}
            onPerTypeChange={setPerType}
            difficulty={difficulty}
            onDifficultyChange={setDifficulty}
            includeProfile={includeProfile}
            onIncludeProfileChange={setIncludeProfile}
          />
          <Space wrap style={{ marginTop: 12 }}>
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              loading={loading}
              onClick={() => void startGeneration("fresh")}
            >
              {t("questionBankPanel.action.generate")}
            </Button>
            {/* 生成中：「停止」与主按钮并列出现，点了立刻回到可再点（不弹错误）。 */}
            {loading && <AbortButton onClick={() => void stopGeneration()} />}
            {data && (
              <>
                <Button
                  icon={<PlayCircleOutlined />}
                  disabled={total === 0 || undefined}
                  onClick={() => void startSession()}
                >
                  {t("questionBankPanel.action.startSession")}
                </Button>
                <Button icon={<CopyOutlined />} loading={saving} onClick={() => void saveCopy()}>
                  {t("questionBankPanel.action.saveCopy")}
                </Button>
                <Button
                  icon={<ReloadOutlined />}
                  disabled={total === 0 || undefined}
                  onClick={() => void startGeneration("continue")}
                >
                  {t("questionBankPanel.action.continueGenerate")}
                </Button>
              </>
            )}
          </Space>
          <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
            {t("questionBankPanel.page.description")}
          </Typography.Paragraph>
        </Card>
      )}

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <Alert type="error" showIcon title={error} />
      ) : !viewData ? (
        <EmptyState
          description={
            record
              ? t("questionBankPanel.empty.recordEmpty")
              : t("questionBankPanel.empty.needSelection")
          }
        />
      ) : legacyText ? (
        <Card size="small" title={t("questionBankPanel.history.title")}>
          <Alert
            type="warning"
            showIcon
            title={t("questionBankPanel.history.legacyTitle")}
            description={t("questionBankPanel.history.legacyBody")}
          />
          <Typography.Paragraph style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>
            {legacyText}
          </Typography.Paragraph>
        </Card>
      ) : (
        <>
          {viewData.notes.map((note) => (
            <Alert key={note} type="warning" showIcon title={note} />
          ))}
          {answers.answerError && <Alert type="error" showIcon title={answers.answerError} />}
          <Space wrap>
            {viewData.job_title && (
              <Tag>{t("questionBankPanel.summary.job", { name: viewData.job_title })}</Tag>
            )}
            {viewData.resume_title && (
              <Tag>{t("questionBankPanel.summary.resume", { name: viewData.resume_title })}</Tag>
            )}
            <Typography.Text strong>
              {t("questionBankPanel.summary.total", { count: total })}
            </Typography.Text>
            {viewData.groups.map((group) =>
              group.questions.length ? (
                <Tag key={group.type} color="geekblue">
                  {group.type} {group.questions.length}
                </Tag>
              ) : null,
            )}
          </Space>
          <QuestionGroupCards
            groups={viewData.groups}
            answerMap={answers.answerMap}
            answerOpen={answers.answerOpen}
            answerLoading={answers.answerLoading}
            onToggleAnswer={answers.toggleAnswer}
            onRegenerateAnswer={answers.regenerateAnswer}
            myAnswerMap={answers.myAnswerMap}
            reviewMap={answers.reviewMap}
            myAnswerOpen={answers.myAnswerOpen}
            reviewLoading={answers.reviewLoading}
            reviewError={answers.reviewError}
            onToggleMyAnswer={answers.toggleMyAnswer}
            onCancelActive={answers.cancelActive}
            onSubmitMyAnswer={answers.submitMyAnswer}
          />
        </>
      )}

      <div
        key="history"
        ref={historyRef}
        hidden={Boolean(record)}
        data-testid="question-bank-history"
      >
        <BankHistoryCard
          banks={banks}
          batch={batch}
          onOpenRecord={openRecord}
          onRemoveBank={removeBank}
          removeSelected={removeSelected}
        />
      </div>
    </Space>
  );
}
