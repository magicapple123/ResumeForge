// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的「备注」单元格（Q9）。
 *
 * 从 `ExternalResumeFileTable.tsx` 抽出：表格已贴 500 行预算，列定义只留一行装配。
 * 备注是**这一行的标记**，与 T28 在文件格里的内联备注是同一份数据——Q9 起列成为唯一展示，
 * 文件格不再重复渲染。
 */
import { Typography } from "antd";

/** 备注列宽：与内部简历平铺表一致（180）。 */
export const EXTERNAL_NOTE_COL_WIDTH = 180;

interface Props {
  note?: string | null;
}

export function ExternalResumeNoteCell({ note }: Props) {
  if (!note) return <span className="external-resume-empty">—</span>;
  return (
    <Typography.Text
      type="secondary"
      className="external-resume-note-cell"
      ellipsis={{ tooltip: note }}
    >
      {note}
    </Typography.Text>
  );
}

export default ExternalResumeNoteCell;
