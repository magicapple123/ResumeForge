// SPDX-License-Identifier: Apache-2.0
/**
 * 助手生成的「文件卡」（Q-30 第 6 项）。
 *
 * 只读消息 context 里的 `tool_calls[*].file`（后端白名单投影）：左侧格式图形，
 * 中间文件名 + 格式/大小，右侧「打开所在文件夹」；点文件信息进详情预览，
 * 下载只在详情里出现——列表上的每个按钮都必须有明确后果，不能两个都像"下载"。
 *
 * 文件可能已被用户从资料箱删掉：挂载时按真实 id 查一次元信息，404 就显示
 * 「已移出资料箱」并禁掉按钮，绝不假装还能打开。
 */
import {
  CodeOutlined,
  DownloadOutlined,
  FileExcelOutlined,
  FileMarkdownOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FolderOpenOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Drawer, Tag, Tooltip, Typography } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getUserFile,
  revealUserFile,
  userFileRawUrl,
  userFileTextPreview,
  type UserFileMeta,
} from "../../../api/userFiles";
import { ApiError } from "../../../api/client";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AssistantToolCall, AssistantToolFile } from "../../../types";
import { formatBytes } from "../../../utils/format";

type FileFormat = "pdf" | "docx" | "md" | "csv" | "txt" | "json" | "html" | "other";

const FORMAT_LABEL: Record<FileFormat, string> = {
  pdf: "PDF",
  docx: "Word",
  md: "Markdown",
  csv: "CSV",
  txt: "TXT",
  json: "JSON",
  html: "HTML",
  other: "FILE",
};

function formatOf(file: AssistantToolFile): FileFormat {
  const fromField = (file.format ?? "").toLowerCase();
  const fromName = file.filename.includes(".")
    ? file.filename.slice(file.filename.lastIndexOf(".") + 1).toLowerCase()
    : "";
  const raw = fromField || fromName;
  if (raw === "pdf") return "pdf";
  if (raw === "docx" || raw === "doc") return "docx";
  if (raw === "md" || raw === "markdown") return "md";
  if (raw === "csv") return "csv";
  if (raw === "txt") return "txt";
  if (raw === "json") return "json";
  if (raw === "html" || raw === "htm") return "html";
  return "other";
}

function FormatIcon({ format }: { format: FileFormat }) {
  if (format === "pdf") return <FilePdfOutlined />;
  if (format === "docx") return <FileWordOutlined />;
  if (format === "md") return <FileMarkdownOutlined />;
  if (format === "csv") return <FileExcelOutlined />;
  if (format === "json" || format === "html") return <CodeOutlined />;
  return <FileTextOutlined />;
}

/** 浏览器自己渲染不了的格式走文本提取；pdf/html 交给 iframe。 */
function isTextPreview(format: FileFormat): boolean {
  return (
    format === "docx" ||
    format === "md" ||
    format === "csv" ||
    format === "txt" ||
    format === "json"
  );
}

