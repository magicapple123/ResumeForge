// SPDX-License-Identifier: Apache-2.0
/**
 * 事实台账卡片（一条只读条目）：抬头兜底标题与核实日期、行内动作、正文标签、
 * 证据与页脚提示。
 */
const claimCard = {
  /** 没有标题与主体时的兜底：用条目 id 指代。 */
  "claimCard.header.fallbackTitle": "条目 {id}",
  /** 抬头右侧的最近核实日期。 */
  "claimCard.header.lastVerified": "最近核实 {date}",
  /** 批量选择模式下勾选框的无障碍名。 */
  "claimCard.header.selectAria": "选择台账条目 {name}",

  /** 行内「标记已确认」按钮。 */
  "claimCard.action.confirm": "标记已确认",
  /** 悬停在确认按钮上的说明：讲清确认后才进生成。 */
  "claimCard.action.confirmTooltip": "确认后这条才会作为事实进入简历生成",
  /** 行内操作菜单：编辑。 */
  "claimCard.action.edit": "编辑",
  /** 行内操作菜单：删除（软删，撤销入口在 Toast 上）。 */
  "claimCard.action.delete": "删除",
  /** 三点菜单按钮的无障碍名。 */
  "claimCard.action.moreAria": "更多操作 {name}",

  /** 「复制」子菜单的标题（原始事实 / 简历表述两项在下面按 id 取全文写入剪贴板）。 */
  "claimCard.copy.menu": "复制",
  /** 复制成功的提示；`field` 是字段名（原始事实 / 简历表述）。 */
  "claimCard.copy.done": "已复制{field}",
  /** 剪贴板被拒时的提示：要说清下一步（手动选中后按快捷键）。 */
  "claimCard.copy.failed": "复制失败，请手动选中这段文字再复制",
  /** 按 id 取全文失败或取回空内容时的提示：摘要不能当全文用。 */
  "claimCard.copy.pickupFailed": "没取到这条的完整内容，请打开编辑后再复制",

  /** 原文或表述为空时的占位。 */
  "claimCard.wording.empty": "（未填写）",

  /** 正文第一行的标签。 */
  "claimCard.field.sourceFact": "原始事实",
  /** 正文第二行的标签。 */
  "claimCard.field.wording": "简历表述",
  /** 个人边界一行的标签。 */
  "claimCard.field.boundary": "个人边界",
  /** 可用范围一行的标签。 */
  "claimCard.field.allowedUses": "可用范围",

  /** 抬头灰标签：这条没有关联资料条目，生成简历时用不上。 */
  "claimCard.link.unlinked": "不会进入生成",
  /** 灰标签的悬停说明：讲清为什么、去哪补。 */
  "claimCard.link.unlinkedTooltip":
    "这条还没有关联资料条目，生成简历时不会进入事实基线；编辑里可以关联",
  /** 抬头标签：关联来自迁移期按主体名自动匹配。 */
  "claimCard.link.autoLinked": "已自动关联，请核对",
  /** 自动关联标签的悬停说明：讲清来源与怎么确认。 */
  "claimCard.link.autoLinkedTooltip": "关联是迁移时按主体名自动匹配的，打开这条核对后保存即可",
  /** 页脚：已关联的资料条数（仅详情条目有 entry_ids）。 */
  "claimCard.link.linkedCount": "关联资料 {count} 条",

  /** 页脚证据区的标签。 */
  "claimCard.evidence.title": "证据",
  /** 证据不公开时接在出处后面的后缀。 */
  "claimCard.evidence.privateSuffix": "（不公开）",

  /** 页脚：已填过面试细节的提示。 */
  "claimCard.interview.prepared": "已备面试细节（决策 / 难点 / 验证 / 结果）",
} as const;

export default claimCard;
