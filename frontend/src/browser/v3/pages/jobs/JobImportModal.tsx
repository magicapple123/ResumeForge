// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/**
 * Import jobs (S10): paste a job description, preview/edit it, then save;
 * or validate a JSON batch and import only the rows the user confirmed.
 */
import { UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, Modal, Segmented, Select, Upload } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { jobTypeOptions } from "../../../features/jobs/jobFields";
import {
  parseJobImportJson,
  validatePastedJob,
  type JobImportErrorCode,
  type JobImportIssue,
  type JobImportParseResult,
  type JobImportSkipped,
} from "../../../features/jobs/importJobs";
import { createJob, createJobs } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";

export interface JobImportModalProps {
  open: boolean;
  onClose: () => void;
}

type Mode = "paste" | "json";

interface PasteValues {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  note: string;
}

interface PastePreview extends PasteValues {
  origin_source: string;
}

const JSON_FILE_LIMIT = 2 * 1024 * 1024;

const IMPORT_ERRORS: Record<JobImportErrorCode, string> = {
  empty: V3.s_0b4b684a,
  "invalid-json": V3.s_60df077e,
  "unsupported-shape": V3.s_8004a1ba,
};

const FIELD_LABELS: Record<JobImportIssue["field"], string> = {
  title: V3.s_f7e2b452,
  company: V3.s_5d80806d,
  location: V3.s_590157b8,
  salary: V3.s_6822b55e,
  job_type: V3.s_e4e46c72,
  status: V3.s_62e951a6,
  description: V3.s_80802bc1,
  requirements: V3.s_1b54982f,
  additional_info: V3.s_af0bee42,
  source_url: V3.s_bfc2924a,
  origin_source: V3.s_c63f79e6,
  note: V3.s_e0361480,
  favorite: V3.s_7f5ec977,
  item: V3.s_68cbc5f0,
};

function issueText(issue: JobImportIssue): string {
  const label = FIELD_LABELS[issue.field] ?? issue.field;
  switch (issue.code) {
    case "required":
      return V3.t_7d8c8566(label);
    case "too-long":
      return V3.t_6c9ca84c(label, issue.max ?? 0);
    case "invalid-type":
      return V3.t_16432d06(label);
    case "invalid-option":
      return V3.t_4ac00575(label);
    case "invalid-favorite":
      return V3.s_2a60cb08;
    case "not-object":
      return V3.s_d518f7c5;
    default:
      return V3.s_d6aa7623;
  }
}

function skippedText(item: JobImportSkipped): string {
  const name = item.title ? V3.t_91ca7b39(item.title) : V3.t_eca21dd1(item.index + 1);
  return V3.t_a4c0c0e5(name, item.issues.map(issueText).join(V3.s_611e057f));
}

