// SPDX-License-Identifier: Apache-2.0
/**
 * 「简历制作台」这一批**新增**的界面文案。
 *
 * 为什么单独成文件：`messages/zh-CN.ts` 只剩几十行余量（单文件 500 行零豁免），而本轮
 * 一次要加四十来条。拆法保持"扁平点分 key、一个默认导出、`as const`"三件事不变——
 * `zh-CN.ts` 末尾 `...workbench` 展开合并，`MessageKey` 仍是`keyof` 合并后的字面量联合，
 * `t()` 调用点一行都不用改。
 *
 * ## 边界
 *
 * - **只放本次新增的 key**，既有 key 一律不动（`zh-CN.ts` 里已有的 `resume.measure.hint*`
 *   之类继续在原处，本文件不重复定义——重复定义会被 spread 静默覆盖，是最难发现的一类
 *   文案回退）。
 * - 新增文案的长度与语气按 `docs/ui-copy-guide.md`：标题 ≤7 字、正文 ≤30 字、Toast ≤20 字，
 *   不用感叹号与句号；按钮写具体动作（不写「确定」）。
 * - 弹窗标题与按钮名都是**简历制作台**（5 字）。禁用「工作台」三字——那是 `/skills`
 *   页面的名字，两者混写会让用户以为在说同一处。
 */

