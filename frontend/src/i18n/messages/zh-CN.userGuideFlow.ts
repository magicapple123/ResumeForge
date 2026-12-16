// SPDX-License-Identifier: Apache-2.0
/** 使用指南正文（续）：简历 / 助手 / 数据备份 / 快速开始 / 弹窗外壳（2026-10-28 从 userGuide 包拆出，压 500 行预算）。 */
/**
 * 使用指南：八步的标题、导语、要点与动作按钮，以及首启动「快速开始」与弹窗自身的按钮文案。
 *
 * 数据文件（features/user-guide/*.ts、quickStartPaths.ts）只存 `userGuide.*` key，
 * 正文里的 `**强调**` 与「引用控件名」原样保留：前者由 `UserGuideModal` 渲染成粗体，
 * 后者由 `features/user-guide/userGuideCopyRef.test.ts` 校验它确实存在于源码里。
 */
const userGuideFlow = {
  // ── 第 1 步 · 制作简历（resumeSteps.ts） ──
  "userGuideFlow.resume.step1.title": "制作简历",
  "userGuideFlow.resume.step1.heading": "按岗位生成，或写一份通用的",
  "userGuideFlow.resume.step1.description":
    "从岗位进入简历流程，预览后可只改点中的那一处，或用「手动调整」通改，再保存历史记录并导出。同一简历中心还收纳在别处生成的外部简历：默认打开原件预览，可看提取文本、按岗位看改进建议，扫描件能识别文字写入新版本。外部简历的「编辑」与「历史版本」属于实验性功能，默认关闭，在设置的「实验性功能」卡片里开启后才出现入口；关闭只隐藏入口，不删已有版本。",
  "userGuideFlow.resume.step1.point1.lead": "三种入口",
  "userGuideFlow.resume.step1.point1.text":
    "本页页头的「AI 生成」不绑定岗位，生成一份通用简历（按当前方案包含的板块取资料，不按方向筛选）；「新建简历」是按当前方案资料预填的手写入口，页签也只显示当前方案有的分区；从岗位详情进入的 AI 生成会按该岗位筛选资料并可选择美化程度。",
  "userGuideFlow.resume.step1.point2.lead": "长 CV 生成",
  "userGuideFlow.resume.step1.point2.text":
    "生成弹窗的「文档模式」可选「普通简历」（1–3 页）或「长 CV」（最多 10 页）。长 CV 只是显式选择的页数策略，不会自动切换；超页会如实提示，不自动缩小字号。",
  "userGuideFlow.resume.step1.point3.lead": "用于本次生成",
  "userGuideFlow.resume.step1.point3.text":
    "生成弹窗里的「职业场景（用于本次生成）」默认关闭；打开并选中场景后，服务端只发送允许的表达维度并冻结一份快照（不发送姓名、联系方式；就业状态默认不发送）。关闭时请求与旧版本完全一致。",
  "userGuideFlow.resume.step1.point4.lead": "通用简历",
  "userGuideFlow.resume.step1.point4.text":
    "方向还没定时用：不绑定岗位，入口是本页页头「新建简历」（标题「从头编写通用简历」），按当前方案预填资料；页签、页签名与可见字段随当前方案在创建时冻结，之后改方案不影响这份简历。另一个窗口改资料/切组后自动刷新；有未保存修改先问覆盖还是保留。顶部「顺序」可调板块顺序或同步资料，底部可清空；保存只写这份简历、不改资料。",
  "userGuideFlow.resume.step1.point5.lead": "从资料填入",
  "userGuideFlow.resume.step1.point5.text":
    "中栏顶部的「从我的资料填入」按钮点开才拉当前方案投影：选中条目时菜单只列能填进这条的候选（按来源去重），按钮上直接显示当前条目名；没选中条目时是「从我的资料添加」，列全量候选。选一条只补对应条目的空字段，不重复也不覆盖手写内容。资料变化或切换方案后再点开会重新取候选。",
  "userGuideFlow.resume.step1.point6.lead": "生成是后台任务",
  "userGuideFlow.resume.step1.point6.text":
    "弹窗里显示「整理资料 → 筛选资料 → 调用模型生成 → 校验修复 → 完成」的阶段条和「已接收 N 字」的实时计数——没有百分比，因为模型逐字输出、总长未知。",
  "userGuideFlow.resume.step1.point7.lead": "可以关掉弹窗",
  "userGuideFlow.resume.step1.point7.text":
    "关闭弹窗后任务会在后台继续。点击页顶任务条或「后台任务」里的任务名称，可回到对应页面查看原任务进度。生成完成后可从通知打开结果。",
  "userGuideFlow.resume.step1.point8.lead": "篇幅与字号",
  "userGuideFlow.resume.step1.point8.text":
    "生成前可选最大篇幅（1-3 页 A4）与字号（5-18px、0.1px 步进，小于 8px 会提示打印可能看不清），默认一页 + 标准字号；旁边「字体」可按这份简历挑一款已下载或已导入的字体（内置的思源黑体要先在设置里下载）。",
  "userGuideFlow.resume.step1.point9.lead": "字段语言",
  "userGuideFlow.resume.step1.point9.text":
    "导出前可以在排版设置里选「字段语言」，它只改小节标题与字段名（如 Education / Skills），不会翻译你写的内容（要翻译正文用双语版）。",
  "userGuideFlow.resume.step1.point10.lead": "版面诊断",
  "userGuideFlow.resume.step1.point10.text":
    "预览上方会显示正文**占了页面**的百分之多少，并告诉你该按什么顺序改；多页简历另看末页是否太空。",
  "userGuideFlow.resume.step1.point11.lead": "自动一页",
  "userGuideFlow.resume.step1.point11.text":
    "内容塞不下时按钮才会出现：它按「页边距 → 区块间距 → 行高 → 字号」逐档收紧，**够放下就停**，不会一步把字缩到最小。",
  "userGuideFlow.resume.step1.point12.lead": "缩到多小为止",
  "userGuideFlow.resume.step1.point12.text":
    "**自动一页**最多把字号缩到 11px（手动滑块可以更小，最小 5px）；排版参数收到最紧还是放不下时，它会如实说，而不是假装成功。",
  "userGuideFlow.resume.step1.point13.lead": "科研简历",
  "userGuideFlow.resume.step1.point13.text":
    "制作台中栏有学术成果、科研项目、知识产权三栏：题目、作者顺序与本人标记、发表状态（在投不会被写成已发表）、DOI / 链接都能录；左栏「文档模式」可切长 CV（上限 10 页，普通简历 1–3 页）。",
  "userGuideFlow.resume.step1.point14.lead": "语言能力独立栏目",
  "userGuideFlow.resume.step1.point14.text":
    "语言能力在简历里是独立栏目（制作台左栏也有独立「语言能力」页签），按语言（水平 · 证书 · 分数）展示、取得时间作行尾说明，不再并入专业技能；模型漏写时后端也会按资料补回。",
  "userGuideFlow.resume.step1.point15.lead": "版面优化",
  "userGuideFlow.resume.step1.point15.text":
    "预览「版面诊断」卡下方能按条件优化版面：先设「不动字号 / 最小页边距 / 目标篇幅」，再看最多 3 个候选（改了哪些参数、减少多少溢出、可读性影响）；点「应用这个方案」会把数值写回滑杆，不偷偷缩字号。",
  "userGuideFlow.resume.step1.point16.lead": "内容精简候选",
  "userGuideFlow.resume.step1.point16.text":
    "版面优化除收紧排版，还给内容层候选：合并重复条目、删除重复要点、合并短要点，有岗位信号时精简低相关要点；每个候选列出改动，先看差异、确认才写入（可撤销），无方案时说明原因。",
  "userGuideFlow.resume.step1.point17.lead": "来源与事实锁",
  "userGuideFlow.resume.step1.point17.text":
    "制作台左栏「来源核对」页签可查看来源链、关联覆盖与是否过期，也能建立 / 解除来源关联、新建手工来源、看影响面与修订；来源更新后可「采纳最新来源」写回正文（带版本条件与冲突提示）。事实锁仍生效：AI 改写命中锁定值会被拒并逐条列值，手动编辑不受限。",
  "userGuideFlow.resume.step1.point18.lead": "外发预览与用量",
  "userGuideFlow.resume.step1.point18.text":
    "设置页能看「外发前预览」（这次要发什么：目标服务、资料类别、附件、排除字段与正文）和「模型用量」（按任务 / 模型列调用数与 token；未知 token 不算 0）；预览正文只存在内存、不落盘。",
  "userGuideFlow.resume.step1.point19.lead": "本份简历结构",
  "userGuideFlow.resume.step1.point19.text":
    "制作台左栏「本份简历结构」按 板块 → 条目 → 位置分组：拖动排序、跨位置拖拽即改纸面去向，可复制、隐藏、锁内容或锁排版；顶部可搜索、收起条目、调板块顺序。条目字段排版在它下方；未收录清单默认收起、只留条数，展开可「补进简历」。隐藏内容不进任何导出。",
  "userGuideFlow.resume.step1.point20.lead": "保存冲突",
  "userGuideFlow.resume.step1.point20.text":
    "在「简历制作台」保存时，如果同一份简历已在别的窗口改过，会先让你选「用最新的 / 比较差异 / 另存副本」，**不会直接覆盖**别人的改动。",
  "userGuideFlow.resume.step1.point21.lead": "检查简历",
  "userGuideFlow.resume.step1.point21.text":
    "制作台动作条「检查」三层检查内容、排版与导出产物，问题分级并给修复入口，修完可复检；还会查关键链接与导出脱敏状态，导出前核对用服务端同快照摘要。",
  "userGuideFlow.resume.step1.point22.lead": "专业视图",
  "userGuideFlow.resume.step1.point22.text":
    "画布工具条能整页 / 适宽 / 100% 缩放、翻页、开辅助线和灰度校样；「命令」或 Cmd/Ctrl+Shift+P 打开命令面板，工作区预设只切面板可见性；「照片裁剪」只改取景、原图不动，可恢复原图，参数随这份简历保存；没裁剪时照片按原图比例展示、不会被强制裁成方框。",
  "userGuideFlow.resume.step1.point23.lead": "撤销与恢复",
  "userGuideFlow.resume.step1.point23.text":
    "制作台左栏的「历史」能一步步撤销或恢复：内容、排版、结构操作各记一步（连续输入合并成一步）；点某一步只看摘要，真正的回退按「撤销」。键盘 ⌘/Ctrl+Z 与 ⇧⌘/Ctrl+Z 同样可用；滑杆拖动只更新预览，松手才记一步，撤销一次退回整次拖动。",
  "userGuideFlow.resume.step1.point24.lead": "局部排版",
  "userGuideFlow.resume.step1.point24.text":
    "左栏分「模板 / 版面 / 样式」三组：样式组调字体字号、字距行距、页边距与颜色，未设过跟随模板；正文选中文字可用链接按钮（斜体已移除）。照片大小 40%–240%（100% 为经典基准）；照片、姓名大小、小节标题大小与条目间距是与模板无关的绝对尺寸，切模板不变；「技能每行」每行最多 1–4 个标签，长条目独占整行。",
  "userGuideFlow.resume.step1.point45.lead": "字段级排版",
  "userGuideFlow.resume.step1.point45.text":
    "中栏右键字段 chip 选「调整排版」：浮层分组可折叠并标出已调整项数，底部可一键「恢复跟随模板」；缩进时项目符号随文字一起移动，草稿与精确一致。颜色、行距、缩进、符号、对齐、字距都在浮层内，字号、加粗与段前后仍由左栏统管。",
  "userGuideFlow.resume.step1.point46.lead": "条目字段位置",
  "userGuideFlow.resume.step1.point46.text":
    "条目是三区卡：标题与元信息 / 灰色短字段 / 正文。字段可拖到标题行、元信息、正文前后灰字、正文或隐藏（数据保留）；也可在位置下拉选。标题布局可选左右 / 上下 / 元信息在上；点字段展开编辑，再点收起（Esc 也可）；字段隐藏/删除在字段右键菜单（Shift+F10），条目隐藏/移除在条目头右键菜单；显示回原位置。",
  "userGuideFlow.resume.step1.point25.lead": "分页控制",
  "userGuideFlow.resume.step1.point25.text":
    "左栏「版面」组设板块级「从新页开始」，条目级在「本份简历结构」里选条目设置；已设断页汇总在顶部可清除。断页只在精确预览与导出生效；分页报告按真实 PDF 测页数与溢出。",
  "userGuideFlow.resume.step1.point26.lead": "表达资产",
  "userGuideFlow.resume.step1.point26.text":
    "制作台左栏「表达资产库」页签收藏可复用的表达，按关键词 / 类型 / 语言 / 岗位标签检索；选中要插入的位置后一键插入（生成新对象，插入成功会自动选中这条新内容，方便接着改），删除进回收站、可在 Toast 里撤销。",
  "userGuideFlow.resume.step1.point27.lead": "命名版本",
  "userGuideFlow.resume.step1.point27.text":
    "制作台顶部「版本」保存不可变命名版本：可冻结、比较、恢复，恢复生成新的当前版本且历史与已投递记录不变。「岗位变体」独立编辑并可选路径同步；变体还能存独立排版并按变体导出。想按职业场景调整表达，可在「岗位变体」页先派生一条场景变体，再生成候选、看差异后采纳——源简历不会被改写。",
  "userGuideFlow.resume.step1.point28.lead": "双语版本",
  "userGuideFlow.resume.step1.point28.text":
    "制作台左栏「双语版本」页签做正文翻译：左右对照后点「生成翻译」逐项勾选采纳，只写该语言变体、不替换主稿；固定译法记进「术语表」。「预览英文版」可打开只读预览（含真实版式），关掉不影响主稿与未保存状态。",
  "userGuideFlow.resume.step1.point29.lead": "改写某一栏",
  "userGuideFlow.resume.step1.point29.text":
    "在「手动调整」里**选中要改的那段文字 → 右键 →「AI 润色」**：写下要求 → 生成 → 结果先给你看，点「替换选中」才写回；只把选中的那一段发给模型。不满意可以直接关掉，原文一字不动。",
  "userGuideFlow.resume.step1.point30.lead": "生成完会提醒你",
  "userGuideFlow.resume.step1.point30.text":
    "简历生成、岗位解读、匹配度分析、岗位优化建议这类要等模型的任务都先说明再开跑，生成中给「后台继续」——关掉窗口也能跑完（建议生成可随时取消），结束**弹窗提醒并响一声**（声音可在设置 → 通知 里关）。",
  "userGuideFlow.resume.step1.point31.lead": "写作增强",
  "userGuideFlow.resume.step1.point31.text":
    "编辑简历时**选中一段文字 → 右键 →「写作增强」**：可做 STAR 量化改写、话术生成器（简历版 / STAR 版 / 口述版）、多风格润色、中英互译。结果**写回你刚选中的那一段**（右键落在不可编辑的位置时动作变成「复制」）；还能任选两份简历做「版本对比」（纯本地计算、不调模型）。",
  "userGuideFlow.resume.step1.point32.lead": "选中就能润色",
  "userGuideFlow.resume.step1.point32.text":
    "选中文字后右键，菜单里有剪切/复制/粘贴/全选；在输入框、多行文本框或可编辑区域里还会多出「写作增强」与「AI 润色」两项。写一句要求 → 看结果 → 点「替换选中」才写回；只发送选中的这一段，不发送整份简历。",
  "userGuideFlow.resume.step1.point33.lead": "放大预览",
  "userGuideFlow.resume.step1.point33.text":
    "按住 **Ctrl**（macOS 为 **Cmd**）滚鼠标滚轮即可缩放预览，工具栏上也有放大 / 缩小 / 适应页面三个按钮。预览下方的「简历制作台」把参数、内容编辑、版面放在同一屏；**分边页边距只在制作台里**——「分边调整页边距」这个开关在生成前的配置页和预览工具栏都已经没有了。栏宽可拖动、可一键复位。",
  "userGuideFlow.resume.step1.point34.lead": "精确预览",
  "userGuideFlow.resume.step1.point34.text":
    "工具栏第一行的「草稿 / 精确」切换：**草稿**是浏览器实时排版，改样式不用重载整页、改一下立刻看到；**精确**按需逐页加载导出引擎排好的 PDF，与点「导出」下载到的完全一致，页数也照它报；加载与重排提示固定在可视区，多页不用滚到中间找。",
  "userGuideFlow.resume.step1.point35.lead": "保存前自检",
  "userGuideFlow.resume.step1.point35.text":
    "「质量检测」要先点「开始扫描」才跑：查重、敏感词、夸大风险、深挖风险点、合规与 ATS 本地检测；扫描中可取消，关掉窗口也会在后台跑完并通知。ATS 另给分项、覆盖率与逐条建议，关联了岗位时打开就自动带入 JD（只填不跑检测）。",
  "userGuideFlow.resume.step1.point36.lead": "模板",
  "userGuideFlow.resume.step1.point36.text":
    "五套模板另有只调参数的版式，生成前与预览时都能切换，模板一览可点缩略图看大图；「试用与对比」能拿当前内容并排比较两套版式的真实页数。切模板默认重置照片偏移与裁剪（边框保留），可勾选「保留全部微调」保留。",
  "userGuideFlow.resume.step1.point37.lead": "导出格式",
  "userGuideFlow.resume.step1.point37.text":
    "PDF 可直接下载（服务端生成），也可走浏览器打印（版式与预览一致）；另有 Word、HTML、纯文本、Markdown、JSON。带版面的四种格式由服务端同一份排版结果渲染，字段与顺序一致；JSON 输出新版文档结构。切「精确」看到的就是导出引擎排出的同一份 PDF。",
  "userGuideFlow.resume.step1.point38.lead": "水印与脱敏",
  "userGuideFlow.resume.step1.point38.text":
    "导出时可加自定义水印（**仅 HTML / PDF / Word**，纯文本与 Markdown、JSON 不支持，同时勾选会报错），或一键隐私脱敏（姓名 / 电话 / 邮箱 / 公司 / 学校等）。",
  "userGuideFlow.resume.step1.point39.lead": "导出交付包",
  "userGuideFlow.resume.step1.point39.text":
    "导出窗口可保存导出配置（格式、命名、水印/脱敏）并先预览真实 PDF；也能成套导出 zip（逐项哈希）并可选归档交付原件。弹窗顶部选「交付包」或「单独文件」。",
  "userGuideFlow.resume.step1.point40.lead": "给别人看",
  "userGuideFlow.resume.step1.point40.text":
    "用「离线分享包」：脱敏 HTML/PDF + 只读快照 + 评论回传文件，可选只读或可评论；可评论的包在详情里逐条处理「对象批注」，对象改过要「重新关联」，不会自动挂到别的条目上。包里的 resume.html 页脚有一行“由简历通生成 · 日期”；导出的 PDF 与 Word 不加任何 logo 或页脚。",
  "userGuideFlow.resume.step1.point41.lead": "内容超出页数",
  "userGuideFlow.resume.step1.point41.text":
    "草稿预览会把多页**上下摞成几张 A4**（按 A4 高度切分的近似分页）并提示约需几页、超出多少；要看真实分页就切「精确」——那是导出引擎排出的同一份 PDF。",
  "userGuideFlow.resume.step1.point42.lead": "保存之后",
  "userGuideFlow.resume.step1.point42.text":
    "可回看关联岗位，也能给每条简历加一条**备注**标记用途——备注现在在列表里单独成列（折叠组显示最新版本的），右键或「更多操作」里的「修改备注」直接改；列表还能按**岗位**筛选（地址里带 `?job_id=`，存成书签可直达）。",
  "userGuideFlow.resume.step1.point43.lead": "投递存档",
  "userGuideFlow.resume.step1.point43.text":
    "每条交付记录旁都能**下载存档**；简历中心的「交付存档」还能在原简历删除后按标题、公司和来源找回历史记录。文件按冻结内容与参数重新生成，可能略有差异，界面会说明并给出历史指纹。",
  "userGuideFlow.resume.step1.point44.lead": "批量选择",
  "userGuideFlow.resume.step1.point44.text":
    "在简历中心、备选岗位、助手会话或消息、历史面试、深挖、提醒、题库、填充记录、知识库、资料箱、事实台账、面经、内推与投递记录明细等列表的条目上**右键**，选择「批量选择」进入多选，统一确认后删除（都进回收站可恢复）。简历中心也有常驻的「批量选择」按钮；勾选时表格不上下跳，收藏只禁用被点的那一颗星。",
  "userGuideFlow.resume.step1.actionLabel": "查看简历中心",
  // ── 第 1 步 · 求职助手（assistantSteps.ts） ──
  "userGuideFlow.assistant.step1.title": "求职助手",
  "userGuideFlow.assistant.step1.heading": "让助手直接帮你处理数据",
  "userGuideFlow.assistant.step1.description":
    "可以问它项目里的任何事，也可以让它在明确告知后直接改动数据；在其它页面遇到问题时，单击投投悬浮球即可打开它，**双击**则打开「投投剪贴板」存放常贴的资料片段。助手页顶部还会显示**今日简报**（值得投的新岗位、7 天没回音、面试倒计时等）与**回答视角**切换（通用 / HR / 面试官 / 猎头）。",
  "userGuideFlow.assistant.step1.point1.lead": "它能查到什么",
  "userGuideFlow.assistant.step1.point1.text":
    "岗位、备选岗位、资料箱、简历版式、个人资料之外，还能查提醒、内推、面经、题库历史、复盘历史、知识库、求职统计和分享包；也能汇总投递记录的失败原因帮你诊断。",
  "userGuideFlow.assistant.step1.point2.lead": "它能改什么",
  "userGuideFlow.assistant.step1.point2.text":
    "能**新增和修改知识库条目、记一条提醒、新建或更新求职进度记录**，还能录入面经与内推、把提醒标记完成、给简历收藏或备注；结构化条目（教育 / 工作 / 项目 / 技能 / 奖项）只能**追加一条**。",
  "userGuideFlow.assistant.step1.point3.lead": "时间感知",
  "userGuideFlow.assistant.step1.point3.text":
    "回答前会拿到本地日期、时间与星期；深夜提问，它会先提醒你早点休息。",
  "userGuideFlow.assistant.step1.point4.lead": "不会替你删除",
  "userGuideFlow.assistant.step1.point4.text":
    "**但它不会替你删除任何数据**：没有删除类工具，要删只能你自己在对应页面或回收站操作。",
  "userGuideFlow.assistant.step1.point5.lead": "会先查证",
  "userGuideFlow.assistant.step1.point5.text":
    "涉及你数据的结论（「你有几个岗位 / 提醒 / 内推」）会先用工具查证再回答，不凭猜；只在你明确要求时才写入。",
  "userGuideFlow.assistant.step1.point6.lead": "一眼可见",
  "userGuideFlow.assistant.step1.point6.text":
    "每次改动记在回复里的「助手做了什么」，标题**直接写明「改动了 N 项」或「N 项失败」**，不展开也知道。",
  "userGuideFlow.assistant.step1.point7.lead": "读取与权限",
  "userGuideFlow.assistant.step1.point7.text":
    "默认「仅查看」只给脱敏资料（去掉姓名、电话、邮箱、照片）。要让助手读真实资料，把输入框旁的数据权限切到「放宽读取」或「完全权限」——这些内容会随提问发给你配置的服务商；设置页存全局默认，下拉只覆盖当前对话、换设备不同步。「完全权限」直接改数据、不逐条确认（技能新建/修改仍需确认）。",
  "userGuideFlow.assistant.step1.point8.lead": "贴图提问",
  "userGuideFlow.assistant.step1.point8.text":
    "输入框里可以**直接粘贴截图**（Ctrl+V）或点「附件」选文件（最多 4 个、单个 ≤ 2 MB）；贴着图的那一步问完，紧接的下一句里这张图还会再带上一次，再往后就不重复发了。悬浮球卡片里一样能用。",
  "userGuideFlow.assistant.step1.point9.lead": "允许联网",
  "userGuideFlow.assistant.step1.point9.text":
    "打开后助手拿到一个搜索工具，由它自己决定搜什么、换关键词多搜（一轮合计默认最多 5 次，可在设置里调到 1–50，全部由工具发起，开箱没有开场资料）；**次数用完它会先给一段阶段性总结并停下**，由你决定要不要继续。来源收在回答下方「参考来源（N）」，点标题可开原网页。",
  "userGuideFlow.assistant.step1.point10.lead": "按消息用技能",
  "userGuideFlow.assistant.step1.point10.text":
    "顶部 chip 是**下一条消息要用的技能**：勾选后发送，这条就按它回答，发送后自动清空。点 × 移除，行末「技能」按钮打开菜单。**技能不再对整个对话生效**：旧会话里的技能不会再注入，首次打开会给一次提示；一条消息最多 8 个。",
  "userGuideFlow.assistant.step1.point11.lead": "新建技能",
  "userGuideFlow.assistant.step1.point11.text":
    "要新建或改提示词，去侧栏的「**工作台 → 技能**」；技能库里不再有启用开关——启用改为在对话输入区勾选。",
  "userGuideFlow.assistant.step1.point12.lead": "会话管理",
  "userGuideFlow.assistant.step1.point12.text":
    "左侧会话列表的「⋮」或右键可重命名、置顶、复制分享链接、在新对话中继续、归档与删除，也能导出 Markdown 或存进资料箱。",
  "userGuideFlow.assistant.step1.point13.lead": "消息操作",
  "userGuideFlow.assistant.step1.point13.text":
    "右键任意一条消息打开菜单：引用、复制、编辑（改完删掉这条及后续再重跑）、重新生成与删除都在里面。失败的回答旁边直接给「重试」；这轮已写入过数据时不给普通重试，避免重复写入。生成中仍可继续输入：Enter 先排队（最多 3 条），「停止」后队列保留、「继续发送」再发。",
  "userGuideFlow.assistant.step1.point14.lead": "思考过程",
  "userGuideFlow.assistant.step1.point14.text":
    "有思考模式的模型可以在输入框右侧调「思考强度」，开启后回复下方会出现默认折叠的「思考过程」。发送键左边还会显示**当前模型名（只读）**：鼠标悬停能看到记录名与「在顶部切换」；切模型请用页头下拉，切完这里会跟着更新。",
  "userGuideFlow.assistant.step1.point15.lead": "多步任务",
  "userGuideFlow.assistant.step1.point15.text":
    "让它批量改简历或评估岗位时，会先列步骤和预计模型调用次数；写入前停在「待你确认」，逐条给出改前改后，确认后才落笔且只写一次。三视角会诊跑完后，结论留在助手页「已结束」里，随时回看。",
  "userGuideFlow.assistant.step1.point16.lead": "别的生成也能停",
  "userGuideFlow.assistant.step1.point16.text":
    "每一处 AI 生成都有「停止」，点了是服务端真的收手、不再烧模型调用；切页去忙别的，页头「后台任务」仍在跑，回来结果还在。",
  "userGuideFlow.assistant.step1.actionLabel": "打开求职助手",
  // ── 第 2 步 · 资料箱、知识库与工作台（assistantSteps.ts） ──
  "userGuideFlow.assistant.step2.title": "资料箱、知识库与工作台",
  "userGuideFlow.assistant.step2.heading": "存放资料与知识，打造自己的助手与模板",
  "userGuideFlow.assistant.step2.description":
    "资料箱放零散资料，知识库沉淀成文笔记，工作台里自制技能与模板。",
  "userGuideFlow.assistant.step2.point1.lead": "资料箱",
  "userGuideFlow.assistant.step2.point1.text":
    "支持写正文、贴链接、传图片与文本文件，文件可以直接拖进来；点卡片看详情（正文全文、备注与附件清单），助手能读取它们并帮你整理。",
  "userGuideFlow.assistant.step2.point2.lead": "我的文件",
  "userGuideFlow.assistant.step2.point2.text":
    "存入的文件都收在资料箱「我的文件」页签：图片、文档、PDF 一眼可见、随时打开；它们属于当前数据集，导出/导入与升级都不会丢",
  "userGuideFlow.assistant.step2.point3.lead": "知识库",
  "userGuideFlow.assistant.step2.point3.text":
    "沉淀成文内容——面经总结、简历技巧、求职策略、面试问答、行业笔记等；带分类与标签，正文支持 Markdown，可搜索、增删改，点卡片直接读全文。每条可以写「为什么记这条」与摘要要点，可按公司筛选，也能用语义检索找近义笔记；助手长回答、面试复盘、投递失败与简历诊断都能一键存成条目。",
  "userGuideFlow.assistant.step2.point4.lead": "两者的分工",
  "userGuideFlow.assistant.step2.point4.text":
    "资料箱放**还没成体系的零散资料**，知识库放**整理成文、愿意反复看的笔记**。",
  "userGuideFlow.assistant.step2.point5.lead": "编辑快捷键",
  "userGuideFlow.assistant.step2.point5.text":
    "资料箱与知识库编辑弹窗支持 **Ctrl / ⌘ + S** 或 **Ctrl / ⌘ + Enter** 保存；标题报错时保留正文，修正后可继续保存。",
  "userGuideFlow.assistant.step2.point6.lead": "对话也能存",
  "userGuideFlow.assistant.step2.point6.text":
    "助手对话右侧的「⋮」可以把这段对话导出成 Markdown，或一键存进资料箱。",
  "userGuideFlow.assistant.step2.point7.lead": "技能",
  "userGuideFlow.assistant.step2.point7.text":
    "工作台的「技能」是提示词 + 可带的知识文件，新建、编辑、导入都在这里；**启用改为在对话里做**（只对那个对话生效，新对话默认不启用，最多 8 个）。从对话生成的技能先是「待验证」，验证通过前不能在对话里启用。提示词上限 12,000 字，知识文件最多 30 个、单文件 20,000 字、合计 60,000 字。",
  "userGuideFlow.assistant.step2.point8.lead": "版式",
  "userGuideFlow.assistant.step2.point8.text":
    "工作台「版式」里内置版式直接列出来，点「自制版式」只填参数（行高、页边距、区块间距、强调色），不用写代码；想压进一页时这是最快的办法。自制模板与导入 HTML 的入口已下线，已有模板仍按原样渲染。",
  "userGuideFlow.assistant.step2.point9.lead": "找助手做版式",
  "userGuideFlow.assistant.step2.point9.text":
    "版式页有「找求职助手制作」入口，可以让助手新建或修改**版式**，最终仍要在工作台里保存；助手只改你提到的参数，清不掉已经设过的项。",
  "userGuideFlow.assistant.step2.point10.lead": "速览、自测与复习",
  "userGuideFlow.assistant.step2.point10.text":
    "页头「面试速览」按公司一页汇总调研、面经、问答与反问，可打印；「抽题自测」把问答卡翻面看答案。详情弹窗标注来源是否还在（待补来源 / 来源已删除）；「复习队列」按还记得 / 需要重写 / 跳过逐条复核。",
  "userGuideFlow.assistant.step2.actionLabel": "打开资料箱",
  // ── 第 1 步 · 数据备份与更新（dataBackupSteps.ts） ──
  // ── 求职邮件中心（2026-12，mailSteps.ts）──
  "userGuideFlow.mail.step1.title": "查收与回复求职邮件",
  "userGuideFlow.mail.step1.heading": "面试通知、测评截止和 HR 回复都在邮箱里",
  "userGuideFlow.mail.step1.description":
    "绑定常用邮箱后，收件、回复、简历附件与岗位进度在同一页完成；识别只给建议，不替你改数据。",
  "userGuideFlow.mail.step1.point1.lead": "先绑定邮箱",
  "userGuideFlow.mail.step1.point1.text":
    "QQ/163 填授权码，通用邮箱填 IMAP/SMTP，Gmail 与 Outlook 用 OAuth；授权存系统安全存储，重启自动恢复，不会隔三差五要求重登。",
  "userGuideFlow.mail.step1.point2.lead": "首次同步90天",
  "userGuideFlow.mail.step1.point2.text":
    "首次会完整收取近 90 天收件箱并同步已发送 / 草稿 / 归档 / 垃圾邮件，之后增量同步；运行期间默认每 5 分钟同步一次，也可手动点「同步最新状态」。",
  "userGuideFlow.mail.step1.point3.lead": "阅读与对账",
  "userGuideFlow.mail.step1.point3.text":
    "邮件正文保留原样式（沙箱隔离渲染，脚本与远程图仍拦截），旧邮件打开时自动重拉重洗；列表摘要为纯文本。外部删除、已读、星标或回复同步后与服务器一致，只有完整同步成功才删本地邮件。",
  "userGuideFlow.mail.step1.point4.lead": "回复全部的条件",
  "userGuideFlow.mail.step1.point4.text":
    "当前账户是唯一收件人且没有抄送时不显示「回复全部」；有其它 To/Cc 时才显示，并自动排除你自己、去重。",
  "userGuideFlow.mail.step1.point5.lead": "三类附件混合加",
  "userGuideFlow.mail.step1.point5.text":
    "回复和写信都可加内部简历（真实导出）、外部简历原件或设备上的任意文件；发送失败会保留正文与附件，不会丢。",
  "userGuideFlow.mail.step1.point6.lead": "识别依据可核对",
  "userGuideFlow.mail.step1.point6.text":
    "新增「垃圾邮件」页签（只能查看与移回，不能标记垃圾）：误判的求职邮件同时在全部 / 求职 / 未读 / 已星标带源标记，行菜单「不是垃圾邮件」移回收件箱；识别依据可核对，进度与提醒确认后才写入。",
  "userGuideFlow.mail.step1.point7.lead": "AI 只出草稿",
  "userGuideFlow.mail.step1.point7.text":
    "回复和写信可按自定义语气、篇幅和要求生成草稿，发送前先看外发预览；草稿可改，永远不会自动发出。",
  "userGuideFlow.mail.step1.point8.lead": "投投读邮件默认关",
  "userGuideFlow.mail.step1.point8.text":
    "助手读取邮件是独立权限，升级后默认关闭；开启后默认只读求职邮件，可扩到当前会话、指定账户或全部，读取不会改变已读状态。",
  "userGuideFlow.mail.step1.actionLabel": "前往邮件",
  "userGuideFlow.dataBackup.step1.title": "数据备份与更新",
  "userGuideFlow.dataBackup.step1.heading": "把数据带走，或换一份",
  "userGuideFlow.dataBackup.step1.description": "所有数据都在这台电脑上；换机器前先导出一份。",
  "userGuideFlow.dataBackup.step1.point1.lead": "删除先进回收站",
  "userGuideFlow.dataBackup.step1.point1.text":
    "岗位、备选岗位、简历、投递记录、事实台账条目、资料箱里的资料、助手会话、内推、提醒、面经、分享包，以及资料方案、自建板块/字段和资料条目，删除后先进侧栏「回收站」。",
  "userGuideFlow.dataBackup.step1.point2.lead": "能恢复",
  "userGuideFlow.dataBackup.step1.point2.text":
    "在回收站可以一键恢复，也能多选后一次性恢复或彻底删除；只有点「彻底删除」才会真正抹掉，而且会再确认一次。",
  "userGuideFlow.dataBackup.step1.point3.lead": "回收站之外查不到",
  "userGuideFlow.dataBackup.step1.point3.text":
    "回收站里的内容不会再出现在其它页面（列表、首页统计、搜索都查不到）。",
  "userGuideFlow.dataBackup.step1.point4.lead": "导出备份",
  "userGuideFlow.dataBackup.step1.point4.text":
    "设置里的「数据集」可把当前（或全部）数据集连同附件、自定义字体与全局模型配置导出成一个压缩包，新电脑上导入即可还原；自动备份只是数据库快照，不含附件与字体。包外还有数据目录项时会提示「另有 N 项未纳入备份」，明细在包内 manifest.json。",
  "userGuideFlow.dataBackup.step1.point5.lead": "保存位置",
  "userGuideFlow.dataBackup.step1.point5.text":
    "设置「数据」页签可指定导出内容的保存文件夹；本机前端导出时会同时写入该目录，远程或跨站请求不会触发本机文件读写",
  "userGuideFlow.dataBackup.step1.point6.lead": "多份数据集",
  "userGuideFlow.dataBackup.step1.point6.text":
    "导入默认新建一份，不碰当前正在用的那份；也能**新建一份空白数据集**从头开始记录。导入前先检查整包附件（校验和/同名冲突），有问题整次拒绝且本机原文件不动；确认后可选择跳过有问题的附件只导入库内容。",
  "userGuideFlow.dataBackup.step1.point7.lead": "存储与备份",
  "userGuideFlow.dataBackup.step1.point7.text":
    "设置 → 数据与存储底部能看到数据目录各分项占了多少磁盘；迁移时留在 backups/ 里的数据库快照也会列出来——不需要的可以逐份确认后移到本地数据目录下的回收目录，随时能在文件管理器里找回来，系统不会自动清理。",
  "userGuideFlow.dataBackup.step1.point8.lead": "Key 去留",
  "userGuideFlow.dataBackup.step1.point8.text":
    "备份默认包含大模型 API Key，不需要时可在导出前取消勾选「备份中包含大模型 API Key」；恢复后建议到模型配置测试连接；旧版本导出的备份仍可导入，含 Key / 含字体（格式 6 与 7）的新包被旧版导入时会提示升级——跨大版本迁移请在同版本之间导出/导入。",
  "userGuideFlow.dataBackup.step1.point9.lead": "精简侧栏",
  "userGuideFlow.dataBackup.step1.point9.text":
    "设置 → 外观与语言 → 「界面与导航」里可以关掉侧栏里用不到的模块，卡片标题栏的「恢复默认显示」一键还原；隐藏只收起入口、不删数据。同一个分组里还有「桌面托盘图标」开关（默认关，关闭时跟随应用内主题）和「开机时自动启动」（读系统启动项，读不到时置灰）。",
  "userGuideFlow.dataBackup.step1.point10.lead": "窄屏与键盘",
  "userGuideFlow.dataBackup.step1.point10.text":
    "窄窗口点**「打开导航」**切换页面，「我的空间」仍在页头；键盘按 Tab 可先到「跳到主要内容」，按回车直接进入正文。常用动作有快捷键：Ctrl/⌘+K 搜索、Ctrl/⌘+S 保存、Ctrl/⌘+Z 撤回、Ctrl/⌘+J 开关助手；「设置 → 操作习惯 → 快捷键」可改键。",
  "userGuideFlow.dataBackup.step1.point11.lead": "检查更新",
  "userGuideFlow.dataBackup.step1.point11.text":
    "页头刷新可检查更新，设置 → 更新与帮助支持后台下载；读取失败点「重试读取状态」。Windows 点「重启并安装」，安装时显示等待窗口，完成后自动打开；macOS / Linux 用 update 脚本，仅替换程序，保留 data/ 与 .env。新版本才弹窗；「稍后」静音 24 小时，「跳过此版本」不再提醒。",
  "userGuideFlow.dataBackup.step1.point12.lead": "想卸载",
  "userGuideFlow.dataBackup.step1.point12.text":
    "Windows 双击项目目录里的 uninstall.cmd：默认只删启动器生成的环境与缓存，保留 data/ 与 .env；确认连数据一起删用 uninstall.cmd -Purge。macOS 不需要卸载脚本——直接删掉项目文件夹就是干净卸载。",
  "userGuideFlow.dataBackup.step1.point13.lead": "开始与停止",
  "userGuideFlow.dataBackup.step1.point13.text":
    "Windows 双击 start.cmd / stop.cmd，macOS 双击 start.command / stop.command；零依赖一键启动。macOS 首次打开可能被拦一次，**右键点它 → 打开**。Linux 执行 bash start.sh / stop.sh（AppImage 需赋执行位）。",
  "userGuideFlow.dataBackup.step1.point14.lead": "看源码",
  "userGuideFlow.dataBackup.step1.point14.text":
    "**页头「退出」左边**是 GitHub 图标，点开就是源码与 Issue 页面；更靠左那个标签显示**当前数据集**（点它直接打开菜单切换，菜单底部的「新建数据集…」还能就地再建一份）。**头像左边的「我的空间」** 是「我的资料」等私人页面的入口，头像本身则是你资料里当前用的那张照片。",
  "userGuideFlow.dataBackup.step1.point15.lead": "再看指南",
  "userGuideFlow.dataBackup.step1.point15.text":
    "侧栏底部的「使用指南」随时可以再打开；「退出」在页头，会把前端与后端进程一起停掉（浏览器不允许脚本关闭本页，退出后顺手关掉标签页即可）。",
  "userGuideFlow.dataBackup.step1.point16.lead": "先在线试用",
  "userGuideFlow.dataBackup.step1.point16.text":
    "还没装或想先熟悉界面，可以去官网页的「在线体验」点一遍；那是只读演示版，**没有接入真实模型**，AI 回复是预录回放，改动不会保存。",
  "userGuideFlow.dataBackup.step1.actionLabel": "前往设置",
  // ── 首启动「快速开始」的三条路径卡（quickStartPaths.ts） ──
  "userGuideFlow.quickStart.existingResume.lead": "我有一份现成简历",
  "userGuideFlow.quickStart.existingResume.text": "粘贴或上传 pdf/docx，识别成资料草稿",
  "userGuideFlow.quickStart.fromScratch.lead": "从零开始填写",
  "userGuideFlow.quickStart.fromScratch.text": "手动录入经历，全程不需要模型",
  // ── 弹窗自身的文案与 toast（UserGuideModal.tsx） ──
  "userGuideFlow.modal.title": "欢迎使用简历通",
  "userGuideFlow.modal.quickStart.heading": "从这里开始",
  "userGuideFlow.modal.quickStart.description": "两条路都通向你的第一份可交付简历，选一条顺的走。",
  "userGuideFlow.modal.action.viewFullGuide": "使用指南（9 节）",
  "userGuideFlow.modal.action.later": "稍后查看",
  "userGuideFlow.modal.action.prev": "上一步",
  "userGuideFlow.modal.action.next": "下一步",
  "userGuideFlow.modal.action.start": "开始使用",
  // ── 求职链路路线图（CareerRoadmap.tsx / roadmapStages.ts） ──
  "userGuideFlow.roadmap.heading": "求职路线图",
  "userGuideFlow.roadmap.modeAria": "路线图显示方式",
  "userGuideFlow.roadmap.modeSteps": "分步查看",
  "userGuideFlow.roadmap.modeAll": "全部入口",
  "userGuideFlow.roadmap.stagesAria": "求职阶段",
  "userGuideFlow.roadmap.allAria": "全部路线入口",
  "userGuideFlow.roadmap.stageTools": "{name}阶段入口",
  "userGuideFlow.roadmap.loading": "正在读取近期记录…",
  "userGuideFlow.roadmap.countUnavailable": "暂不可用",
  "userGuideFlow.roadmap.count1": "{count} 条资料",
  "userGuideFlow.roadmap.count2": "已收藏 {count} 个",
  "userGuideFlow.roadmap.count3": "{count} 份简历",
  "userGuideFlow.roadmap.count4": "待投 {count} 个",
  "userGuideFlow.roadmap.count5.has": "{count} 项待办",
  "userGuideFlow.roadmap.count5.none": "暂无提醒",
  "userGuideFlow.roadmap.count6.has": "有面试记录",
  "userGuideFlow.roadmap.count6.none": "准备面试",
  "userGuideFlow.roadmap.count7": "{count} 条记录",
  "userGuideFlow.roadmap.loadError": "部分记录暂时无法读取。",
  "userGuideFlow.roadmap.askAssistant": "求职助手",
  "userGuideFlow.roadmap.analysisPrompt": "帮我看看哪些岗位收到了回复，以及下一步该跟进什么。",
  "userGuideFlow.roadmap.nextStage": "下一站 · {name}",
  "userGuideFlow.roadmap.firstStage": "回到第一站",
  "userGuideFlow.roadmap.start1.caption": "录入经历",
  "userGuideFlow.roadmap.start1.label": "个人资料",
  "userGuideFlow.roadmap.start1.title": "填写第一段经历",
  "userGuideFlow.roadmap.start1.detail": "从实习、工作或项目开始",
  "userGuideFlow.roadmap.start1.action": "填写资料",
  "userGuideFlow.roadmap.start2.caption": "选定目标",
  "userGuideFlow.roadmap.start2.title": "选一个目标岗位",
  "userGuideFlow.roadmap.start2.detail": "保存职位和招聘要求",
  "userGuideFlow.roadmap.start2.action": "浏览岗位",
  "userGuideFlow.roadmap.start3.caption": "准备材料",
  "userGuideFlow.roadmap.start3.title": "创建第一份简历",
  "userGuideFlow.roadmap.start3.detail": "填写资料或导入已有简历",
  "userGuideFlow.roadmap.start3.action": "新建简历",
  "userGuideFlow.roadmap.start4.caption": "提交申请",
  "userGuideFlow.roadmap.start4.title": "准备第一次投递",
  "userGuideFlow.roadmap.start4.detail": "先核对岗位和简历版本",
  "userGuideFlow.roadmap.start4.action": "打开投递台",
  "userGuideFlow.roadmap.start5.caption": "查看回复",
  "userGuideFlow.roadmap.start5.title": "设置跟进提醒",
  "userGuideFlow.roadmap.start5.detail": "选一个合适的日期回访招聘方",
  "userGuideFlow.roadmap.start5.action": "添加提醒",
  "userGuideFlow.roadmap.start6.caption": "模拟练习",
  "userGuideFlow.roadmap.start6.title": "准备面试题",
  "userGuideFlow.roadmap.start6.detail": "根据目标岗位和简历生成题目",
  "userGuideFlow.roadmap.start6.action": "生成题库",
  "userGuideFlow.roadmap.start7.caption": "总结经验",
  "userGuideFlow.roadmap.start7.title": "回顾求职过程",
  "userGuideFlow.roadmap.start7.detail": "保存面试问题和改进建议",
  "userGuideFlow.roadmap.start7.action": "记录经验",
  "userGuideFlow.roadmap.record1.detail": "这条资料需要核实。",
  "userGuideFlow.roadmap.record1.count": "已整理 {count} 条资料",
  "userGuideFlow.roadmap.record1.action": "查看资料",
  "userGuideFlow.roadmap.record1.profileTitle": "个人资料已填写",
  "userGuideFlow.roadmap.record1.profileDetail": "已填写 {count} 项，可以继续补充。",
  "userGuideFlow.roadmap.record1.profileAction": "打开我的资料",
  "userGuideFlow.roadmap.record2.label": "最近收藏",
  "userGuideFlow.roadmap.record2.action": "查看收藏",
  "userGuideFlow.roadmap.record3.label": "最近编辑",
  "userGuideFlow.roadmap.record3.detail": "这份简历暂无关联岗位。",
  "userGuideFlow.roadmap.record3.updated": "{time} 更新",
  "userGuideFlow.roadmap.record3.action": "继续编辑",
  "userGuideFlow.roadmap.record4.label": "投递台",
  "userGuideFlow.roadmap.record4.count": "{count} 个岗位待投递",
  "userGuideFlow.roadmap.record4.detail": "提交前，核对岗位和简历版本",
  "userGuideFlow.roadmap.record5.label": "最近提醒",
  "userGuideFlow.roadmap.record5.detail": "打开提醒日程查看时间和安排。",
  "userGuideFlow.roadmap.record5.action": "查看提醒",
  "userGuideFlow.roadmap.record6.label": "最近面试",
  "userGuideFlow.roadmap.record6.action": "查看面试记录",
  "userGuideFlow.roadmap.record6.upcoming": "下一场面试",
  "userGuideFlow.roadmap.record6.practice": "开始模拟",
  "userGuideFlow.roadmap.record7.label": "求职统计",
  "userGuideFlow.roadmap.record7.totals": "{applications} 次投递，{interviews} 次面试",
  "userGuideFlow.roadmap.record7.detail": "查看各版本简历的投递结果",
  "userGuideFlow.roadmap.record7.action": "查看统计",
  "userGuideFlow.roadmap.tool1.1": "录入教育、工作和项目经历",
  "userGuideFlow.roadmap.tool1.2": "核对经历中的成果和数据",
  "userGuideFlow.roadmap.tool1.3": "管理助手技能和简历版式",
  "userGuideFlow.roadmap.tool2.1": "浏览、导入和管理目标岗位",
  "userGuideFlow.roadmap.tool2.2": "查看已收藏的岗位和招聘要求",
  "userGuideFlow.roadmap.tool2.3": "了解公司业务和招聘动态",
  "userGuideFlow.roadmap.tool3.1": "新建简历或编辑已有简历",
  "userGuideFlow.roadmap.tool3.2": "导入已有简历，查看修改建议",
  "userGuideFlow.roadmap.tool3.3": "整理作品集、证书和投递附件",
  "userGuideFlow.roadmap.tool4.1": "检查待投岗位和对应简历",
  "userGuideFlow.roadmap.tool4.2": "选择资料，辅助填写申请表",
  "userGuideFlow.roadmap.tool4.3": "记录投递时间和求职进度",
  "userGuideFlow.roadmap.tool5.1": "集中查看面试和投递往来",
  "userGuideFlow.roadmap.tool5.2": "安排回访、笔试和面试提醒",
  "userGuideFlow.roadmap.tool5.3": "查找需要回复的邮件",
  "userGuideFlow.roadmap.tool6.1": "按岗位要求生成练习题",
  "userGuideFlow.roadmap.tool6.2": "练习回答和追问",
  "userGuideFlow.roadmap.tool6.3": "回顾问题和回答，记录改进建议",
  "userGuideFlow.roadmap.tool7.1": "查看投递、面试和录用情况",
  "userGuideFlow.roadmap.tool7.2": "分析哪些岗位收到了回复",
  "userGuideFlow.roadmap.tool7.3": "保存面试经验和改进建议",
  // ── 使用指南（九节手册，GuideManual.tsx） ──
  "userGuideFlow.manual.title": "简历通使用指南",
  "userGuideFlow.manual.navAria": "指南目录",
  "userGuideFlow.manual.contentAria": "指南正文",
  "userGuideFlow.manual.searchPlaceholder": "搜索指南",
  "userGuideFlow.manual.clearSearch": "清空搜索",
  "userGuideFlow.manual.searchHeading": "搜索结果",
  "userGuideFlow.manual.searchCount": "共 {count} 条",
  "userGuideFlow.manual.searchEmpty": "未找到相关说明，请尝试其他关键词。",
  "userGuideFlow.manual.faqHeading": "常见问题",
  "userGuideFlow.manual.allNotes": "全部说明（{count}）",
  "userGuideFlow.manual.noteCount": "{count} 条说明",
  "userGuideFlow.manual.optional": "（可选）",
  "userGuideFlow.manual.backToGuide": "返回指南",
  "userGuideFlow.manual.backToSection": "返回本节",
  "userGuideFlow.manual.sectionPosition": "第 {current} / {total} 节",
  "userGuideFlow.manual.prevSection": "上一节",
  "userGuideFlow.manual.nextSection": "下一节",
  "userGuideFlow.manual.quickSteps": "分步速览（9 步）",
  "userGuideFlow.manual.backToRoadmap": "返回路线图",
  "userGuideFlow.roadmap.stage1.title": "填资料",
  "userGuideFlow.roadmap.stage1.step1": "我的资料",
  "userGuideFlow.roadmap.stage1.step2": "事实台账",
  "userGuideFlow.roadmap.stage1.step3": "工作台",
  "userGuideFlow.roadmap.stage2.title": "找岗位",
  "userGuideFlow.roadmap.stage2.step1": "岗位广场",
  "userGuideFlow.roadmap.stage2.step2": "收藏夹",
  "userGuideFlow.roadmap.stage2.step3": "公司调研",
  "userGuideFlow.roadmap.stage3.title": "做简历",
  "userGuideFlow.roadmap.stage3.step1": "简历中心",
  "userGuideFlow.roadmap.stage3.step2": "外部简历",
  "userGuideFlow.roadmap.stage3.step3": "资料箱",
  "userGuideFlow.roadmap.stage4.title": "投递",
  "userGuideFlow.roadmap.stage4.step1": "投递台",
  "userGuideFlow.roadmap.stage4.step2": "网申填表",
  "userGuideFlow.roadmap.stage4.step3": "求职进度",
  "userGuideFlow.roadmap.stage5.title": "跟进",
  "userGuideFlow.roadmap.stage5.step1": "求职邮件",
  "userGuideFlow.roadmap.stage5.step2": "提醒",
  "userGuideFlow.roadmap.stage5.step3": "待回复邮件",
  "userGuideFlow.roadmap.stage6.title": "面试",
  "userGuideFlow.roadmap.stage6.step1": "生成题库",
  "userGuideFlow.roadmap.stage6.step2": "模拟面试",
  "userGuideFlow.roadmap.stage6.step3": "面试复盘",
  "userGuideFlow.roadmap.stage7.title": "复盘",
  "userGuideFlow.roadmap.stage7.step1": "求职统计",
  "userGuideFlow.roadmap.stage7.step2": "助手分析",
  "userGuideFlow.roadmap.stage7.step3": "知识库",
} as const;

export default userGuideFlow;
