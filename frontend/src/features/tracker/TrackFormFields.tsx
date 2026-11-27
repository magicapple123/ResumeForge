// SPDX-License-Identifier: Apache-2.0
/**
 * 进度表单的字段区（从 `TrackFormModal` 拆出）。
 *
 * 排版目标是"一屏看得完"：九个单行字段收成七行（渠道·岗位、链接·简历同排，
 * 状态与状态日期同列），每行字段下方给一条**定高 15px** 的说明行——说明再长也不
 * 撑高表单，完整解释挂 Tooltip。弹窗本身只保留取值 / 提交 / 草稿逻辑。
 */
import { InfoCircleOutlined } from "@ant-design/icons";
import { Button, DatePicker, Form, Input, Select, Tooltip } from "antd";
import type { FormInstance } from "antd";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { TRACK_CHANNEL_LABEL_KEYS, TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import type { useJobSearchSelect } from "../../hooks/remoteSearchOptions";
import type { TrackChannel, TrackStatus } from "../../types";
import { TRACK_CHANNELS, TRACK_STATUSES } from "../../types";
import { HintedTextArea } from "../../components/common/MaxLengthHint";
import { MAX_TRACK_LINK_CHARS, trackLinkError } from "./linkValidation";
import type { useTrackResumeSelect } from "./useTrackResumeSelect";

const STATUS_OPTIONS = TRACK_STATUSES.map((value) => ({
  value,
  labelKey: TRACK_STATUS_LABEL_KEYS[value],
}));
const CHANNEL_OPTIONS = TRACK_CHANNELS.map((value) => ({
  value,
  labelKey: TRACK_CHANNEL_LABEL_KEYS[value],
}));
const MAX_LINK_CHARS = MAX_TRACK_LINK_CHARS;
/** 行距交给外层 flex 的 gap，字段自己不再各带 24px 底边距。 */
const ITEM_STYLE = { marginBottom: 0 } as const;

export interface FormValues {
  company: string;
  title: string;
  status: TrackStatus;
  stage_note: string;
  applied_at: Dayjs | null;
  status_date: Dayjs | null;
  next_action: string;
  next_action_date: Dayjs | null;
  note: string;
  job_id: number | null;
  /** 简历复合值（T6）：`internal:<id>` / `external:<id>` / `null`，提交时才拆回两个字段。 */
  resume_ref: string | null;
  channel: TrackChannel;
  link: string;
}

export const EMPTY: FormValues = {
  company: "",
  title: "",
  status: "applied",
  stage_note: "",
  applied_at: null,
  status_date: null,
  next_action: "",
  next_action_date: null,
  note: "",
  job_id: null,
  resume_ref: null,
  channel: "unknown",
  link: "",
};

/** 链接字段校验（口径见 `linkValidation.ts`）：校验本身返回文案，reject 交给字段下方显示。 */
function linkFieldValidator(_rule: unknown, value: string | undefined): Promise<void> {
  const error = trackLinkError(value);
  return error ? Promise.reject(new Error(error)) : Promise.resolve();
}

/**
 * 说明行：**恒定 15px 高**（含空态），长解释用 Tooltip 展开。
 * 不用 antd 的 `extra`：它自带 22px 行高与上下边距，一条说明就能把整行撑高。
 */
function HintLine({ text, tip, children }: { text?: string; tip?: string; children?: ReactNode }) {
  if (!text && !tip && !children) return null;
  return (
    <div className="track-form-hint">
      {text ? (
        <span className="track-form-hint-text" title={text}>
          {text}
        </span>
      ) : null}
      {tip ? (
        <Tooltip title={tip}>
          <InfoCircleOutlined className="track-form-hint-icon" tabIndex={0} aria-label={tip} />
        </Tooltip>
      ) : null}
      {children}
    </div>
  );
}

/** 一行两列里的一格：控件 + 定高说明行。 */
function Field({ className, children }: { className: string; children: ReactNode }) {
  return <div className={className}>{children}</div>;
}

interface Props {
  form: FormInstance<FormValues>;
  jobSelect: ReturnType<typeof useJobSearchSelect>;
  resumeSelect: ReturnType<typeof useTrackResumeSelect>;
  onJobChange: (value: number | null | undefined) => void;
  onValuesChange: () => void;
}

export default function TrackFormFields({
  form,
  jobSelect,
  resumeSelect,
  onJobChange,
  onValuesChange,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这一块停在旧文案。
  useLocale();
  return (
    <Form form={form} layout="vertical" initialValues={EMPTY} onValuesChange={onValuesChange}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item
              name="company"
              label={t("trackerForm.field.company")}
              style={ITEM_STYLE}
              rules={[{ required: true, message: t("trackerForm.required.company") }]}
            >
              <Input placeholder={t("trackerForm.placeholder.company")} maxLength={128} />
            </Form.Item>
          </Field>
          <Field className="track-form-grow">
            <Form.Item
              name="title"
              label={t("trackerForm.field.title")}
              style={ITEM_STYLE}
              rules={[{ required: true, message: t("trackerForm.required.title") }]}
            >
              <Input placeholder={t("trackerForm.placeholder.title")} maxLength={128} />
            </Form.Item>
          </Field>
        </div>

        {/* 渠道 · 岗位：都是"这条投递从哪来 / 挂到哪个岗位"，同一行读起来是一件事。 */}
        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item name="channel" label={t("trackerForm.field.channel")} style={ITEM_STYLE}>
              <Select
                options={CHANNEL_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
              />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.channel")} />
          </Field>
          <Field className="track-form-grow">
            <Form.Item name="job_id" label={t("trackerForm.field.job")} style={ITEM_STYLE}>
              <Select
                allowClear
                placeholder={t("trackerForm.placeholder.job")}
                {...jobSelect.selectProps}
                onChange={(value: number | null | undefined) => onJobChange(value)}
              />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.job")} />
          </Field>
        </div>

        {/* 链接 · 简历：都是"这次投递的凭据"，放一行。 */}
        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item
              name="link"
              label={t("trackerForm.field.link")}
              style={ITEM_STYLE}
              rules={[{ validator: linkFieldValidator }]}
            >
              <Input placeholder={t("trackerForm.placeholder.link")} maxLength={MAX_LINK_CHARS} />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.link")} tip={t("trackerForm.tooltip.link")} />
          </Field>
          <Field className="track-form-grow">
            <Form.Item name="resume_ref" label={t("trackerForm.field.resume")} style={ITEM_STYLE}>
              <Select
                allowClear
                placeholder={t("trackerForm.placeholder.resume")}
                {...resumeSelect.selectProps}
              />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.resume")} tip={t("trackerForm.hint.resume")} />
          </Field>
        </div>

        {/* 状态 · 状态日期：状态和"哪天的状态"是同一个事实的两半。 */}
        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item name="status" label={t("trackerForm.field.status")} style={ITEM_STYLE}>
              <Select
                options={STATUS_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
              />
            </Form.Item>
          </Field>
          <Field className="track-form-grow">
            <Form.Item
              name="status_date"
              label={t("trackerForm.field.statusDate")}
              style={ITEM_STYLE}
            >
              <DatePicker style={{ width: "100%" }} />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.statusDate")} />
          </Field>
        </div>

        {/* 投递日期 · 阶段说明：说明行只留"留空的代价"，今天一键填。 */}
        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item
              name="applied_at"
              label={t("trackerForm.field.appliedAt")}
              style={ITEM_STYLE}
            >
              <DatePicker style={{ width: "100%" }} />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.appliedAt")}>
              <Button
                type="link"
                size="small"
                style={{ height: 15, padding: 0, fontSize: 12, lineHeight: "15px" }}
                onClick={() => form.setFieldValue("applied_at", dayjs())}
              >
                {t("trackerForm.action.fillToday")}
              </Button>
            </HintLine>
          </Field>
          <Field className="track-form-grow">
            <Form.Item
              name="stage_note"
              label={t("trackerForm.field.stageNote")}
              style={ITEM_STYLE}
            >
              <Input placeholder={t("trackerForm.placeholder.stageNote")} maxLength={64} />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.stageNote")} />
          </Field>
        </div>

        <div className="track-form-row">
          <Field className="track-form-grow">
            <Form.Item
              name="next_action"
              label={t("trackerForm.field.nextAction")}
              style={ITEM_STYLE}
            >
              <Input placeholder={t("trackerForm.placeholder.nextAction")} maxLength={255} />
            </Form.Item>
          </Field>
          <Field className="track-form-date">
            <Form.Item
              name="next_action_date"
              label={t("trackerForm.field.nextActionDate")}
              style={ITEM_STYLE}
            >
              <DatePicker style={{ width: "100%" }} />
            </Form.Item>
            <HintLine text={t("trackerForm.hint.nextActionDate")} />
          </Field>
        </div>

        {/* showCount 已移除（统一用 MaxLengthHint 模式）：只有顶到 4000 字上限时，
            才在输入框下方出现一行小号红字提醒。 */}
        <Form.Item name="note" label={t("trackerForm.field.note")} style={ITEM_STYLE}>
          <HintedTextArea rows={3} maxLength={4000} />
        </Form.Item>
      </div>
    </Form>
  );
}
