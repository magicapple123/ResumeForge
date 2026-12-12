// SPDX-License-Identifier: Apache-2.0
/**
 * 面试官设定卡：类型/难度/轮数/考察重点 + 面试官风格与人设（二者互斥），提交后由页面发起面试。
 * （自 InterviewPage 拆出：SetupForm 接口随迁，form 实例由页面持有，供题库「开始模拟面试」
 * 的 startFromBank 联动写回考察重点。）
 *
 * 两处口径：**轮数只有两档**（问题 05，「自动」档整块隐藏而不是禁用）；**人设与风格互斥**
 * （问题 06，填了人设就禁用风格且值不清空——后端 `interviewer_style` 必填，真正让它失效的是
 * 提示词，见 `backend/app/services/interview/interview.py` 的 `persona_and_style`）。
 *
 * 类型/难度/风格的显示名来自 `i18n/enum/interview.ts`（协议值 → 语言包 key），
 * 提交给后端的仍是 `types/interview.ts` 的协议值，不随语言变。
 */
import { PlayCircleOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Segmented,
  Select,
  Space,
  Typography,
} from "antd";
import type { FormInstance } from "antd";
import { useState } from "react";
import { t } from "../../i18n";
import {
  INTERVIEW_DIFFICULTY_LABEL_KEYS,
  INTERVIEW_TYPE_LABEL_KEYS,
  INTERVIEWER_STYLE_LABEL_KEYS,
} from "../../i18n/enum/interview";
import { useLocale } from "../../i18n/i18nContext";
import {
  INTERVIEW_DIFFICULTIES,
  INTERVIEW_TYPES,
  INTERVIEWER_STYLES,
  MAX_INTERVIEW_ROUNDS,
  MIN_INTERVIEW_ROUNDS,
} from "../../types";
import type { InterviewMaterialExtract, InterviewerStyle } from "../../types";
import { decodeResumeRef } from "../../types/resumeRef";
import { HintLabel } from "../../components/common/HintDetail";
import { useSetupCardWide } from "../../features/interview/useSetupCardWide";
import { JANE_FACE_SOURCES } from "./janeFaces";
import {
  MaterialSourceField,
  MaterialSourceToggle,
  type MaterialSourceMode,
} from "./MaterialSourceField";
import type { SetupForm } from "./useSetupFormState";
import { useSetupFormState } from "./useSetupFormState";

export type { RoundsMode, SetupForm } from "./useSetupFormState";

/** 默认面试官风格：取协议白名单的第一项，避免再写一份中文字面量。 */
const DEFAULT_STYLE: InterviewerStyle = INTERVIEWER_STYLES[0];

/** 「自定义」不是协议值：它只表示"这一档用人设文本"，提交时仍带最近一次预设风格。 */
type StyleChoice = InterviewerStyle | "custom";

/** 「指定轮数」档的取值是否合法：越界或空值都按默认值附近夹回来，不把 NaN 递给后端。 */
function clampRounds(value: number | undefined | null): number | null {
  if (value === undefined || value === null || !Number.isFinite(value)) return null;
  const rounds = Math.trunc(value);
  if (rounds < MIN_INTERVIEW_ROUNDS || rounds > MAX_INTERVIEW_ROUNDS) return null;
  return rounds;
}

