// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的**组头 · 目标岗位格**（2026-12-04 #2 组头重做，002）。
 *
 * 组头不再跨列：每一列只放自己的内容，这一格只负责两件事——
 *
 * 1. **展开三角**：纯装饰（`aria-hidden`）。真正的展开／收起入口是操作列的
 *    「展开 / 收起」按钮与整行点击；三角自己也**不需要**再挂事件——它在行内，点它就是点行。
 *    把它做成按钮会让同一行出现第二个同名焦点停靠点（Tab 走两遍才过一行）。
 * 2. **岗位名**：深色纯文本（006，不再是蓝色 Tag）、可换行、600 字重；
 *    Ctrl＋单击去岗位详情（#5），普通点击冒泡到行 = 展开／收起。
 *
 * 岗位名的渲染走 `jobCell`（组头与文件行共用同一个入口），这里只加三角与包裹层。
 */
import type { ExternalResumeUnit } from "../../api/externalResumes";
import { useLocale } from "../../i18n/i18nContext";
import { jobCell } from "../../pages/resumes/externalResumeRowActions";

interface Props {
  unit: ExternalResumeUnit;
  /** 展开态：三角转 90°（纯视觉，不影响可达性）。 */
  expanded: boolean;
  onOpenJob: (jobId: number) => void;
}

export function ExternalResumeGroupCell({ unit, expanded, onOpenJob }: Props) {
  useLocale();
  return (
    <div className="external-resume-group-job">
      <span
        className={`external-resume-group-caret${expanded ? " is-open" : ""}`}
        aria-hidden="true"
      />
      {jobCell(unit, onOpenJob, true)}
    </div>
  );
}

export default ExternalResumeGroupCell;