export default function JobImportModal({ open, onClose }: JobImportModalProps) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message } = useV3();
  const [form] = Form.useForm<PasteValues>();
  const [mode, setMode] = useState<Mode>("paste");
  const [raw, setRaw] = useState("");
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<PastePreview | null>(null);
  const [jsonText, setJsonText] = useState("");
  const [jsonResult, setJsonResult] = useState<JobImportParseResult | null>(null);
  const [jsonError, setJsonError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode("paste");
    setRaw("");
    setSource("");
    setPreview(null);
    setJsonText("");
    setJsonResult(null);
    setJsonError("");
    setBusy(false);
  }, [open]);

  const dirty =
    mode === "paste" ? Boolean(raw.trim() || preview) : Boolean(jsonText.trim() || jsonResult);

  const requestClose = () => {
    if (busy) return;
    if (!dirty) {
      onClose();
      return;
    }
    setConfirming(true);
  };

  const parsePasted = () => {
    const text = raw.trim();
    if (!text) return;
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const [first, ...rest] = lines;
    setPreview({
      title: first.slice(0, 128),
      company: "",
      location: "",
      salary: "",
      job_type: "",
      note: rest.join(" "),
      origin_source: source.trim(),
    });
  };

  const confirmPasted = async (values: PasteValues) => {
    if (!preview || busy) return;
    const checked = validatePastedJob({
      title: values.title ?? "",
      company: values.company ?? "",
      location: values.location ?? "",
      salary: values.salary ?? "",
      job_type: values.job_type ?? "",
      origin_source: preview.origin_source,
      note: values.note ?? "",
    });
    if (!checked.input) {
      message.error(checked.issues[0] ? issueText(checked.issues[0]) : V3.s_68790379);
      return;
    }
    setBusy(true);
    try {
      const created = await createJob(platform.db, checked.input);
      if (!created) {
        message.error(V3.s_34e2058b);
        return;
      }
      message.success(V3.s_f2e83bfc);
      refresh();
      onClose();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusy(false);
    }
  };

  const readJsonFile = async (file: File) => {
    if (file.size > JSON_FILE_LIMIT) {
      message.error(V3.s_3ccbab25);
      return;
    }
    try {
      setJsonText(await file.text());
      setJsonResult(null);
      setJsonError("");
    } catch {
      message.error(V3.s_9ee43c25);
    }
  };

  const parseJson = () => {
    const result = parseJobImportJson(jsonText);
    if (result.errorCode) {
      setJsonResult(null);
      setJsonError(IMPORT_ERRORS[result.errorCode]);
      return;
    }
    setJsonError("");
    setJsonResult(result);
  };

  const confirmJson = async () => {
    if (!jsonResult || jsonResult.valid.length === 0 || busy) return;
    setBusy(true);
    try {
      const created = await createJobs(platform.db, jsonResult.valid);
      message.success(V3.t_138bbf80(created.length));
      refresh();
      onClose();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusy(false);
    }
  };

  const pasteFooter =
    preview === null ? (
      <div className="row end">
        <Button type="primary" disabled={!raw.trim()} onClick={parsePasted}>
          {V3.s_1fbf95fe}
        </Button>
      </div>
    ) : (
      <div className="row end">
        <Button disabled={busy} onClick={() => setPreview(null)}>
          {V3.s_57fb8572}
        </Button>
        <Button type="primary" htmlType="submit" form="job-paste-form" loading={busy || undefined}>
          {V3.s_428c176b}
        </Button>
      </div>
    );

  const jsonFooter =
    jsonResult === null ? (
      <div className="row end">
        <Button type="primary" disabled={!jsonText.trim()} onClick={parseJson}>
          {V3.s_1fbf95fe}
        </Button>
      </div>
    ) : (
      <div className="row end">
        <Button disabled={busy} onClick={() => setJsonResult(null)}>
          {V3.s_57fb8572}
        </Button>
        <Button
          type="primary"
          disabled={jsonResult.valid.length === 0}
          loading={busy || undefined}
          onClick={() => void confirmJson()}
        >
          {V3.s_428c176b}
          {jsonResult.valid.length} {V3.s_616bdac9}
        </Button>
      </div>
    );

  return (
    <Modal
      open={open}
      title={V3.s_1422db87}
      onCancel={requestClose}
      mask={{ closable: false }}
      width={580}
      destroyOnHidden
      footer={mode === "paste" ? pasteFooter : jsonFooter}
    >
      <div className="stack">
        {confirming ? (
          <div className="row between wrap">
            <span>
              {V3.s_b88f50ef}
              {V3.t_colon}
              {V3.s_3bb52790}
            </span>
            <div className="row">
              <Button onClick={() => setConfirming(false)}>{V3.s_3a481bc7}</Button>
              <Button danger onClick={onClose}>
                {V3.s_d85ddcde}
              </Button>
            </div>
          </div>
        ) : null}
        <Segmented<Mode>
          className="self"
          value={mode}
          onChange={(value) => setMode(value)}
          options={[
            { label: V3.s_791b8545, value: "paste" },
            { label: V3.s_97a01f98, value: "json" },
          ]}
        />

        {mode === "paste" && preview === null ? (
          <div className="drawerform">
            <label className="v3-field">
              <span>
                <span className="v3-danger">*</span> {V3.s_41e82dd1}
              </span>
              <Input.TextArea
                rows={6}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder={V3.s_559d5595}
              />
            </label>
            <label className="v3-field">
              <span>{V3.s_c63f79e6}</span>
              <Input
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={V3.s_9c84c1ba}
                maxLength={64}
              />
            </label>
          </div>
        ) : null}

        {mode === "paste" && preview !== null ? (
          <>
            <p className="muted">
              {V3.s_748e8b49}
              {preview.origin_source || V3.s_287a1d10}
            </p>
            <Form
              id="job-paste-form"
              form={form}
              layout="vertical"
              initialValues={preview}
              onFinish={(values) => void confirmPasted(values)}
            >
              <div className="fields double">
                <Form.Item
                  className="whole"
                  label={V3.s_f7e2b452}
                  name="title"
                  rules={[{ required: true, whitespace: true, message: V3.s_9b994618 }]}
                >
                  <Input maxLength={128} placeholder={V3.s_85eaf063} />
                </Form.Item>
                <Form.Item label={V3.s_5d80806d} name="company">
                  <Input maxLength={128} placeholder={V3.s_da8723b7} />
                </Form.Item>
                <Form.Item label={V3.s_590157b8} name="location">
                  <Input maxLength={64} placeholder={V3.s_8398c5b6} />
                </Form.Item>
                <Form.Item label={V3.s_e4e46c72} name="job_type">
                  <Select options={jobTypeOptions(t)} />
                </Form.Item>
                <Form.Item label={V3.s_6822b55e} name="salary">
                  <Input maxLength={64} placeholder={V3.s_93ecb591} />
                </Form.Item>
                <Form.Item className="whole" label={V3.s_e0361480} name="note">
                  <Input.TextArea rows={4} maxLength={20000} placeholder={V3.s_c6485879} />
                </Form.Item>
              </div>
            </Form>
          </>
        ) : null}

        {mode === "json" ? (
          <div className="stack">
            <div className="row wrap">
              <Upload
                accept=".json,application/json"
                showUploadList={false}
                beforeUpload={(file) => {
                  void readJsonFile(file);
                  return false;
                }}
              >
                <Button icon={<UploadOutlined />}>{V3.s_eb09a8fd}</Button>
              </Upload>
              <span className="muted">{V3.s_938b8085}</span>
            </div>
            <Input.TextArea
              rows={8}
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                setJsonResult(null);
                setJsonError("");
              }}
              placeholder={V3.s_3b767dfe}
            />
            {jsonError ? <Alert type="error" showIcon title={jsonError} /> : null}
            {jsonResult ? (
              <div className="stack tight">
                <Alert
                  type={jsonResult.valid.length > 0 ? "success" : "warning"}
                  showIcon
                  title={V3.t_9001c68e(
                    jsonResult.total,
                    jsonResult.valid.length,
                    jsonResult.skipped.length,
                  )}
                />
                {jsonResult.skipped.length > 0 ? (
                  <div className="stack tight">
                    {jsonResult.skipped.map((item) => (
                      <span key={item.index} className="muted">
                        {skippedText(item)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {jsonResult.valid.length > 0 ? (
                  <div className="row wrap">
                    {jsonResult.valid.slice(0, 12).map((item, index) => (
                      <span key={`${item.title}-${index}`} className="muted">
                        {item.title}
                      </span>
                    ))}
                    {jsonResult.valid.length > 12 ? (
                      <span className="muted">
                        {V3.s_0f367105}
                        {jsonResult.valid.length} {V3.s_bce2ef61}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
