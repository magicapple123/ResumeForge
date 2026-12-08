// SPDX-License-Identifier: Apache-2.0
/**
 * 全应用拖入导入（R17 / 问题 19-20）：把文件拖到窗口任意位置即可开始导入。
 *
 * 为什么是"全局"而不是每页一个投放区：用户的动作是"把这个文件扔进应用"，他并不先
 * 想"这是设置页的事还是岗位页的事"。按扩展名分发到已有能力，不为拖拽另造一套导入逻辑：
 *
 * - **数据集备份三件套**（`.zip` / `.csv` / `.json`）保持原语义：`.zip` 新增一份数据集、
 *   `.csv` 把人带到岗位页、`.json` 新建一份手写简历。`.zip` **不是**"压缩的简历包"，
 *   猜错会导错东西，所以永远不当简历解；
 * - **外部简历格式**（`EXTERNAL_RESUME_EXTS`，与上传弹窗同一份清单）→ 直接上传进外部
 *   简历库；多份**串行**上传，成功/失败汇总一条；
 * - **混合类型**（`.zip` + `.pdf`）→ 只说"请按类型分批拖入"，一次接口都不调；
 * - 其它类型 → 明确说不支持，并列出可用格式。
 *
 * 只在拖拽**文件**时显示遮罩。页面内的图片是双重排除的：全局 `-webkit-user-drag: none`
 * （`styles/base-shell.css`）让装饰图根本拖不出来，`hasFiles` 的 items 判据再兜一层
 * （拖 `<img>` 时 `dataTransfer.types` 同样含 `"Files"`，只按 types 判断会误触发）。
 * 拖选中的文字、拖其它页面元素不会触发。
 */
import { App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createManualResume } from "../../api/resumes";
import { importDataset } from "../../api/settings";
import { uploadExternalResume } from "../../api/externalResumes";
import { EXTERNAL_RESUME_UPLOADED_EVENT } from "../external-resume/events";
import { describeImportIssues } from "../settings/datasetImportFeedback";
import { EXTERNAL_RESUME_EXTS } from "../resume/list/ExternalResumeUploadModal";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { getSnapshot } from "../../i18n/localeStore";

/** 数据集备份语义的三种扩展名；`.zip` 仍是"备份包"，不当简历包。 */
const DATASET_EXTS = [".zip", ".csv", ".json"] as const;
/** 单批上限：防误拖整个文件夹把上传队列压满。 */
const MAX_BATCH = 20;
/** 图片单独走"用途二选一"（其余简历格式没有第二种用途）。 */
const IMAGE_EXTS: ReadonlySet<string> = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index).toLowerCase();
}

function stemOf(name: string): string {
  const index = name.lastIndexOf(".");
  return (
    (index < 0 ? name : name.slice(0, index)).trim() || t("globalFileDrop.resume.defaultTitle")
  );
}

/** 单个文件属于哪一类；`unsupported` 的扩展名要回给用户看，所以不合并成布尔值。 */
function kindOf(file: File): "dataset" | "resume" | "unsupported" {
  const extension = extensionOf(file.name);
  if ((DATASET_EXTS as readonly string[]).includes(extension)) return "dataset";
  if ((EXTERNAL_RESUME_EXTS as readonly string[]).includes(extension)) return "resume";
  return "unsupported";
}

/** 整批的类型：有未知 → unsupported；两种已知类型混在一起 → mixed。 */
function classify(files: File[]): "dataset" | "resume" | "mixed" | "unsupported" {
  const kinds = new Set(files.map(kindOf));
  if (kinds.has("unsupported")) return "unsupported";
  if (kinds.size > 1) return "mixed";
  return kinds.has("dataset") ? "dataset" : "resume";
}

/**
 * `/jobs?job_id=7` → `7`，其它路由一律 `null`。
 *
 * **只认 `/jobs`**：`/tracker?job=N` 的 `job` 是求职进度里的另一件事（岗位行筛选），
 * 顺手复用会把简历关联到错的岗位。非法值一律当没传，不把 `NaN` 发给后端。
 */
