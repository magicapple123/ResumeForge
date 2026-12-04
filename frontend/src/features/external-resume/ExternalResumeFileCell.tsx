// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的「文件」单元格（T09 起的三段结构；#17 起收藏移出本格）。
 *
 * 从 `pages/resumes/ExternalResumeFileTable.tsx` 抽出来，两个原因：
 *
 * 1. **500 行硬预算**：表格已经 460+ 行，加"备注行"必然超标；
 * 2. **备注是"这一行的标记"**，不是表格结构的一部分。
 *
 * 结构（从上到下，空的段不占位）：
 *
 * 1. 类型徽标 + 文件名按钮（点它打开详情；按有没有文字层落到「文本」或「原件」页）；
 * 2. 提取状态副行：「已提取 N 字」/「未提取到文字 · 扫描件或图片型 PDF」（警示色）；
 * 3. **备注**（T28）：有备注才渲染——空备注不留空行（验收项 2）。
 *
 * 收藏星标（#17）已移到表格第一列，不再内联在文件名右侧：三张表统一"星标第一列"。
 *
 * ## 子项缩进与竖引导线（2026-12-04 #2 子项层级，003）
 *
 * `nested` 为真 = 这一行是展开组里的子项。缩进（28px）与 1px 竖线都挂在本格**内部的
 * 包裹层**（`.external-resume-file.is-child`）上，不在 `<td>` 上、更不用
 * `td:nth-child(n)`：多选态会条件挂载一列勾选，序号必错位。28px = 组头格左内边距 8px
 * + 三角 20px，子项文字因此与组头岗位名的左缘对齐；竖线画在缩进内侧（left: 19px），
 * 上下各越过行边界 12px，跨行时不断线。
 */
import { Button, Tag, Typography } from "antd";
import type { ExternalResumeItem } from "../../api/externalResumes";
import { userFileRawUrl } from "../../api/userFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { fileKindBadge, fileKindOf } from "../../utils/fileKind";
import "./externalResumeActions.css";

interface Props {
  item: ExternalResumeItem;
  /** 打开详情（面板决定落到哪个页签：有文字看文本、没文字看原件）。 */
  onOpen: (item: ExternalResumeItem) => void;
  /**
   * 是不是展开组里的子项：true → 缩进 28px + 画竖引导线。
   * 独立文件行（不属于任何组）保持原样，读起来才分得清"这条挂在谁下面"。
   */
  nested?: boolean;
}

export function ExternalResumeFileCell({ item, onOpen, nested = false }: Props) {
  // 模块级 t() 用法必须订阅语言变化，否则切语言时这一格不重画（见 localeSubscription 用例）。
  useLocale();
  const kind = fileKindOf(item.mime, item.name);
  // 已知类型给格式名（PDF / DOCX…，中英文一致）；只有不认识的类型才需要翻译。
  const badge = fileKindBadge(kind) ?? t("resumesPage.external.kindOther");
  // 备注是后加的字段（见 `ExternalResumeItem` 的注释），读侧统一归一。
  const note = item.note ?? "";

  return (
    <div className={`external-resume-file${nested ? " is-child" : ""}`}>
      <div className="external-resume-file-line">
        {kind === "image" ? (
          <img
            className="external-resume-thumb"
            src={userFileRawUrl(item.file_id)}
            alt=""
            loading="lazy"
          />
        ) : null}
        <Tag className={`external-resume-kind external-resume-kind-${kind}`}>{badge}</Tag>
        {/* 文件名就是主入口：按钮而不是 `<a>`——它打开的是弹层，不是导航。
            `title` 兜住换行后仍可能撑不开的部分；长文件名按 1.45 行高整段换行，
            不再出现省略号（006）。 */}
        <Button
          type="link"
          className="external-resume-name"
          title={item.name}
          onClick={() => onOpen(item)}
        >
          {item.name}
        </Button>
      </div>
      {item.has_text ? (
        <Typography.Text type="secondary" className="external-resume-status">
          {t("resumesPage.external.extractedChars", { count: item.text_chars })}
        </Typography.Text>
      ) : (
        <Typography.Text type="warning" className="external-resume-status">
          {t("resumesPage.external.scanStatus")}
        </Typography.Text>
      )}
      {/* 备注：空串不渲染（不留空行）；单行省略，完整内容在详情的备注弹窗里看。 */}
      {note ? (
        <Typography.Text
          type="secondary"
          className="external-resume-note"
          ellipsis={{ tooltip: note }}
        >
          {note}
        </Typography.Text>
      ) : null}
    </div>
  );
}

export default ExternalResumeFileCell;