function FileDetail({
  file,
  meta,
  onClose,
}: {
  file: AssistantToolFile;
  meta: UserFileMeta | null;
  onClose: () => void;
}) {
  useLocale();
  const format = formatOf(file);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!isTextPreview(format)) return;
    const current = ++seq.current;
    setLoading(true);
    setError("");
    void userFileTextPreview(file.id)
      .then((result) => {
        if (current === seq.current) setText(result.text);
      })
      .catch((err: unknown) => {
        if (current === seq.current) {
          setError(err instanceof Error ? err.message : t("assistantUi.files.previewFailed"));
        }
      })
      .finally(() => {
        if (current === seq.current) setLoading(false);
      });
    return () => {
      seq.current += 1;
    };
  }, [file.id, format]);

  const size = meta?.size ?? file.size;
  const rawUrl = file.raw_url || userFileRawUrl(file.id);
  const download = () => {
    // 下载只发生在详情里：同一源下 download 属性会强制另存而不是在浏览器打开。
    const anchor = document.createElement("a");
    anchor.href = rawUrl;
    anchor.download = file.filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <Drawer
      title={file.filename || t("assistantUi.files.untitled")}
      open
      size={760}
      onClose={onClose}
      destroyOnHidden
      extra={
        <Button type="primary" icon={<DownloadOutlined />} onClick={download}>
          {t("assistantUi.files.download")}
        </Button>
      }
    >
      <div className="assistant-file-detail-meta">
        <Tag>{FORMAT_LABEL[format]}</Tag>
        {typeof size === "number" ? (
          <Typography.Text type="secondary">
            {t("assistantUi.files.detailMeta", {
              format: FORMAT_LABEL[format],
              size: formatBytes(size),
            })}
          </Typography.Text>
        ) : null}
      </div>
      {format === "pdf" || format === "html" ? (
        <iframe
          title={file.filename}
          src={rawUrl}
          className="assistant-file-detail-frame"
          sandbox={format === "html" ? "" : undefined}
        />
      ) : isTextPreview(format) ? (
        loading ? (
          <LoadingBlock tip={t("assistantUi.files.previewLoading")} />
        ) : error ? (
          <Alert type="error" showIcon title={error} />
        ) : (
          <>
            <Alert
              type="info"
              showIcon
              title={t("assistantUi.files.textNote")}
              style={{ marginBottom: 12 }}
            />
            <pre className="assistant-file-detail-text">{text}</pre>
          </>
        )
      ) : (
        <Alert type="info" showIcon title={t("assistantUi.files.textNote")} />
      )}
    </Drawer>
  );
}

function FileCard({ file }: { file: AssistantToolFile }) {
  useLocale();
  const { message } = App.useApp();
  const [meta, setMeta] = useState<UserFileMeta | null>(null);
  const [missing, setMissing] = useState(false);
  const [opening, setOpening] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const format = formatOf(file);

  useEffect(() => {
    let cancelled = false;
    void getUserFile(file.id)
      .then((result) => {
        if (!cancelled) setMeta(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  const reveal = async () => {
    setOpening(true);
    try {
      await revealUserFile(file.id);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("assistantUi.files.revealFailed"));
    } finally {
      setOpening(false);
    }
  };

  const size = meta?.size ?? file.size;
  return (
    <div className={`assistant-file-card${missing ? " is-missing" : ""}`}>
      <button
        type="button"
        className="assistant-file-card-main"
        onClick={() => (missing ? undefined : setDetailOpen(true))}
        disabled={missing}
        aria-label={`${file.filename || t("assistantUi.files.untitled")} ${t("assistantUi.files.preview")}`}
      >
        <span className={`assistant-file-card-icon is-${format}`} aria-hidden>
          <FormatIcon format={format} />
        </span>
        <span className="assistant-file-card-text">
          <span className="assistant-file-card-name">
            {file.filename || t("assistantUi.files.untitled")}
          </span>
          <span className="assistant-file-card-meta">
            {FORMAT_LABEL[format]}
            {typeof size === "number" ? ` · ${formatBytes(size)}` : ""}
            {missing ? ` · ${t("assistantUi.files.missing")}` : ""}
          </span>
        </span>
      </button>
      <Tooltip
        title={missing ? t("assistantUi.files.missingHint") : t("assistantUi.files.openFolder")}
      >
        <Button
          type="text"
          size="small"
          className="assistant-file-card-folder"
          icon={<FolderOpenOutlined />}
          aria-label={t("assistantUi.files.openFolder")}
          loading={opening}
          disabled={missing}
          onClick={() => void reveal()}
        />
      </Tooltip>
      {detailOpen && !missing ? (
        <FileDetail file={file} meta={meta} onClose={() => setDetailOpen(false)} />
      ) : null}
    </div>
  );
}

/** 一条助手消息里所有可展示的文件卡（同一文件多次出现只保留一次）。 */
export default function MessageFileCards({ calls }: { calls: AssistantToolCall[] }) {
  const files = useMemo(() => {
    const seen = new Set<number>();
    const result: AssistantToolFile[] = [];
    for (const call of calls) {
      const file = call.file;
      if (!call.ok || !file || seen.has(file.id)) continue;
      seen.add(file.id);
      result.push(file);
    }
    return result;
  }, [calls]);
  if (files.length === 0) return null;
  return (
    <div className="assistant-file-cards">
      {files.map((file) => (
        <FileCard key={file.id} file={file} />
      ))}
    </div>
  );
}