const workbench = {
  // ── 外壳：标题、三栏、动作 ─────────────────────────────────
  /** 按钮文案 + 弹窗标题（两处必须逐字一致，测试断言的是同一个词）。 */
  "workbench.title": "简历制作台",
  /** 中栏底部主按钮：显式保存（不是即时保存）。 */
  "workbench.action.save-content": "保存内容",
  /** 中栏底部次按钮：放弃这次未保存的修改。 */
  "workbench.action.discard-edits": "放弃修改",
  /** 中栏顶部状态条：后端正在按新参数重排。 */
  "workbench.status.relayouting": "正在按新设置重新排版…",
  /** 中栏顶部状态条：有未保存的改动。 */
  "workbench.status.unsaved": "内容还没保存",
  /** 窄屏（<1000px）提示：中栏不渲染，内容编辑回到弹窗。只在窄屏媒体查询里显示。 */
  "workbench.narrow.editor": "内容编辑已收进上方「编辑内容」",
  /** 中栏有未保存内容时，底部「手动调整」被禁用并说明原因（两个编辑器同时开会在草稿上打架）。 */
  "workbench.editor.blocked": "内容栏还有没保存的改动，先保存或放弃",

  // ── 画布 ───────────────────────────────────────────────────
  /** 纸面下方缩放条那一行的前半句：分页虚线与页数口径。 */
  "workbench.note.canvas": "按原始尺寸显示，虚线是分页位置（与当前 {pages} 页的设置一致）",
  /** 画布工具条第二句：缩放怎么用（工具条本身不放缩放按钮，见设计 Q4）。 */
  "workbench.note.zoom": "缩放用「放大预览」「缩小预览」两个按钮，也可以按住 Ctrl 滚滚轮",
  /**
   * 2026-11 起纸面下方缩放条那一行的后半句：缩放怎么用。
   *
   * 与上一句用「 · 」连成一句（分页说明 + 缩放提示），取代原先"画布上方浮一条说明、
   * 纸面下方再写一遍缩放"的重复。点名「纸面下方」是因为按钮真的在那里——只说"两个按钮"
   * 时用户会在工具栏里找。
   */
  "workbench.note.zoomInline": "缩放用下方按钮或按住 Ctrl 滚滚轮",

  // ── 左栏分组标题 ───────────────────────────────────────────
  /** T7d：v2 制作台左栏收成三组（旧 key 保留给其它宿主/生成配置，不删）。 */
  "workbench.group.template": "模板",
  "workbench.group.page": "版面",
  "workbench.group.style": "样式",
  /** 5.1：照片（原独立页签）并入排版参数，作为第四组。 */
  "workbench.group.photo": "照片",
  /** 第一组：模板与版式（L1 / L2，既有控件）。 */
  "workbench.group.layout": "模板与版式",
  /** 第二组：排版参数（L3，既有 `ResumeMeasureControls`）。 */
  "workbench.group.measure": "排版参数",
  /** 第三组：层次与间距（L3 新增 4 项）。 */
  "workbench.group.spacing": "层次与间距",
  /** 第四组：外观（颜色 4 项）。 */
  "workbench.group.appearance": "外观",

  // ── 问题 22 ①：左栏「新页」区块收起后的那一行 ──────────────
  /** 板块数是**实测值**（`document.sections` 里 `start_on_new_page` 为真的个数），所以带参数：
      写死「16 个板块」在用户删掉/新增板块之后就成了谎话。 */
  "workbench.newPage.summary": "分页：{count} 个板块设了新页",
  /** 一个都没设时换一句说法，而不是显示「0 个板块设了新页」。 */
  "workbench.newPage.summaryEmpty": "分页：没有板块设新页",

  // ── 三个新系数的名字 ───────────────────────────────────────
  /** `name_scale`：姓名是唯一"字号只属于它自己"的元素。 */
  "workbench.param.name-scale": "姓名大小",
  /** `section_title_scale`：7–8 个区块标题各占一行，缩 10% 累计能省近半行。 */
  "workbench.param.section-title-scale": "小节标题大小",
  /** `entry_gap`：同一区块内条目之间的距离（`section_gap` 管区块之间）。 */
  "workbench.param.entry-gap": "条目间距",
  "workbench.param.header-rule-gap": "页眉线位置",
  /** `section_gap`：两个区块之间的距离。标签优先取目录 `format_fields` 的同名字段，
   *  这里只是旧后端没下发时的回落（不能是空串，否则那一行的行首会空白）。 */
  "workbench.param.section-gap": "区块间距",

  // ── 参数项的通用交互文案（用 {label} 插值，避免每个参数各写三条）──
  /** 行首标签的双击/回车提示。 */
  "workbench.param.reset": "双击或按回车恢复默认",
  /** 行首标签的无障碍名（把"可双击"这条唯一可发现性说清）。 */
  "workbench.param.resetLabel": "{label}（双击或按回车恢复默认）",
  /** 滑杆的无障碍名。 */
  "workbench.param.sliderAria": "{label}（拖动调整，方向键微调）",
  /** 减号按钮的无障碍名。 */
  "workbench.param.decreaseAria": "减少{label}",
  /** 加号按钮的无障碍名。 */
  "workbench.param.increaseAria": "增加{label}",
  /** 颜色项的取色按钮无障碍名。 */
  "workbench.param.colorAria": "选择{label}",

  // ── 预设色板（避免用户从零调色）────────────────────────────
  /** 色板的区域名（读屏用）。 */
  "workbench.color.palette": "预设色板",
  "workbench.color.black": "黑",
  "workbench.color.graphite": "深灰",
  "workbench.color.navy": "深蓝",
  "workbench.color.forest": "墨绿",
  "workbench.color.wine": "暗红",
  /** 颜色行的值列：无覆盖时这一格写的不是色值而是状态。**最多 3 个字**——
      参数栏里这一格是 44px（14px 字号 × 3 = 42），4 个汉字会溢出（问题 21）。 */
  "workbench.color.followTemplate": "随模板",
  /** 外观第 5 格「条目标题」未单独设色时的状态：条目标题继承正文色。
      与「随模板」同长（3 字），参数栏那一格不会溢出。 */
  "workbench.color.followBody": "随正文",
  /** 第 5 格的 ⓘ：说明它写的是角色级覆盖，以及单条覆盖为什么优先。 */
  "workbench.color.entryTitleHint":
    "默认跟随正文颜色；与「角色样式 → 条目标题」同一个值。单条设过色的以单条为准。",
  /** 上面那句 ⓘ 的无障碍名。 */
  "workbench.color.entryTitleHintAria": "条目标题颜色说明",
  "workbench.param.paletteAria": "展开{label}的色板",

  // ── 编辑器（中栏与弹窗共用）────────────────────────────────
  /** 中栏标题。 */
  "workbench.column.editor": "简历内容",
  /** 三栏分隔条的无障碍名（参数栏那一侧）：拖动改宽，方向键微调。 */
  "workbench.resizer.params": "参数栏宽度（拖动或方向键调整，双击复位）",
  /** 三栏分隔条的无障碍名（内容栏那一侧）。 */
  "workbench.resizer.editor": "内容栏宽度（拖动或方向键调整，双击复位）",
  /** 动作条上的「一键恢复默认列宽」（参数栏 + 内容栏一起复位）。 */
  "workbench.widths.reset": "恢复默认列宽",
  /** 左栏页签条的读屏区域名（role=tablist）。 */
  "workbench.leftTabs.label": "制作台左栏面板",
  /** 自绘栏目条右侧三角按钮的无障碍名（纯图标，没有可见文字）。 */
  "workbench.tabs.more": "更多栏目",
  /** 栏目条的读屏区域名（`role="tablist"`）。 */
  "workbench.tabs.label": "简历内容栏目",
  /** 制作台顶部动作条：保存这次未保存的修改（与中栏底部「保存内容」同一件事）。 */
  "workbench.action.save-changes": "保存修改",
  /** 制作台顶部动作条：放弃这次未保存的修改（会先内联确认一次）。 */
  "workbench.action.cancel-changes": "取消修改",
  /**
   * 顶部动作条的另一种「保存」（0051）：这份记录还是**草稿**，内容与版式都没改过。
   *
   * 不能沿用「保存修改」——一个字都没改却出现"保存修改"，用户会以为按钮坏了；
   * 而这次点击真正做的事是"让这份简历出现在简历中心"。
   */
  "workbench.action.publish": "保存到简历中心",
  /** 草稿态下标题旁的浅色提示：说清"现在还看不见它"。 */
  "workbench.draft.hint": "未保存，保存后才会出现在简历中心",
  /** QW-2：部分成功提示里的动作——只重试正文那一步（版式已落库）。 */
  "workbench.action.retry-content": "重试正文",
  /** QW-5：会话草稿条上的基准版本。 */
  "workbench.draft.baseline": "暂存于第 {revision} 版",
  /** QW-5：服务端版本已前进时，恢复后保存会先走冲突处理（不静默覆盖）。 */
  "workbench.draft.revision-ahead": "服务端已有更新版本，保存时会先处理冲突",
  /** QW-5：超出预算不截短，明确告知"未能暂存"。 */
  "workbench.draft.too-large": "草稿超过 256 KB，未能暂存；改动还在这张页面里",
  /** QW-5：存储不可用时同样明确告知（与通用表单的静默降级不同）。 */
  "workbench.draft.unavailable": "浏览器不允许暂存草稿，改动还在这张页面里",

  // ── 编辑器的 8 个标签页（与弹窗逐字一致）───────────────────
  "editor.tab.basic": "基本信息",
  "editor.tab.education": "教育",
  "editor.tab.experience": "实习/工作",
  "editor.tab.campus": "校园经历",
  "editor.tab.projects": "项目",
  "editor.tab.skills": "技能",
  "editor.tab.awards": "荣誉",
  "editor.tab.writing": "写作增强",
  /** 保存失败（与既有文案逐字一致，测试按同一句话断言）。 */
  "editor.save.failed": "保存简历修改失败，请重试",
  /** 「填入我的资料全部数据」成功的 Toast。 */
  "editor.fillAll.applied": "已填入「我的资料」的内容",
  /** 窄屏下岗位参考栏折成折叠块的标题（弹窗形态才有）。 */
  "editor.reference.toggle": "查看岗位要求",

  // ── 字号控件（从 `ResumeMeasureControls` 迁出后仍需同一批文案）──
  "resume.measure.fontSize": "字号",
  "resume.measure.fontSizeReset": "双击或按回车恢复默认字号",
  "resume.measure.fontSizeResetLabel": "字号（双击或按回车恢复默认）",
  "resume.measure.fontSizeDecrease": "缩小字号",
  "resume.measure.fontSizeIncrease": "放大字号",
  "resume.measure.fontSizeSliderAria": "字号（拖动调整，方向键微调）",
  /** QW-4：直接输入字号的提示（0.1px 精度，px 是纸面字号，不是 pt/mm）。 */
  "resume.measure.fontSizeInputAria": "字号数值（可输入，回车确认）",
  "resume.measure.fontSizeInputHint": "可直接输入字号，回车确认",
  /** 空输入不是一个值：提示后不写入（不要当成 0）。 */
  "resume.measure.fontSizeInputEmpty": "请输入字号",
  /** 非法值（非数字 / 越界）提示：`{min}`、`{max}` 是允许范围。 */
  "resume.measure.fontSizeInputInvalid": "字号需在 {min} 到 {max}px 之间",
  /** 字号过小的打印提示：`{px}` 是最小安全字号。 */
  "resume.measure.fontTooSmall": "小于 {px}px 打印可能看不清",
  /** 「字体」这一行的标签（`ResumeFontControl` 的自有文案不动）。 */
  "resume.measure.fontLabel": "字体",
  /** 主预览工具栏的「更多排版」：把行距 / 页边距 / 字号 / 字体收进一个弹出面板（问题 8）。 */
  "resume.measure.more": "更多排版",
  /** 「更多排版」的悬停说明：一句话说清里面有什么。 */
  "resume.measure.moreHint": "行距、页边距、字号与字体",
  /** 弹出面板的无障碍标签。 */
  "resume.measure.moreAria": "更多排版设置（行距、页边距、字号、字体）",

  // ── 草稿差异（「上次没提交的内容」展开区）──────────────────────
  /** 草稿条上的入口：展开/收起差异清单。 */
  "draft.diff.show": "查看差异",
  "draft.diff.hide": "收起差异",
  /** 差异行里两侧的标签。 */
  "draft.diff.before": "当前",
  "draft.diff.after": "上次未提交",
  /** 有草稿、但展开后没有任何差异行时的说明（差异字段不在 diff 覆盖范围也算"一致"）。 */
  "draft.diff.same": "草稿与当前内容一致",
  /** 标量字段为空时的占位符（两列都要写，否则一行会看起来"什么都没有"）。 */
  "workbench.draftDiff.empty": "（空）",
  /** 列表字段没有任何增减/修改时的一侧文案。 */
  "workbench.draftDiff.none": "无",
  /** 列表字段：只在这一侧存在的条目数。 */
  "workbench.draftDiff.onlyHere": "独有 {count} 条",
  /** 列表字段：草稿多了几条。 */
  "workbench.draftDiff.added": "新增 {count} 条",
  /** 列表字段：两边都有、但内容改过几条。 */
  "workbench.draftDiff.modified": "改动 {count} 条",

  // ── 精确预览的空白页 ─────────────────────────────────────
  // 精确预览不再补空白纸（2026-10-24 用户口径：多页时后面补出来的空白页要去掉），
  // 所以原来那条「第 N 页 · 空白（上限 M 页）」的标注文案一并下线。

  /** 新建简历弹窗 footer 上的入口：先建一份空白简历，再去制作台排版。 */
  "workbench.action.open-from-new": "前往简历制作台",

  // ── 预览 · 草稿模式编辑（点纸面字段直接定位输入框）────────────
  /** 工具栏复选框的文案（勾了就点纸面跳输入框）。 */
  "preview.clickToEdit.label": "草稿模式编辑",
  /** 精确模式下不可用时的原因（复选框被禁用，靠 Tooltip 解释）。 */
  "preview.clickToEdit.exact": "精确预览是一张 PDF，纸面上没有可点的字段；切回草稿才能点",
  /** 草稿模式下勾选后的用法提示。 */
  "preview.clickToEdit.hint": "勾选后，点纸面上的文字就能跳到对应的输入框",

  // ── 制作台顶部动作条（整体保存 / 取消）─────────────────────────
  /** 「取消修改」的确认句：必须说清排版参数也会一起回滚，否则用户以为只丢内容。 */
  "workbench.actionbar.discard.body": "内容与排版参数都会回到打开制作台时的样子",
  /** 「关闭制作台」（Esc / × / 遮罩）的确认句：内容与版式都还没保存。 */
  "workbench.actionbar.discard.close-body": "内容与排版参数都还没保存，关掉制作台会一并丢掉",
  /** 同一处，但**只改了版式**：必须点名排版参数，否则用户以为关掉不会丢东西。 */
  "workbench.actionbar.discard.close-layout": "排版参数还没保存，关掉制作台会一并丢掉",

  // ── 关闭前的确认卡片（2026-10-24）────────────────────────────
  //
  // 制作台与简历预览都把 × 换成"自绘按钮 + `Popconfirm`"，Esc / 遮罩走同一条判断：
  // 有未保存的改动才问，干净就直接关。标题与确认按钮两个弹窗共用，描述按"丢的是什么"
  // 分开——只说"没保存"会让用户猜不出到底丢内容还是丢排版。
  /** 两张卡片的标题：说的是状态，不是"要删什么"（用户此刻只想关掉）。 */
  "workbench.close.title": "还有未保存的修改",
  /** 确认按钮：动作 + 后果一步到位（`common.action.discard` 只说"放弃修改"，没说会关）。 */
  "workbench.close.confirm": "放弃并关闭",
  /** 只有**内容**脏（排版没动过）。 */
  "workbench.close.body-content": "内容还没保存，关掉就丢了",
  /** 简历预览弹窗：那一层唯一会脏的东西就是排版设置。 */
  "resume.preview.close.body": "排版设置还没保存，关掉会一并丢掉",
  /** 制作台草稿且什么都没改就关：丢的不是"修改"，是这份简历本身（它还没进过简历中心）。 */
  "workbench.close.body-draft": "这份简历还没保存，关掉就不会出现在简历中心",

  // ── 「自动一页」的两句即时反馈（2026-10-24）────────────────────
  /** 保存成功：不许写死"已收进一页"——重排之后才知道到底进没进。 */
  "workbench.autofit.applied": "已按「{label}」收紧，如果仍超出会继续提示",
  /** 预览还没量出高度（`measureWithProbe` 返回 null）：说清下一步，不要静默什么都不做。 */
  "workbench.autofit.no-measure": "版面还在排版，稍等一下再点「自动一页」",
  /** 重新诊断失败：这一次不收紧，也不落库（宁可不动，也不存一套没量过的参数）。 */
  "workbench.autofit.analyze-failed": "没拿到这一版的排版结论，请稍后再试",
  /** 收紧方案落库失败（`PATCH /layout` 没成）。 */
  "workbench.autofit.save-failed": "保存排版设置失败，请重试",
  /** 「保存到简历中心」成功：成功提示必须含对象（去了哪）。 */
  "workbench.draft.published": "已保存到简历中心",
  /** 同一条路失败：说清动作与去处，别让用户以为"什么都没发生"。 */
  "workbench.draft.publish-failed": "保存到简历中心失败，请重试",

  // ── F4 投影消费：新建来源面板 / 资料候选 / 编辑器新栏目（2026-10-25）──
  // 全部来自当前方案投影（投影消费 DTO），不提供方案选择器；「去切换方案」跳资料页。
  "editor.sources.title": "资料来源",
  "editor.sources.hint": "只显示当前方案包含的板块",
  "editor.sources.switch": "去切换方案",
  "editor.sources.fill-basic": "带入基本信息",
  "editor.sources.fill-summary": "带入个人总结",
  "editor.sources.material-only": "仅素材",
  "editor.sources.custom": "自建板块",
  "editor.sources.custom-hint": "在简历内容的对应板块页签里编辑",
  "editor.sources.languages-hint": "语言能力独立成栏，可在对应页签编辑",
  "editor.sources.singleton": "单条",
  "editor.sources.entry-count": "{count} 条",
  "editor.sources.empty": "当前方案还没有包含任何板块",
  "editor.tab.credentials": "证书资质",
  "editor.tab.custom-sections": "自建板块",
  "resume.manual.loading": "正在读取当前方案资料…",
  "resume.manual.snapshot-stale": "资料已更新，请重新打开新建面板",
  "resume.manual.load-failed": "读取当前方案资料失败",
  "resume.manual.retry": "重新读取",
  "resume.manual.close": "关闭",
  "resume.manual.clearAll": "清空所有内容",
  "resume.manual.clearConfirm": "清空所有内容？板块结构会保留，字段值会清空",
  "resume.manual.unsaved": "有未保存的修改，关闭后会丢失",
  "resume.manual.keep-editing": "继续编辑",
  "resume.manual.discard-close": "关闭不保存",
  "resume.generate.group-title": "本次使用",
  "resume.generate.group-members": "{count} 个板块",
  "resume.generate.group-failed": "当前方案信息读取失败",
  "resume.generate.group-retry": "重试",
  "resume.generate.switch-group": "去切换方案",
  // 生成配置页顶部提示（QA：旧文案「生成过程约需 1-2 分钟」与实测 6s 不符）。
  "generate.config.model-hint":
    "当前模型：{model}。生成通常几秒到几十秒，取决于模型与篇幅；生成在后台进行，期间可关闭弹窗，完成后会自动提醒。",
  "generate.config.model-unknown": "未知",
  // 简历详情「本次使用」追溯（R-33）：方案已删除仍显示快照；资料/定义变了提示需重新生成。
  "resume.detail.group-usage.deleted": "方案已删除",
  "resume.detail.group-usage.deleted-hint": "该方案已删除；以下信息来自这份简历保存时的快照",
  "resume.detail.group-usage.stale-title": "资料或方案定义已更新",
  "resume.detail.group-usage.stale-body": "已保存简历不会自动变化，需重新生成才会体现在纸面上",
  /** 「资料已更新」压成一行后的尾段（正文进了 Tooltip，见 stale-body）。 */
  "resume.detail.group-usage.stale-action": "需重新生成",
  "editor.credentials.name-required": "请填写证照名称",
  "editor.custom-sections.empty": "还没有自建板块",
  "editor.custom-sections.add-entry": "添加条目",
  "editor.custom-sections.remove-entry": "删除这个条目",
  "editor.custom-sections.add-line": "添加标签行",
  "editor.custom-sections.remove-line": "删除这一行",
  "editor.custom-sections.remove-section": "删除这个板块",
  "editor.custom-sections.text": "主文本",
  // 没有字段定义时的兜底录入（与系统板块同一种固定字段形式，不再给自由标签行）。
  "editor.custom-sections.content": "内容",
  "editor.custom-sections.lines": "标签行",
  "editor.custom-sections.label": "标签",
  "editor.custom-sections.value": "值",

  // ── ISSUE-002：页签「+」→ 新建板块 / 从我的资料添加（2026-12-15）────────
  /** 弹窗标题（同时是页签「+」打开的唯一弹窗）。 */
  "editor.profile-section.title": "添加板块",
  "editor.profile-section.tab-create": "新建板块",
  "editor.profile-section.tab-profile": "从我的资料添加",
  "editor.profile-section.loading": "正在读取我的资料",
  "editor.profile-section.load-failed": "读取我的资料失败，请重试",
  "editor.profile-section.empty": "当前方案没有可添加的板块",
  "editor.profile-section.already-added": "已添加",
  "editor.profile-section.carry-content": "携带该板块的具体内容",
  "editor.profile-section.hint": "不勾选只加空板块，可稍后从资料填入",
  "editor.profile-section.add": "添加",

  // ── F9（R1）：新建简历与"我的资料"当前方案同步（2026-10-26）────────────
  // 初始内容 = 当前方案投影内容（两种模式一致）；页签按当前方案板块清单过滤；打开期间
  // 资料被别的窗口改掉时，未编辑自动重同步、已编辑给内联提示二选一。
  /** 新建简历弹窗标题：岗位模式带岗位名插值。 */
  "resume.manual.title.job": "自行编写「{title}」简历",
  "resume.manual.title.general": "从头编写通用简历",
  /** 编辑器说明行：已按当前方案预填 + 可改 + 改动不回写资料（三件事都要说清）。 */
  "resume.manual.description.job": "已按当前方案资料预填；可照岗位要求修改，改动不会写回我的资料",
  "resume.manual.description.general":
    "已按当前方案资料预填；可在此基础上修改，改动不会写回我的资料",
  /** 简历名称输入框（留空由后端按「姓名-自定义简历-时间」命名）。 */
  "resume.manual.name.aria": "简历名称",
  "resume.manual.name.placeholder": "简历名称（留空自动命名）",
  /** 保存按钮（原「保存手写简历」）。 */
  "resume.manual.save": "保存手写简历",
  /** 保存成功的 Toast：成功提示必须含对象。 */
  "resume.manual.saved.job": "手写简历已保存到简历中心",
  "resume.manual.saved.general": "通用简历已保存，可在简历中心查看",
  /** 「前往简历制作台」在有未保存修改时禁用：那条入口用初始内容建草稿，会丢当前编辑。 */
  "resume.manual.workbench-blocked": "有未保存的修改，先保存再前往制作台",

  /** 资料刷新提示（表单上方内联 Alert，不开第二个弹层、不用 modal.confirm）。 */
  "editor.profile-refresh.title": "我的资料已更新",
  "editor.profile-refresh.body": "有未保存的修改，没有自动覆盖",
  "editor.profile-refresh.apply": "用最新资料覆盖",
  "editor.profile-refresh.keep": "保留当前编辑",

  /** AI 生成弹窗：失败/取消/保存提示。 */
  "generate.saveLayoutFailed": "保存排版设置失败",
  "generate.relayoutFailed": "按新设置重新排版失败",
  "generate.loadResultFailed": "生成完成，但加载结果失败",
  "generate.taskTitle": "为「{job}」生成简历",
  "generate.taskTitleGeneral": "生成通用简历",
  "generate.startFailed": "启动生成失败，请重试",
  "generate.resultMissing": "生成完成，但结果记录缺失，请重试",
  "generate.cancelled": "已取消生成",
  "generate.failed": "生成失败，请重试",
  "generate.cancelFailed": "取消失败，请重试",
  "generate.recordNotSaved": "简历记录尚未保存完成，请稍后再试",
  "generate.changesSaved": "简历修改已保存",

  // ── 历史每一步的变更摘要（R-17）──────────────────────────────
  "workbench.history.change.untitledSection": "未命名板块",
  "workbench.history.change.untitledEntry": "未命名条目",
  "workbench.history.change.untitledField": "未命名字段",
  "workbench.history.change.more": "{main} 等 {count} 项",
  "workbench.history.change.sectionAdd": "新增板块「{section}」",
  "workbench.history.change.sectionRemove": "删除板块「{section}」",
  "workbench.history.change.sectionMove": "板块「{section}」移到第 {index} 位",
  "workbench.history.change.entryAdd": "「{section}」新增条目「{entry}」",
  "workbench.history.change.entryRemove": "「{section}」删除条目「{entry}」",
  "workbench.history.change.entryMove": "「{section}」条目「{entry}」移到第 {index} 位",
  "workbench.history.change.entryHide": "「{section}」隐藏条目「{entry}」",
  "workbench.history.change.entryShow": "「{section}」显示条目「{entry}」",
  "workbench.history.change.entryLayout": "「{section}」调整条目「{entry}」的排版",
  "workbench.history.change.fieldAdd": "「{entry}」新增字段「{field}」",
  "workbench.history.change.fieldRemove": "「{entry}」删除字段「{field}」",
  "workbench.history.change.fieldMove": "「{entry}」字段「{field}」移到第 {index} 位",
  "workbench.history.change.valueOne": "「{entry}」修改「{field}」",
  "workbench.history.change.valueMany": "「{entry}」正文 {count} 处修改（首个：「{field}」）",
  "workbench.history.change.layoutPages": "页数上限改为 {pages} 页",
  "workbench.history.change.layoutFont": "字号改为 {scale}",
  "workbench.history.change.layoutTemplate": "模板改为 {template}",
  "workbench.history.change.layoutFormat": "版式参数 {count} 项修改",

  // ── 智能排版（SmartLayoutControl / useSmartLayout）──────────────────
  "workbench.smartLayout.label": "智能排版",
  "workbench.smartLayout.hint":
    "按篇幅上限自动收紧或放大字号、行距和间距，四边页边距拉平一致；不改模板、文字和照片，结果可撤销",
  "workbench.smartLayout.hintAria": "智能排版的说明",
  "workbench.smartLayout.running": "正在排满…",
  "workbench.smartLayout.unlimitedDisabled": "先选具体篇幅上限（不限篇幅时无需排满）",
  "workbench.smartLayout.noMeasure": "版面还没排好，稍后再试",
  "workbench.smartLayout.probeFailed": "量不到版面高度，请稍后重试",
  "workbench.smartLayout.failed": "智能排版没有完成，请稍后重试",
  "workbench.smartLayout.undo": "撤销",
  "workbench.smartLayout.retry": "重试",
  "workbench.smartLayout.aiPick": "让 AI 帮我选更好看",
  "workbench.smartLayout.aiPicking": "AI 挑选中…",
  "workbench.smartLayout.aiFallback": "AI 没选出结果，已采用规则推荐",
  "workbench.smartLayout.done": "已铺满 {limit} 页 · 末页占用 {fill}%",
  "workbench.smartLayout.partial": "已尽量铺满 · 末页占用 {fill}%",
  "workbench.smartLayout.tooLittle":
    "内容较少，放大到上限仍只占 {fill}%（可补充内容或调小篇幅上限）",
  "workbench.smartLayout.expandCannot": "放大一档就会超出页数上限，已保持当前版式不变",
  "workbench.smartLayout.alreadyDone": "当前已排好（末页占用 {fill}%）",
  "workbench.smartLayout.extremeApplied":
    "已启用极限排版：字号约 {fontPx}px、行高 {lineHeight}、页边距 {padding}mm；打印或放大查看可能难以辨认",
  "workbench.smartLayout.stillOver": "已按最极限排版，仍超出上限 {over} 页；建议精简内容或增加页数",
  "workbench.smartLayout.appliedStillOver": "已应用，但实测还需 {pages} 页（上限 {limit}）",
  "workbench.smartLayout.appliedMismatch": "已应用，但实测与预期不符（末页占用 {fill}%）",
  "workbench.smartLayout.appliedButOver": "已应用但仍超出上限，可再点一次或精简内容",
  "workbench.smartLayout.cannotFit":
    "当前已是最紧版式，仍超出上限 {over} 页；建议精简内容或增加页数",
  "workbench.smartLayout.extremeConfirmTitle": "启用极限排版确认",
  "workbench.smartLayout.extremeConfirmBody":
    "常规收紧后仍差{pages}页。极限字号约 {fontPx}px、行高 {lineHeight}、区块间距 {gap}、页边距 {padding}mm，恐难读",
  "workbench.smartLayout.extremeConfirmOk": "仍要排满",
  "workbench.smartLayout.extremeConfirmCancel": "取消",
} as const;

export default workbench;
