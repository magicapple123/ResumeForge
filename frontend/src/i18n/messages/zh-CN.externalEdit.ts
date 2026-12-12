// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「在应用内改字 / 历史版本」（#5）的界面文案。
 *
 * 为什么单独成命名空间：这批 key 有五十余条，而 `zh-CN.resumesPage.ts` 与主文件都在
 * 500 行硬预算上；`resumesPage.external.*` 那一组讲的是"列表与只读的详情"，编辑流程
 * 是另一件事，混在一起会让两边都读不下去。
 *
 * ## 哪些 key 对应协议值、哪些是界面的话
 *
 * `externalEdit.reason.*` 的**后缀是后端的原因码**（`pdf_block_rotated` 等），前端只做
 * 翻译，不自己发明分类——后端新增一个分支时，这里回落到 `externalEdit.reason.unknown`。
 * `externalEdit.revisions.source.*` 同理（`upload` / `edit` / `restore`）。
 *
 * ## 措辞上刻意说清的几件事实
 *
 * - PDF 只能"覆盖式改字"：字体不是原字体（`keepFormatHint`）；
 * - 块变高**默认不动**下方内容，要动必须点按钮（`overflow.*` / `shift.*`）；
 * - 恢复历史是"再存一版"，不是"删掉后来的"（`revisions.restored`）。
 */