export function SetupTab({
  form,
  initialJobId,
  initialResumeMaterial,
  starting,
  onStart,
}: {
  form: FormInstance<SetupForm>;
  /** 深链带来的预填（RF-11）：岗位详情跳过来时关联岗位已选好。
   *  id 不在候选里时由远程搜索 hook 按 id 回查补进候选（P0-1）。 */
  initialJobId?: number;
  /** 题库桥接带过来的简历文件材料（`resumeMaterial`）：非空时简历侧直接落在"导入文件"。 */
  initialResumeMaterial?: InterviewMaterialExtract | null;
  starting: boolean;
  onStart: (values: SetupForm) => void;
}) {
  // 本卡用模块级 t()：必须订阅语言变化，否则切语言后表单文案不重渲染。
  useLocale();
  const { message } = App.useApp();
  // 06：卡片宽度 ≥ 900px 时控件切到 middle 档（24px → 32px）。间距与内边距由
  // `modules-interview-setup.css` 的容器查询负责，两者阈值必须一致。
  const { ref: cardRef, wide } = useSetupCardWide();
  // 风格档位：预设 4 项之外多一个「自定义」。它不是协议值——选预设时写回
  // `interviewerStyle`，选自定义时只展开人设框，提交仍带最近一次预设（后端字段必填）。
  const [styleChoice, setStyleChoice] = useState<StyleChoice>(DEFAULT_STYLE);
  const {
    jobSelect,
    resumeSource,
    setResumeSource,
    resumeMaterial,
    setResumeMaterial,
    resumeFileOrigin,
    setResumeFileOrigin,
    resumeSelect,
    showRoundsInput,
    currentMaterialText,
  } = useSetupFormState(form, initialJobId, initialResumeMaterial);

  /**
   * 提交前补齐"文件这一侧到底有没有材料"：表单校验只看**渲染出来**的字段，切到"导入文件"
   * 时那条 `required` 规则随下拉框一起消失，不自己判一次就能开出一场没有材料的面试
   * （后端会 422，但那时候点的是"开始面试"，体验很差）。轮数同理——输入框与 Segmented
   * 同行（`noStyle`），校验文案没有位置显示，空值 / 越界在这里给明确提示。
   */
  const submit = (values: SetupForm) => {
    // 岗位侧只剩"从记录选"（Q3）：文件那一侧已经不存在，`jobMaterial` 恒为 null。
    if (resumeSource === "file" && !resumeMaterial) {
      message.error(t("interviewPage.setup.material.resumeRequired"));
      return;
    }
    const rounds = clampRounds(values.rounds);
    if (values.roundsMode === "custom" && rounds === null) {
      message.error(t("interviewPage.setup.roundsRequired"));
      return;
    }
    onStart({
      ...values,
      roundsMode: values.roundsMode === "custom" ? "custom" : "auto",
      // 自动档下 rounds 只是表单里的占位值（页面按档位改传硬性保险），但不能是 NaN。
      rounds: rounds ?? 6,
      // 预设档一律不带人设：用户可能先写了人设再切回预设，留着会让提示词继续覆盖风格。
      persona: styleChoice === "custom" ? (values.persona ?? "").trim() : "",
      // 自定义且人设为空时回落到最近一次预设（"留空用上次预设"）。
      interviewerStyle:
        styleChoice === "custom" ? (values.interviewerStyle ?? DEFAULT_STYLE) : styleChoice,
      jobMaterial: null,
      resumeMaterial: resumeSource === "file" ? resumeMaterial : null,
    });
  };

  const changeStyle = (value: StyleChoice) => {
    setStyleChoice(value);
    // 选预设就把它写回表单值；选自定义时保持最近一次预设不动。
    if (value !== "custom") form.setFieldValue("interviewerStyle", value);
  };

  /** 简历来源切换：文件与记录互斥，切走一侧就清掉另一侧的残留值。 */
  const changeResumeMode = (mode: MaterialSourceMode) => {
    setResumeSource(mode);
    if (mode === "file") {
      form.setFieldValue("resumeId", undefined);
      return;
    }
    // 切回记录侧：外部简历的复合引用不能再留着——它没有内部 id，留着会让必填校验通过、
    // 提交时却既没有 resume_id 也没有材料。
    const current = form.getFieldValue("resumeId") as string | undefined;
    if (decodeResumeRef(current)?.kind === "external") {
      form.setFieldValue("resumeId", undefined);
      if (resumeFileOrigin === "external") {
        setResumeMaterial(null);
        setResumeFileOrigin(null);
      }
    }
  };

  return (
    <Card ref={cardRef} size="small" className="settings-card interview-setup-card">
      <div className="jane-intro">
        <img
          className="jane-avatar jane-avatar--intro"
          src={JANE_FACE_SOURCES.idle}
          alt={t("interviewPage.avatarAlt")}
        />
        <div className="interview-setup-head">
          <Typography.Title level={5} style={{ margin: 0 }}>
            {t("interviewPage.setup.title")}
          </Typography.Title>
          <Typography.Text type="secondary">{t("interviewPage.setup.greeting")}</Typography.Text>
        </div>
      </div>
      <Form
        form={form}
        layout="vertical"
        // 06：宽屏档控件略增高（small 24px → middle 32px）；窄档仍是 small。
        // Form 的 size 通过 SizeContext 下发给所有字段控件，不用逐个传。
        size={wide ? "middle" : "small"}
        initialValues={{
          // 默认「综合面」而不是「技术面」：技术面只是其中一种类型，
          // 把它当默认会让非技术岗的用户每次都要先改一次。
          // 下面三个初始值是提交给后端的协议值（不随语言变），显示名走 i18n/enum/interview.ts。
          interviewType: "综合面",
          difficulty: "中级",
          interviewerStyle: "严谨专业",
          // 轮数默认「自动」（问题 05）：用户实测里"默认固定 6 轮"并不是他想要的口径。
          roundsMode: "auto",
          rounds: 6,
          focus: "",
          persona: "",
          ...(initialJobId !== undefined ? { jobId: initialJobId } : {}),
        }}
        onFinish={(values) => void submit(values)}
        // 岗位变了就清掉已选简历：岗位与简历必须成对，"上一个岗位的简历"不该被带过来。
        // 用事件而不是 effect 守卫，避免"清空 → 校验失败 → 再清空"的渲染循环。
        onValuesChange={(changed) => {
          if (Object.prototype.hasOwnProperty.call(changed, "jobId")) {
            form.setFieldValue("resumeId", undefined);
          }
        }}
      >
        {/* 三页统一的录入区版式（2026-12）：左栏放材料与考察重点，右栏放参数与主操作。
            左栏宽、右栏窄，右栏贴一条发丝线；窄屏（@media 1092）收成单列。 */}
        <div className="interview-setup-body">
          <div className="interview-setup-main">
            {/* 材料行（问题 7）：两个材料字段各占一列、按内容高度排；来源开关是标签行
                右侧的一个文字链接（导入文件 / 选择已有简历），不再挤占下拉宽度。 */}
            <div className="interview-setup-materials">
              {/* 岗位材料：只从记录选。没有合适岗位时去岗位广场导入后回来选，
                这里不再挂第二个入口（取消「从链接导入」）。 */}
              <Form.Item
                label={
                  <HintLabel
                    text={t("interviewPage.setup.jobLabel")}
                    detail={t("interviewPage.setup.scopeHint")}
                    hintLabel={t("interviewPage.setup.scopeHintAria")}
                  />
                }
                name="jobId"
                className="interview-material-field"
                rules={[{ required: true, message: t("interviewPage.setup.jobRequired") }]}
              >
                <Select
                  allowClear
                  placeholder={t("interviewPage.setup.jobPlaceholder")}
                  {...jobSelect.selectProps}
                />
              </Form.Item>
              {/* 简历材料（#41 / #25）：从记录选 / 导入文件二选一；记录侧下拉分两组
                （本应用的简历 / 外部简历，见 `useInterviewResumeSelect`）。extra 多一行
                「当前材料」——外部简历的正文落在文件侧，这行是选完之后唯一常驻的来源说明。 */}
              <Form.Item
                label={
                  resumeSource === "record" && resumeSelect.hasTextlessExternal ? (
                    <HintLabel
                      text={t("interviewPage.setup.resumeLabel")}
                      detail={t("interviewPage.setup.resumeNoTextHelp")}
                      hintLabel={t("interviewPage.setup.resumeNoTextAria")}
                    />
                  ) : (
                    t("interviewPage.setup.resumeLabel")
                  )
                }
                name="resumeId"
                className="interview-material-field"
                rules={
                  resumeSource === "record"
                    ? [{ required: true, message: t("interviewPage.setup.resumeRequired") }]
                    : []
                }
                extra={
                  <>
                    {/* 来源开关浮在标签行右侧（与 Select 顶边齐平，见 CSS）：放进 label 里会让
                      下拉的无障碍名变成"面试简历 导入文件"这种拼接串。 */}
                    <MaterialSourceToggle
                      mode={resumeSource}
                      disabled={starting}
                      onChange={changeResumeMode}
                    />
                    <Typography.Text type="secondary" className="interview-resume-current">
                      {currentMaterialText}
                    </Typography.Text>
                    <MaterialSourceField
                      kind="resume"
                      mode={resumeSource}
                      material={resumeMaterial}
                      disabled={starting}
                      showSwitch={false}
                      onModeChange={changeResumeMode}
                      onMaterialChange={(material) => {
                        setResumeMaterial(material);
                        // 换过文件就不再是"外部简历的正文"了（否则「当前材料」会认错来源）。
                        setResumeFileOrigin(material ? "file" : null);
                      }}
                    />
                  </>
                }
              >
                <Select
                  allowClear
                  disabled={resumeSource === "file" || undefined}
                  placeholder={t("interviewPage.setup.resumePlaceholder")}
                  {...resumeSelect.selectProps}
                />
              </Form.Item>
            </div>
            {/* 考察重点横跨左栏：输入框 + 右侧一句"留空则通用"，不额外占一行高度。 */}
            <Form.Item
              label={t("interviewPage.setup.focusLabel")}
              className="interview-setup-focus"
            >
              <div className="interview-setup-focus-row">
                <Form.Item name="focus" noStyle>
                  <Input maxLength={255} placeholder={t("interviewPage.setup.focusExtra")} />
                </Form.Item>
                <Typography.Text type="secondary" className="interview-setup-focus-hint">
                  {t("interviewPage.setup.focusPlaceholder")}
                </Typography.Text>
              </div>
            </Form.Item>
          </div>
          <div className="interview-setup-side">
            <div className="interview-setup-side-fields">
              <Form.Item label={t("interviewPage.setup.typeLabel")} name="interviewType">
                <Segmented
                  block
                  className="interview-setup-seg"
                  options={INTERVIEW_TYPES.map((value) => ({
                    value,
                    label: t(INTERVIEW_TYPE_LABEL_KEYS[value]),
                  }))}
                />
              </Form.Item>
              <Form.Item label={t("interviewPage.setup.difficultyLabel")} name="difficulty">
                <Segmented
                  block
                  className="interview-setup-seg"
                  options={INTERVIEW_DIFFICULTIES.map((value) => ({
                    value,
                    label: t(INTERVIEW_DIFFICULTY_LABEL_KEYS[value]),
                  }))}
                />
              </Form.Item>
              {/* 轮数（问题 05）：两档短文案 + 条件输入框（`noStyle` 与 Segmented 同行，
                  外面那个 Form.Item 只提供 label，校验由 submit() 兜）。 */}
              <Form.Item
                label={
                  <HintLabel
                    text={t("interviewPage.setup.roundsLabel")}
                    detail={t("interviewPage.setup.roundsExtra")}
                    hintLabel={t("interviewPage.setup.roundsHintAria")}
                  />
                }
              >
                <div className="interview-setup-rounds">
                  <Form.Item name="roundsMode" noStyle>
                    <Segmented
                      disabled={starting}
                      options={[
                        { value: "auto", label: t("interviewPage.setup.roundsAuto") },
                        { value: "custom", label: t("interviewPage.setup.roundsModeCustom") },
                      ]}
                    />
                  </Form.Item>
                  {/* 「自动」档整块不渲染（不是禁用）：留着会让人以为自动也能设轮数。 */}
                  {showRoundsInput ? (
                    <Space.Compact>
                      <Form.Item name="rounds" noStyle>
                        <InputNumber
                          min={MIN_INTERVIEW_ROUNDS}
                          max={MAX_INTERVIEW_ROUNDS}
                          precision={0}
                          disabled={starting}
                        />
                      </Form.Item>
                      <Space.Addon>{t("interviewPage.setup.roundsUnit")}</Space.Addon>
                    </Space.Compact>
                  ) : null}
                </div>
              </Form.Item>
            </div>
            {/* 面试官风格：预设四项 + 自定义。选「自定义」才展开人设框（2000 字上限），
                人设为空时提交回落到最近一次预设，切回预设时人设不再参与提示词。 */}
            <div className="interview-setup-style">
              <Typography.Text strong className="interview-setup-style-title">
                {t("interviewPage.setup.styleLabel")}
              </Typography.Text>
              <Segmented
                block
                className="interview-setup-seg"
                value={styleChoice}
                disabled={starting}
                onChange={(value) => changeStyle(value as StyleChoice)}
                options={[
                  ...INTERVIEWER_STYLES.map((value) => ({
                    value,
                    label: t(INTERVIEWER_STYLE_LABEL_KEYS[value]),
                  })),
                  { value: "custom", label: t("interviewPage.setup.style.custom") },
                ]}
              />
              {styleChoice === "custom" ? (
                <Form.Item name="persona" className="interview-setup-persona-field">
                  <Input.TextArea
                    aria-label={t("interviewPage.setup.personaLabel")}
                    autoSize={{ minRows: 2, maxRows: wide ? 6 : 4 }}
                    maxLength={2000}
                    showCount
                    placeholder={t("interviewPage.setup.personaExtra")}
                    disabled={starting}
                  />
                </Form.Item>
              ) : null}
              <Typography.Text type="secondary" className="interview-setup-style-hint">
                {t("interviewPage.setup.style.hint")}
              </Typography.Text>
              <Form.Item name="interviewerStyle" hidden>
                <Input />
              </Form.Item>
            </div>
            <div className="interview-setup-actions">
              <Typography.Text type="secondary" className="interview-setup-actions-hint">
                {t("interviewPage.setup.confidenceTip")}
              </Typography.Text>
              <Button
                type="primary"
                htmlType="submit"
                icon={<PlayCircleOutlined />}
                loading={starting}
              >
                {t("interviewPage.setup.start")}
              </Button>
            </div>
          </div>
        </div>
      </Form>
    </Card>
  );
}