function jobIdFromLocation(pathname: string, search: string): number | null {
  if (pathname !== "/jobs") return null;
  const raw = new URLSearchParams(search).get("job_id");
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * 判据：这次拖拽里有没有"要导入的文件"。
 *
 * 优先看 `items`（能拿到 MIME）：拖页面内的图片时 `kind` 也是 `"file"`，但 `type` 是
 * `image/*` 且同时带 `text/uri-list` / `text/html`（浏览器把它当"元素"而非"文件"），
 * 这类不当作导入；从系统拖一张真图片只有 `Files`，没有那两个 text 类型，仍能正常导入。
 * 拿不到 `items`（老浏览器 / 测试构造）时回退到 `types` 判据。
 */
function hasFiles(event: DragEvent): boolean {
  const dataTransfer = event.dataTransfer;
  const items = dataTransfer?.items;
  if (items && items.length > 0) {
    const files = Array.from(items).filter((item) => item.kind === "file");
    if (files.length === 0) return false;
    // 有非图片文件（pdf / docx / zip…）→ 一定是文件拖入。
    if (files.some((item) => !item.type.startsWith("image/"))) return true;
    // 全是图片：页面内的元素拖拽会额外带 text/uri-list / text/html。
    const types = Array.from(dataTransfer?.types ?? []);
    return !types.some((type) => type === "text/uri-list" || type === "text/html");
  }
  return Array.from(dataTransfer?.types ?? []).includes("Files");
}

export default function GlobalFileDrop() {
  useLocale();
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [dragging, setDragging] = useState(false);
  // dragenter/dragleave 会在子元素之间成对触发：用计数避免遮罩闪烁。
  const depth = useRef(0);
  /** 岗位页自动关联（问题 20 第 4 点）：只有 `/jobs?job_id=` 带得上，其它页面 null。 */
  const jobId = jobIdFromLocation(location.pathname, location.search);

  const importZip = useCallback(
    (file: File) => {
      modal.confirm({
        title: t("globalFileDrop.zipImport.title"),
        content: t("globalFileDrop.zipImport.content", { name: file.name }),
        okText: t("globalFileDrop.zipImport.confirm"),
        cancelText: t("common.action.cancel"),
        onOk: async () => {
          const created = await importDataset(file, stemOf(file.name), false);
          message.success(t("globalFileDrop.zipImport.success", { name: created.name }));
          // 整包可能只恢复了一部分：没进来的那几份要点名，不能只报成功。
          const trouble = describeImportIssues(created.failed, created.skipped);
          if (trouble) message.warning(trouble);
          // 数据集列表在页头菜单里是挂载时取的：换一份数据集必须重载才能看到。
          // 捕获 location 引用、回调里不再读 window：测试环境可能在 600ms 之前就卸载
          // jsdom，那时全局 window 已不存在，裸写 `window.location.reload()` 会抛出
          // 未处理异常（CI 的 Errors 行会红，尽管所有用例都通过）。
          const { location: pageLocation } = globalThis;
          globalThis.setTimeout(() => pageLocation?.reload?.(), 600);
        },
      });
    },
    [modal, message],
  );

  const importJson = useCallback(
    (file: File) => {
      modal.confirm({
        title: t("globalFileDrop.jsonImport.title"),
        content: t("globalFileDrop.jsonImport.content", { name: file.name }),
        okText: t("globalFileDrop.jsonImport.confirm"),
        cancelText: t("common.action.cancel"),
        onOk: async () => {
          const text = await file.text();
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            message.error(t("globalFileDrop.jsonImport.parseError"));
            return;
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            message.error(t("globalFileDrop.jsonImport.shapeError"));
            return;
          }
          const created = await createManualResume({
            title: stemOf(file.name),
            content: parsed as never,
            language: getSnapshot().locale,
          });
          message.success(t("globalFileDrop.jsonImport.success", { name: created.title }));
          navigate("/resumes");
        },
      });
    },
    [message, modal, navigate],
  );

  /**
   * 上传外部简历：**串行**，失败逐个点名、不中断后续。
   *
   * 串行是刻意的取舍：后端解析 PDF/docx 是同步 CPU 活（已下沉线程池），并发十份只会把
   * 队列压满——总时长不变，其它请求却一起变慢。
   */
  const uploadResumes = useCallback(
    async (files: File[], targetJobId: number | null) => {
      const failed: string[] = [];
      let uploaded = 0;
      for (const file of files) {
        try {
          const record = await uploadExternalResume(file, { jobId: targetJobId });
          uploaded += 1;
          // 单份沿用简历页的文案：扫描件不是失败（文件已入库，只是没有正文）。
          if (files.length === 1) {
            if (record.has_text) {
              message.success(t("resumesPage.external.uploaded", { name: record.name }));
            } else {
              message.warning(t("resumesPage.external.uploadedNoText", { name: record.name }));
            }
          }
        } catch (error) {
          failed.push(file.name);
          if (files.length === 1) {
            message.error(
              error instanceof Error ? error.message : t("resumesPage.external.uploadFailed"),
            );
          }
        }
      }
      if (files.length > 1) {
        if (failed.length === 0) {
          message.success(t("globalFileDrop.external.batchDone", { count: uploaded }));
        } else {
          message.warning(
            t("globalFileDrop.external.batchPartial", {
              count: uploaded,
              names: failed.join(t("globalFileDrop.external.nameSeparator")),
            }),
          );
        }
        // 批量里含图片：统一按外部简历入库（不弹框），汇总里说明"这几张没有正文"。
        const images = files.filter((file) => IMAGE_EXTS.has(extensionOf(file.name))).length;
        if (images > 0) {
          message.info(t("globalFileDrop.external.imageBatchNote", { count: images }));
        }
      }
      if (uploaded > 0) {
        // 列表在页面层，看不见 shell 层的上传：广播一条事实，谁在听谁 reload。
        window.dispatchEvent(new CustomEvent(EXTERNAL_RESUME_UPLOADED_EVENT));
      }
    },
    [message],
  );

  /**
   * 单张图片的用途二选一。
   *
   * 「设为简历照片」目前**置灰**：照片写在简历文档里（制作台的页面局部状态），shell 层
   * 没有可靠的写通道——拖放本身不携带"当前简历"，`ResumeWorkbenchV2` 已贴 500 行预算，
   * 中栏在窄档还不挂载。与其造一套会静默失效的上传，不如在这里说清"去制作台的照片面板传"。
   */
  const confirmImage = useCallback(
    (file: File, targetJobId: number | null) => {
      modal.confirm({
        title: t("globalFileDrop.external.imageTitle"),
        content: t("globalFileDrop.external.imageContent", { name: file.name }),
        okText: t("globalFileDrop.external.imageAsResume"),
        cancelText: t("globalFileDrop.external.imageAsPhoto"),
        cancelButtonProps: { disabled: true },
        onOk: () => uploadResumes([file], targetJobId),
      });
    },
    [modal, uploadResumes],
  );

  const handleFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (files.length > MAX_BATCH) {
        message.info(t("globalFileDrop.fileInfo.tooMany", { max: MAX_BATCH }));
        return;
      }
      const kind = classify(files);
      if (kind === "unsupported") {
        const unknown = files.find((file) => kindOf(file) === "unsupported");
        const extension = unknown ? extensionOf(unknown.name) : "";
        message.warning(
          t("globalFileDrop.fileInfo.unsupported", {
            extension: extension || (unknown?.name ?? ""),
            formats: t("globalFileDrop.fileInfo.formats"),
          }),
        );
        return;
      }
      if (kind === "mixed") {
        message.info(t("globalFileDrop.fileInfo.mixed"));
        return;
      }
      if (kind === "resume") {
        if (files.length === 1 && IMAGE_EXTS.has(extensionOf(files[0].name))) {
          confirmImage(files[0], jobId);
          return;
        }
        void uploadResumes(files, jobId);
        return;
      }
      // 数据集备份：一次一份，行为与改造前逐字一致。
      if (files.length > 1) {
        message.info(t("globalFileDrop.fileInfo.multiple"));
        return;
      }
      const file = files[0];
      const extension = extensionOf(file.name);
      if (extension === ".zip") {
        importZip(file);
        return;
      }
      if (extension === ".json") {
        importJson(file);
        return;
      }
      modal.info({
        title: t("globalFileDrop.csvImport.title"),
        content: t("globalFileDrop.csvImport.content"),
        okText: t("globalFileDrop.csvImport.confirm"),
        onOk: () => navigate("/jobs"),
      });
    },
    [confirmImage, importJson, importZip, jobId, message, modal, navigate, uploadResumes],
  );

  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // 不 preventDefault 的话浏览器会直接打开文件，页面根本收不到 drop。
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      handleFiles(Array.from(event.dataTransfer?.files ?? []));
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleFiles]);

  if (!dragging) return null;

  return (
    <div className="global-file-drop" role="presentation" aria-hidden="true">
      <div className="global-file-drop-inner">
        <div className="global-file-drop-title">{t("globalFileDrop.dragOverlay.title")}</div>
        <div className="global-file-drop-hint">{t("globalFileDrop.dragOverlay.hint")}</div>
      </div>
    </div>
  );
}