const externalEdit = {
  // ── 页签 ───────────────────────────────────────────────────
  "externalEdit.tab.edit": "编辑",
  "externalEdit.tab.revisions": "历史版本",
  "externalEdit.tab.suggestions": "建议",

  // ── Beta 标记（Q4：编辑 / 历史版本为实验性功能）─────────────
  "externalEdit.beta.tag": "Beta",
  "externalEdit.beta.tooltip": "实验性功能：仍在测试阶段，可能不稳定，效果可能不理想",
  "externalEdit.beta.editAlert":
    "原始文件不会被改动；每次修改都会另存一个新版本；改字效果可能不理想。",
  "externalEdit.beta.revisionsAlert": "历史版本仍在测试阶段，可能不稳定；恢复前请先确认版本内容。",

  // ── 取块 / 能力探测 ────────────────────────────────────────
  "externalEdit.blocksLoading": "正在分析这份文件能改哪些地方…",
  "externalEdit.blocksFailed": "没能读到这份文件的编辑单元",
  "externalEdit.blocksFailedHint": "可能是网络或服务暂时不可用；原件不受影响，可以重试。",
  // 404 单独一套话：原件文件真的不在了，这时再说"原件不受影响"是自相矛盾。
  "externalEdit.blocksMissingTitle": "原件文件已不在本机",
  "externalEdit.blocksMissingHint":
    "这份简历的原件文件已经不在这台机器上（可能被移动或删除了），没法在线改字。请重新上传这一份，或到「历史版本」里下载还能用的那一版。",
  "externalEdit.blocksEmpty": "这份文件里没有找到可改的文字",
  "externalEdit.unsupported.title": "这份文件不支持在线编辑",
  "externalEdit.unsupported.hint":
    "扫描件、已转曲（文字变成图形）的 PDF、加密或带表单的 PDF 都不能在线改字。请下载原件，用本地工具改完再重新上传。",
  "externalEdit.download": "下载原件",
  "externalEdit.blockWarnings": "编辑前先看这几条说明",
  "externalEdit.previewLoading": "正在渲染原件页面…",
  "externalEdit.previewFailed": "原件页面没能渲染出来",

  // ── 左侧选择区 ────────────────────────────────────────────
  "externalEdit.hint.pdf":
    "左边是原件页面，点一下要改的那一段（虚线的块不能改，原因见下方列表）。改完点右边「应用」。",
  "externalEdit.hint.docx": "点左边任意一段，再在右边改；表格里的文字暂不支持。",
  "externalEdit.hint.text": "整篇正文就是一个编辑单元，在右边直接改。",
  "externalEdit.hint.pick": "先在左边点一段文字，再在右边改。",
  "externalEdit.block.label": "第 {page} 页 · 第 {index} 段",
  "externalEdit.block.labelNoPage": "第 {index} 段",
  "externalEdit.block.empty": "（这一段没有文字）",
  "externalEdit.notEditableTitle": "这一块不能改",
  "externalEdit.notEditableList": "下面这些块不能改（已标出原因）",

  // ── 右侧表单 ──────────────────────────────────────────────
  "externalEdit.textarea.label": "要改成什么",
  "externalEdit.textarea.placeholder": "改完点「应用」，会另存成一个新版本",
  "externalEdit.chars": "{count} 字",
  "externalEdit.fontSize": "字号 {size} pt",
  "externalEdit.apply": "应用",
  "externalEdit.unchanged": "文字没有变化",
  "externalEdit.emptyText": "内容不能为空；要删掉这一段请用本地工具处理",
  "externalEdit.applyFailed": "这次没有改成",
  // #11 保存前预算：输入停下 300ms 后由服务端给出三态之一。
  "externalEdit.budget.checking": "正在算这段占多少空间…",
  "externalEdit.budget.unknown": "暂时估不出来，仍可直接保存",
  "externalEdit.budget.fits": "按原字号放得下",
  "externalEdit.budget.fitsLines": "按原字号放得下 · 还可写约 {lines} 行",
  "externalEdit.budget.scaled": "字号将缩到 {percent}% 才能放下",
  "externalEdit.budget.overflow": "超出 {delta} pt · 保存时可下移下方内容",
  "externalEdit.budget.confirmTitle": "这段放不下",
  "externalEdit.budget.confirmBody": "需要下移下方内容 {delta} pt",
  "externalEdit.budget.confirmOk": "下移并保存",
  "externalEdit.budget.confirmCancel": "返回修改",
  // #13：超时 ≠ 失败——后端可能已经写完，只是响应没回来。
  "externalEdit.timeout.title": "这次请求超时了",
  "externalEdit.timeout.hint":
    "服务端可能已经生成了新版本。请先到「历史版本」确认：如果多了一条，那一版就是这次的结果；如果没有，可以重试。",
  "externalEdit.timeout.openHistory": "去历史版本",
  // #13 读侧体检（L2）：块清单的单字块占比异常时提示，不阻止继续编辑。
  "externalEdit.health.damagedTitle": "这一版可能已损坏",
  "externalEdit.health.damagedHint":
    "这版的文字被拆成了很多单字块，多半是一次失败的下移留下的。建议从「历史版本」恢复到上一版，再继续编辑。",
  "externalEdit.health.restore": "去历史版本",
  "externalEdit.keepFormatHint":
    "PDF 只能覆盖式改字：字体用系统的中文字体（不是原字体），块内会按原宽度重新断行，页数与其它内容不动。",

  // ── 不可编辑的原因（后缀 = 后端原因码）──────────────────────
  "externalEdit.reason.pdf_block_not_found": "这一块已经不存在了，刷新后再试。",
  "externalEdit.reason.pdf_block_not_editable":
    "这一块不是普通文本（表格、图片或版式元素里的字）。",
  "externalEdit.reason.pdf_block_rotated": "这一块是旋转或倾斜的文字，只支持水平文字。",
  "externalEdit.reason.pdf_block_missing_glyphs": "这一块用的字体里缺字，改完显示不出来。",
  "externalEdit.reason.pdf_page_rotated": "这一页是旋转页，暂不支持。",
  "externalEdit.reason.pdf_erase_failed":
    "没能定位到这块文字在文件里的位置，为避免压坏原文已中止。",
  "externalEdit.reason.pdf_edit_verify_failed":
    "改完自检没通过（可能压到了别的内容），已放弃保存。",
  "externalEdit.reason.pdf_parse_failed": "这份 PDF 解析失败，无法定位文字。",
  "externalEdit.reason.pdf_encrypted": "这份 PDF 有加密保护。",
  "externalEdit.reason.pdf_form_fields": "这份 PDF 带可填写表单，暂不支持改字。",
  "externalEdit.reason.pdf_no_text_layer": "这份 PDF 没有文字层（扫描件或纯图片）。",
  "externalEdit.reason.pdf_outlined_text": "这份 PDF 的文字已转曲（变成图形），改不了。",
  "externalEdit.reason.pdf_unsupported": "这份 PDF 的格式不在支持范围内。",
  "externalEdit.reason.docx_text_in_table": "这一段在表格里，为避免打乱表格暂不支持。",
  "externalEdit.reason.docx_paragraph_not_editable": "这一段没有可改的文字（图片、空白或域代码）。",
  "externalEdit.reason.edit_unsupported_kind": "这个文件类型不支持在线编辑。",
  "externalEdit.reason.unknown": "这一块不能在线改。",

  // ── 历史版本 ──────────────────────────────────────────────
  "externalEdit.revisions.loading": "正在读取历史版本…",
  "externalEdit.revisions.failed": "读取历史版本失败",
  "externalEdit.revisions.empty": "还没有历史版本：这个文件只有当前这一份。",
  "externalEdit.revisions.chars": "{count} 字",
  "externalEdit.revisions.hasText": "有文字",
  "externalEdit.revisions.noText": "未提取到文字",
  "externalEdit.revisions.current": "当前版本",
  "externalEdit.revisions.currentActive": "正在使用 · 不可恢复",
  // #13 L1：只读相邻版本的 text_chars 推断出来的提示，不是判定。
  "externalEdit.revisions.suspicious": "可能已损坏",
  "externalEdit.revisions.suspiciousHint":
    "这一版比上一版多出很多字（或从有文字变成没文字），版面可能已被打散。建议看一眼对比再决定是否恢复上一版。",
  "externalEdit.revisions.sameFile": "内容同当前版本",
  "externalEdit.revisions.restore": "恢复此版本",
  "externalEdit.revisions.restoreRequest": "恢复…",
  "externalEdit.revisions.restoreFailed": "恢复失败",
  "externalEdit.revisions.restored": "已恢复到这个版本的内容（写成了一条新版本，历史不会被删除）",
  "externalEdit.revisions.restoreInitial": "恢复初版",
  "externalEdit.revisions.restoreInitialCurrent": "当前就是最初上传的版本",
  "externalEdit.revisions.restoreInitialMissing": "最初上传的版本已不在历史里",
  "externalEdit.revisions.restoreInitialConfirmTitle": "恢复初版？",
  "externalEdit.revisions.restoreInitialConfirmBody":
    "会用最初上传的文件再存一条新版本，当前版本切换为这一版；历史不会消失，之后仍可回到刚才那一版。",
  "externalEdit.revisions.restoreInitialOk": "恢复初版",
  "externalEdit.revisions.source.upload": "上传",
  "externalEdit.revisions.source.edit": "编辑",
  "externalEdit.revisions.source.restore": "恢复",
  "externalEdit.revisions.source.recognize": "机器识别",
  "externalEdit.revisions.source.unknown": "其它来源",
  "externalEdit.revisions.groupToday": "今天",
  "externalEdit.revisions.groupYesterday": "昨天",
  "externalEdit.revisions.groupEarlier": "更早",
  "externalEdit.revisions.groupCount": "{count} 个版本",
  "externalEdit.revisions.unchangedRun": "{count} 个无变化版本 · {from}、{to}",
  // ── #36：版本汇总与手动清理 ────────────────────────────────
  "externalEdit.revisions.summary": "共 {count} 版 · 占用 {size}",
  "externalEdit.revisions.cleanup": "清理旧版",
  "externalEdit.revisions.cleanupSelected": "已选 {count} 版",
  "externalEdit.revisions.cleanupConfirmTitle": "删除这些旧版？",
  "externalEdit.revisions.cleanupConfirmBody":
    "删除勾选的 {count} 个旧版本；当前版、原件与被引用版本保留",
  "externalEdit.revisions.cleanupOk": "删除旧版",
  "externalEdit.revisions.cleanupDone": "已删除 {count} 个旧版本",
  "externalEdit.revisions.cleanupFailed": "清理旧版本失败",
  "externalEdit.revisions.blocked.current": "当前版本不能删除",
  "externalEdit.revisions.blocked.original": "上传原件不能删除",
  "externalEdit.revisions.blocked.referenced": "已被投递引用，不能删除",
  "externalEdit.revisions.refCount": "被 {count} 条投递引用",

  // ── 详情弹层（T10）────────────────────────────────────────
  // #15：旧文案是「原件始终保留：改字会另存为新版本，历史版本不会消失。」，它紧挨着
  // 「原件」页签，读起来像"这一页是最初的那份"。实际默认显示的是**改过的当前版本**，
  // 所以这里要先说清「原件」页显示的是哪一版，再讲历史去哪找。
  "externalEdit.detail.hint":
    "改字会另存为新版本；最初上传的那一版一直保留在「历史版本」里，「原件」页显示的是当前版本。",

  // ── 原件预览工具栏（T10：pdf.js canvas + 自建工具栏）──────
  "externalEdit.original.loading": "正在渲染原件页面…",
  "externalEdit.original.failed": "原件没能渲染出来",
  "externalEdit.original.page": "第 {page} / {total} 页",
  "externalEdit.original.prev": "上一页",
  "externalEdit.original.next": "下一页",
  "externalEdit.original.zoomIn": "放大",
  "externalEdit.original.zoomOut": "缩小",
  "externalEdit.original.fitWidth": "适应宽度",
  "externalEdit.original.zoom": "{percent}%",
  "externalEdit.original.scanHint": "扫描件没有文字层：整页按原样显示，暗色下只压暗、不反色。",
  "externalEdit.original.darkHint": "暗色下文字页会反色，原件里的照片保持原色。",

  // ── 多格式预览（T10：DOCX / TXT / MD / .doc）──────────────
  "externalEdit.preview.docxFooter": "结构预览：按 Word 段落还原，字体、分栏与图表会与原文不同。",
  "externalEdit.preview.markdownFooter": "轻量预览：只还原标题、列表与加粗。",
  "externalEdit.preview.textFooter": "原文按等宽字体显示，保留换行与空格。",
  "externalEdit.preview.docHint":
    "旧版 .doc 无法在线预览。请用 Word 打开后「另存为 .docx」再重新上传。",
  "externalEdit.preview.empty": "这份文件里没有可显示的段落。",
  "externalEdit.preview.failed": "这份文件没能读出可预览的段落",

  // ── 块列表编辑（T11）──────────────────────────────────────
  "externalEdit.blocks.count": "可编辑 {editable} 段 / 共 {total} 段",
  "externalEdit.block.roleTitle": "标题",
  "externalEdit.block.roleBody": "正文",
  "externalEdit.block.locked": "锁定",
  "externalEdit.panel.original": "原文",
  "externalEdit.panel.newText": "改成",
  "externalEdit.panel.origChars": "原块 {count} 字",
  "externalEdit.panel.tooWide": "可能超出原块宽度",
  "externalEdit.reset": "重置",
  "externalEdit.success.title": "已生成第 {version} 版 · {chars} 字",
  "externalEdit.success.titleNoVersion": "已生成新版本 · {chars} 字",
  "externalEdit.success.hint": "原件不动，改的是新版本。",
  "externalEdit.success.viewOriginal": "查看修改后的原件",
  "externalEdit.success.viewText": "查看文本",

  // ── 历史版本：预览 / 差异 / 二次确认（T12）────────────────
  "externalEdit.revisions.preview": "预览",
  "externalEdit.revisions.previewHint": "预览打开的是那一版的原件，不会改动当前版本。",
  "externalEdit.revisions.previewCurrentHint": "当前版本就在「原件」页签里。",
  "externalEdit.revisions.previewUnsupported":
    "这一版只能在浏览器里下载后查看（非 PDF 的历史文件不做在线预览）。",
  "externalEdit.revisions.diff": "比上一版 {delta}",
  "externalEdit.revisions.first": "首版",
  "externalEdit.revisions.confirmTitle": "恢复到这个版本？",
  "externalEdit.revisions.confirmBody":
    "会把这一版的内容写成一条新版本，并成为当前版本；任何历史版本都不会被删除。",
  "externalEdit.revisions.confirmOk": "确认恢复",
  "externalEdit.revisions.confirmCancel": "取消",
  "externalEdit.revisions.compare": "对比",
  "externalEdit.revisions.compareHint": "并排看这一版与当前版本的正文差异。",

  // ── 原版 / 新版对比（T12）──────────────────────────────────
  "externalEdit.compare.left": "这一版 · {time}",
  "externalEdit.compare.right": "当前版本",
  "externalEdit.compare.added": "多 {count} 行",
  "externalEdit.compare.removed": "少 {count} 行",
  "externalEdit.compare.same": "两版正文一致",
  "externalEdit.compare.loading": "正在读取这一版的正文…",
  "externalEdit.compare.failed": "没能读到这一版的正文",
  "externalEdit.compare.noText": "这一版没有提取到文字，无法逐行对比；可以看原件预览。",
  "externalEdit.compare.tooLarge":
    "正文太长（单侧超过 {limit} 行），已跳过逐行对比；可以看原件预览，或直接恢复。",
  "externalEdit.compare.restoreHint": "恢复会写入一条新版本，历史版本不会被删除。",

  // ── 查看历史版本（T12：内容与预览一起切到那一版）────────────
  "externalEdit.versionView.notice": "正在查看历史版本（{time}），当前版本没有改变。",
  "externalEdit.versionView.noticeNoTime": "正在查看历史版本，当前版本没有改变。",
  // #15：提示条补上来源，与原件页版本条同一套标签（`revisions.source.*`），
  // 两处口径不一致时用户会以为说的是两个东西。来源未知（深链只给了版本 id）时仍用上面两条。
  "externalEdit.versionView.noticeWithSource":
    "正在查看历史版本（{source} · {time}），当前版本没有改变。",
  "externalEdit.versionView.noticeSourceNoTime": "正在查看历史版本（{source}），当前版本没有改变。",
  "externalEdit.versionView.back": "回到当前版本",
  "externalEdit.versionView.textLoading": "正在读取这一版的正文…",
  "externalEdit.versionView.textFailed": "没能读到这一版的正文",
  "externalEdit.versionView.noText": "这一版没有提取到文字。",
  // 编辑页签在"看历史版本"时：编辑永远落在当前版本上（块清单也来自当前文件）。
  "externalEdit.editCurrentVersionHint":
    "正在查看历史版本。这里的编辑会作用在当前版本上，那一版不会被修改。",

  // ── 原件页版本条（#15：这一页到底是哪一版）──────────────────
  /*
   * 页签仍叫「原件」（与「导出原件」一致），靠这条消歧：左边说"这一页是哪一版"，
   * 右边给一个到最初上传版的入口。来源协议值与 `revisions.source.*` 同源，
   * 所以 chip 复用 `revisionSourceKey()`，不另立一套名字。
   */
  "externalEdit.versionBar.current": "当前版本",
  "externalEdit.versionBar.currentEdited": "当前版本 · 经过改字",
  "externalEdit.versionBar.currentRestored": "当前版本 · 从历史版本恢复",
  "externalEdit.versionBar.currentRecognized": "当前版本 · 识别文字后生成",
  // upload 这一支**不写"当前"**：这一页就是最初上传的那份，写了反而又绕回歧义。
  "externalEdit.versionBar.uploaded": "最初上传的版本",
  "externalEdit.versionBar.savedAt": "保存于 {time}",
  "externalEdit.versionBar.viewUploaded": "查看最初上传的版本",
  // 最初那一版已被清理（#36）时的如实措辞：不假装还能跳到"最初"。
  "externalEdit.versionBar.viewEarliest": "查看最早版本",
  "externalEdit.versionBar.viewFailed": "没能读到历史版本，请稍后重试。",

  // ── 编辑页「原件」列（T11）─────────────────────────────────
  "externalEdit.blockPreview.title": "原件（当前这一段）",
  "externalEdit.blockPreview.page": "第 {page} 页",
  "externalEdit.blockPreview.textFoot": "该格式没有纸面坐标，这里只框出这一段原文。",
  "externalEdit.blockPreview.zoomHint": "双击恢复宽度",

  // ── 岗位化建议（#22，只给建议不改字）────────────────────────
  "externalEdit.suggestions.loading": "正在对照岗位生成建议…",
  "externalEdit.suggestions.failed": "生成建议失败",
  "externalEdit.suggestions.empty": "暂时没有可改进的建议",
  "externalEdit.suggestions.goEdit": "去修改",
  "externalEdit.suggestions.editDisabledHint": "编辑功能未开启，可在设置 → 实验性功能中开启。",
  "externalEdit.suggestions.locateFailed": "没能在当前版本里定位到这段原文，可在左侧清单手动查找。",
  "externalEdit.suggestions.priorityHigh": "高优先",
  "externalEdit.suggestions.priorityMedium": "中优先",
  "externalEdit.suggestions.priorityLow": "低优先",
  // Q3：先说明 → 开始生成（不自动跑）。外部简历不提供一键采纳，只能「去修改」。
  "externalEdit.suggestions.intro.title": "生成岗位优化建议",
  "externalEdit.suggestions.intro.body":
    "会读取这份简历与关联岗位 JD，调用一次大模型逐条生成建议；约 10–60 秒，可关闭窗口，完成后通知你。外部简历不提供一键采纳，可点「去修改」自己改。",
  "externalEdit.suggestions.action.start": "开始生成",
  "externalEdit.suggestions.scanning.elapsed": "正在生成建议…已用时 {seconds}s",
  "externalEdit.suggestions.scanning.hint": "可以关闭此窗口，生成会继续",
  "externalEdit.suggestions.action.cancel": "取消生成",
  "externalEdit.suggestions.action.regenerate": "重新生成建议",
  // Q-29：建议可整段复制给其他 agent 参考；单条与「复制全部」共用同一份格式化函数。
  "externalEdit.suggestions.copy.headerCompany": "【简历优化建议】{title}　目标：{company} · {job}",
  "externalEdit.suggestions.copy.headerJob": "【简历优化建议】{title}　目标：{job}",
  "externalEdit.suggestions.copy.suggestionLabel": "建议：",
  "externalEdit.suggestions.copy.evidenceLabel": "依据：",
  "externalEdit.suggestions.copy.single": "复制这条建议",
  "externalEdit.suggestions.copy.all": "复制全部",
  "externalEdit.suggestions.copy.success": "已复制",
  "externalEdit.suggestions.copy.failed": "复制失败，请手动选择文本",

  // ── 质量检测（Q3：文本检查 / 风险扫描 / ATS 三合一）───────────
  "externalEdit.quality.tabText": "文本检查",
  "externalEdit.quality.tabRisk": "风险扫描",
  "externalEdit.quality.tabAts": "ATS 检测",
  "externalEdit.quality.atsNotice":
    "外部简历只有提取出的纯文本：这里只做格式与关键词两项可证明的检查，不做信息位置与日期区间评分",

  // ── 扫描件 / 图片识别文字（#31）─────────────────────────────
  "externalEdit.recognize.action": "识别文字",
  "externalEdit.recognize.busy": "正在识别文字…",
  "externalEdit.recognize.hint":
    "扫描件、图片没有文字层，可由 OCR 或视觉模型识别成文字；识别结果需对照原件核对。",
  "externalEdit.recognize.disabledHint":
    "尚未配置识别模型，请先到设置页配置大模型或 DeepSeek Key。",
  "externalEdit.recognize.settings": "前往设置",
  "externalEdit.recognize.done": "已识别 {chars} 字，新版本已保存，请对照原件核对。",
  "externalEdit.recognize.failed": "识别文字失败",
  "externalEdit.recognize.taskLabel": "识别外部简历文字",
  "externalEdit.recognize.stopNote":
    "停止只保证不再进入模型识别段：OCR 那一段跑在第三方引擎里，无法中途掐断，已读出的结果不会保存。",
  "externalEdit.recognize.caution":
    "机器识别，需核对：文字由 OCR 或视觉模型提取，可能有误漏，请对照原件核对。",
};

export default externalEdit;
