// SPDX-License-Identifier: Apache-2.0
/** 技能标签组：按类别着色展示（岗位卡片与详情共用）。 */
import { Tag } from "antd";
import type { CSSProperties } from "react";
import type { SkillTag } from "../../types";

// 类别 -> 标签颜色（antd 内置色板，保持全局一致）
const CATEGORY_COLORS: Record<string, string> = {
  编程语言: "blue",
  前端技术: "cyan",
  后端技术: "geekblue",
  数据库与中间件: "purple",
  人工智能: "magenta",
  云原生与大数据: "green",
  通用能力: "gold",
};

interface Props {
  tags: SkillTag[];
  /** 最多展示数量，超出折叠（默认 5） */
  max?: number;
  /**
   * 单行模式（列表行内用）：**不换行**，超出按容器裁切，`+N` 始终留在末尾。
   *
   * 岗位广场 10 条/页时，标签一换行就把行高顶到 85–111px，整页随之溢出视口、
   * 右侧长出竖滚条。行高必须由"是否单行"决定，而不是由列宽决定。
   */
  nowrap?: boolean;
}

export default function SkillTags({ tags, max = 5, nowrap = false }: Props) {
  if (!tags.length) return null;
  const visible = tags.slice(0, max);
  const overflow = tags.length > max;
  // 标签之间显式留 8px：默认间距在密集卡片里挤成一团（用户实测反馈）。
  const tagStyle: CSSProperties = nowrap
    ? { marginInlineEnd: 0, marginBottom: 0, flex: "0 0 auto" }
    : { marginInlineEnd: 8, marginBottom: 4 };
  const items = visible.map((tag) => (
    <Tag
      key={`${tag.category}-${tag.name}`}
      color={CATEGORY_COLORS[tag.category] ?? "default"}
      style={tagStyle}
    >
      {tag.name}
    </Tag>
  ));

  if (!nowrap) {
    return (
      <span>
        {items}
        {overflow && <Tag style={tagStyle}>+{tags.length - max}</Tag>}
      </span>
    );
  }

  return (
    <span className="job-skill-tags">
      <span className="job-skill-tags-clip">{items}</span>
      {overflow && (
        <Tag className="job-skill-tags-more" style={tagStyle}>
          +{tags.length - max}
        </Tag>
      )}
    </span>
  );
}
