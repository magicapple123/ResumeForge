// SPDX-License-Identifier: Apache-2.0
/**
 * 「从链接导入」的输入区（#17A/17D）：多行粘贴 + 抓取参数。
 *
 * 三处刻意选择：
 * 1. **多行**：每行一个链接、允许空行；Enter 在文本框里是换行（多行粘贴是主用法），
 *    开跑用 Ctrl/Cmd + Enter 或右侧按钮。
 * 2. **校验在输入区**：非法行只在自己下面列一行"第 N 行 + 原因"，不用整块 Alert 抢注意力；
 *    合法行继续跑。
 * 3. **提交无效时聚焦输入框**：焦点由调用方给（这里只负责把 ref 挂到 TextArea 上）。
 */
import { LinkOutlined } from "@ant-design/icons";
import { Alert, Button, Input, InputNumber, Select, Typography } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import type { RefObject } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { FetchEngine } from "./importFromUrlApi";
import type { ParsedUrlLine } from "./importUrlQueue";

/** 单次最多抓多少条（与后端 200 条硬上限同口径）。 */
const MAX_PREVIEW_ROWS = 200;
/** 单次最多抓几页（与后端 1–10 页同口径）。 */
const MAX_PAGES = 10;

interface Props {
  url: string;
  onUrlChange: (value: string) => void;
  engine: FetchEngine;
  onEngineChange: (value: FetchEngine) => void;
  limit: number | null;
  onLimitChange: (value: number | null) => void;
  pages: number;
  onPagesChange: (value: number) => void;
  disabled: boolean;
  fetching: boolean;
  /** 已有结果时主按钮写「重新抓取」。 */
  hasRows: boolean;
  /** 非法行（非法行号 + 原因），提交时逐条列出，不影响合法行继续跑。 */
  invalid: ParsedUrlLine[];
  /** 整批无效（全空 / 全非法 / 超上限）时的行内提示。 */
  inputError: string | null;
  textareaRef: RefObject<TextAreaRef | null>;
  onSubmit: () => void;
  /**
   * 显式选择 DeepSeek 网页抓取时，运行时是否已有可用密钥。
   * `null` = 还没读到（不拦），`false` = 缺 Key，给出「去配置」深链。
   */
  deepseekReady: boolean | null;
  onConfigureDeepseek: () => void;
}

export function ImportUrlForm({
  url,
  onUrlChange,
  engine,
  onEngineChange,
  limit,
  onLimitChange,
  pages,
  onPagesChange,
  disabled,
  fetching,
  hasRows,
  invalid,
  inputError,
  textareaRef,
  onSubmit,
  deepseekReady,
  onConfigureDeepseek,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  return (
    <div className="jobs-import-form">
      <div className="jobs-import-field">
        <Typography.Text strong>
          <LinkOutlined /> {t("jobsImport.form.urlLabel")}
        </Typography.Text>
        <div className="jobs-import-url-row">
          <Input.TextArea
            ref={textareaRef}
            className="jobs-import-url"
            value={url}
            autoSize={{ minRows: 3, maxRows: 6 }}
            placeholder={t("jobsImport.form.urlPlaceholder")}
            disabled={disabled}
            aria-label={t("jobsImport.form.urlLabel")}
            onChange={(event) => onUrlChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                onSubmit();
              }
            }}
          />
          <Button
            type="primary"
            ghost
            className="jobs-import-url-submit"
            loading={fetching}
            disabled={disabled && !fetching}
            onClick={onSubmit}
          >
            {hasRows ? t("jobsImport.action.refetch") : t("jobsImport.action.fetch")}
          </Button>
        </div>
        <Typography.Text type="secondary" className="jobs-import-hint">
          {t("jobsImport.form.urlHint")}
        </Typography.Text>
        <Typography.Text type="secondary" className="jobs-import-hint">
          {t("jobsImport.form.batchHint")}
        </Typography.Text>
        {invalid.length > 0 ? (
          <ul className="jobs-import-invalid">
            {invalid.map((line) => (
              <li key={`${line.lineNo}-${line.error ?? "unknown"}`}>
                {line.error === "unsupported"
                  ? t("jobsImport.error.lineUnsupported", { line: line.lineNo })
                  : t("jobsImport.error.lineInvalid", { line: line.lineNo })}
              </li>
            ))}
          </ul>
        ) : null}
        {inputError ? (
          <Typography.Text type="danger" className="jobs-import-invalid-line" role="alert">
            {inputError}
          </Typography.Text>
        ) : null}
      </div>

      {/* 三个参数各自「标签 → 控件 → 说明」纵向堆叠，说明跟着自己的控件。 */}
      <div className="jobs-import-params">
        <div className="jobs-import-field">
          <Typography.Text strong>{t("jobsImport.form.engineLabel")}</Typography.Text>
          <Select<FetchEngine>
            value={engine}
            style={{ width: "100%" }}
            disabled={disabled}
            onChange={onEngineChange}
            options={[
              { value: "auto", label: t("jobsImport.form.engineAuto") },
              { value: "browser", label: t("jobsImport.form.engineBrowser") },
              { value: "deepseek", label: t("jobsImport.form.engineDeepseek") },
            ]}
          />
          <Typography.Text type="secondary" className="jobs-import-hint">
            {t("jobsImport.form.engineHint")}
          </Typography.Text>
          {engine === "deepseek" ? (
            deepseekReady === false ? (
              <Alert
                type="warning"
                showIcon
                className="jobs-import-key-alert"
                title={t("jobsImport.form.deepseekMissing")}
                action={
                  <Button size="small" onClick={onConfigureDeepseek}>
                    {t("jobsImport.form.deepseekConfigure")}
                  </Button>
                }
              />
            ) : (
              <Typography.Text type="secondary" className="jobs-import-hint">
                {t("jobsImport.form.deepseekReady")}
              </Typography.Text>
            )
          ) : null}
        </div>
        <div className="jobs-import-field">
          <Typography.Text strong>{t("jobsImport.form.limitLabel")}</Typography.Text>
          <InputNumber
            min={0}
            max={MAX_PREVIEW_ROWS}
            value={limit}
            style={{ width: "100%" }}
            placeholder={t("jobsImport.form.limitPlaceholder")}
            disabled={disabled}
            onChange={(value) => onLimitChange(typeof value === "number" ? value : null)}
          />
          <Typography.Text type="secondary" className="jobs-import-hint">
            {t("jobsImport.form.limitHint")}
          </Typography.Text>
        </div>
        <div className="jobs-import-field">
          <Typography.Text strong>{t("jobsImport.form.pagesLabel")}</Typography.Text>
          <InputNumber
            min={1}
            max={MAX_PAGES}
            value={pages}
            style={{ width: "100%" }}
            disabled={disabled}
            aria-label={t("jobsImport.form.pagesLabel")}
            onChange={(value) => onPagesChange(typeof value === "number" ? value : 1)}
          />
          <Typography.Text type="secondary" className="jobs-import-hint">
            {t("jobsImport.form.pagesHint")}
          </Typography.Text>
        </div>
      </div>
    </div>
  );
}
