// SPDX-License-Identifier: Apache-2.0
/**
 * 断点三方同源守卫。
 *
 * 媒体查询**不能**引用 CSS 变量（`@media (max-width: var(--x))` 无效），所以"同一个数只有
 * 一处真相"这件事没法靠 CSS 自己做到，只能靠一条测试钉住。本仓已有同样的惯例：
 * `colorGuard` / `cjkRatchet` / `antdOverrideGuard` / `spinOutletGuard`。
 *
 * 四条断言：
 *  1. `:root` 里的 `--rf-bp-*` 与 `theme/breakpoints.ts` 的 BREAKPOINTS 逐项相等、键集合相同；
 *  2. 每条 `@media (max|min)-width: Npx` 的 N 必须属于断点集（或已登记的 LEGACY 白名单）；
 *  3. LEGACY 棘轮：已登记的非标准数值，出现次数不得超过登记计数（再多出现一处就红，并把
 *     文件与数值点名）；次数下降是允许的，下次维护时把基线计数收紧即可；
 *  4. 禁止 range 语法 `(width <= Npx)` —— 全仓统一成 `(max-width: Npx)`，否则第 2 条扫不到。
 *
 * 为什么是"棘轮"而不是一次性清零：存量里有些数值（480 的 AI 润色浮层、640 的资料表单）
 * 是就地微调，值得保留但需要登记；V5 原型 1:1 定稿所需的断点（analytics-v5-media.css 的
 * 1240/950/650/360，与定稿原型媒体查询同值）经评审同样登记进 LEGACY 并注明理由——复核
 * 前不会为了归一标准档而改动已定稿的像素复刻。棘轮保证已登记数值只降不升（出现次数不得
 * 超过登记计数），同时不阻塞本轮交付；每次收紧会在提示里打印"可以收紧基线了"。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readdirSync, readFileSync } from "node:fs";
// @ts-expect-error 同上：@types/node 未安装。
import { dirname, join, relative, resolve, sep } from "node:path";
// @ts-expect-error 同上：@types/node 未安装。
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BREAKPOINTS, BREAKPOINT_VALUES } from "./breakpoints";

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 扫描范围与 `antdOverrideGuard` 一致：`styles/` 与 `theme/` 的**顶层** CSS（非递归）。 */
const SCANNED_DIRECTORIES = ["styles", "theme"];

/** 断点镜像变量的文件名与键前缀。 */
const TOKENS_FILE = join(SRC_ROOT, "theme", "design-tokens.css");
const TOKEN_PREFIX = "--rf-bp-";

/**
 * 存量非标准断点的基线（`文件:数值` → 允许出现的次数）。
 *
 * 计数只降不升：已登记数值的实际出现次数不得超过登记次数（新增一处就红）；出现次数下降
 * 后可在维护时收紧这里的计数。删除某一条的时机 = 该处数值已被归一或规则被删掉；新增标准
 * 断点**不要**登记到这里，标准值本身是允许的。定稿原型 1:1 定稿断点经评审可登记并写明理由。
 */
const LEGACY: Record<string, number> = {
  "styles/aiPolish.css:480": 1,
  "styles/announcement.css:600": 1,
  "styles/apply.css:768": 1,
  "styles/base-panels.css:720": 1,
  // The guide follows the approved prototype's widths for the two-column inset,
  // the compact directory, and the point where the roadmap footer stacks.
  "styles/guide-manual.css:825": 1,
  "styles/guide-manual.css:695": 3,
  "styles/guide-manual.css:610": 1,
  // The tracker agenda timeline follows the approved handoff prototype's widths
  // (tracker-timeline-handoff.css): 1160 = compact column track, 970 = dense columns
  // with wrapped legend, 370 = tiny-phone font/button tweak.
  "styles/tracker-agenda-responsive.css:1160": 1,
  "styles/tracker-agenda-responsive.css:970": 1,
  "styles/tracker-agenda-responsive.css:370": 1,
  // tracker-parity.css 是定稿原型最终覆盖规则的对齐层（对照 hi-final-reference 的
  // handoff CSS 断点取值）：1180 = 复选框/阶段说明字号收档，970 = 概览卡内边距收档，
  // 370 = 超窄屏字号/按钮微调；与原型同值才能做到同宽的像素一致。
  "styles/tracker-parity-responsive.css:1180": 1,
  "styles/tracker-parity-responsive.css:1160": 1,
  "styles/tracker-parity-responsive.css:970": 1,
  "styles/tracker-parity-responsive.css:370": 1,
  // base-shell.css:1093 —— 英文侧栏手动收起断点：≤1092 侧栏是 64px 图标导轨，
  // ≥1093 才允许 252px 宽侧栏（1093 = 标准断点 1092 的"开区间"下沿，非标准值但语义上紧贴它）。
  "styles/base-shell.css:1093": 1,
  // assistant-layout.css:1093 ×3 / assistant-composer.css:1093 ×1 / assistant-sidebar.css:1093 ×1
  // —— 助手页「双栏形态」才生效的那一族规则（高度链路 #1、滚动条贴右 #24、侧栏列表吃满剩余高度 #8）。
  // 1093 与上面 base-shell 同源：`responsive-narrow.css` 的 `max-width: 1092` 定义单栏，
  // 这里要的正是它的补集；写 1092 会让两条规则在 1092 同时命中，
  // 只能靠文件加载顺序决胜——那正是 #33 那类"看着生效、改个顺序就坏"的坑。
  "styles/assistant-layout.css:1093": 3,
  "styles/assistant-composer.css:1093": 1,
  "styles/assistant-sidebar.css:1093": 1,
  "styles/modules-layout.css:1000": 1,
  "styles/modules-templates.css:575": 1,
  "styles/modules-webform.css:760": 1,
  "styles/profile.css:640": 1,
  // provenance.css:720 —— 来源卡窄容器版式：选择卡的下拉独占一行、按钮换行不变形。
  "styles/provenance.css:720": 1,
  "styles/responsive.css:575": 1,
  "styles/resume-editor.css:640": 1,
  "styles/resume-panels.css:720": 1,
  // settings-backup.css:640 —— 备份卡的两列指标在 640 以下收成单列（文件名独占一行）。
  // 这个阈值跟着卡片自身宽度定的，不跟视口断点走；改动前先看 `#5` 的截图口径。
  "styles/settings-backup.css:640": 1,
  "styles/workbench-narrow.css:1000": 1,
  "styles/workbench-narrow.css:1280": 1,
  "styles/trash.css:768": 1,
  // claims.css:600 ×2 —— 台账表单「三个下拉 + 日期」挤在一行时每个只剩 ~90px，
  // 这里按**表单可用宽度**收成单列；用 767 会在平板竖屏仍挤，故保留 600 并登记。
  "styles/claims.css:600": 2,
  // analytics-v5-media.css:1240 / 950 / 650 / 360 —— V5 求职统计页的窄宽档断点，
  // 与定稿 V5 原型的实测媒体查询同值：≤1240 圆环收窄到 47px、≤950 主对栏单列 + KPI 2×2、
  // ≤650 手机档紧凑、≤360 隐藏圆环；1:1 复刻要求断点落在相同宽度，故登记 LEGACY。
  // 宽屏基线对齐原型 min-width:1100，已归一到标准断点 1092；高度档（1030/1110/980）不在宽度守卫范围。
  "styles/analytics-v5-media.css:1240": 1,
  "styles/analytics-v5-media.css:950": 1,
  "styles/analytics-v5-media.css:650": 1,
  "styles/analytics-v5-media.css:360": 1,
};

interface MediaHit {
  file: string;
  value: number;
  line: number;
}

function collectCssFiles(): string[] {
  const files: string[] = [];
  for (const directory of SCANNED_DIRECTORIES) {
    for (const entry of readdirSync(join(SRC_ROOT, directory), { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".css")) continue;
      files.push(join(SRC_ROOT, directory, entry.name));
    }
  }
  return files;
}

/** 注释换成等量换行：行号保持不变，注释里的示例写法不参与判定。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    String.fromCharCode(10).repeat((comment.match(/\n/g) ?? []).length),
  );
}

/** 抽出一条 CSS 里所有按宽度分档的媒体查询。 */
function collectMediaHits(file: string, source: string): MediaHit[] {
  const stripped = stripComments(source);
  const hits: MediaHit[] = [];
  const lines = stripped.split(String.fromCharCode(10));
  lines.forEach((text, index) => {
    if (!text.includes("@media")) return;
    for (const match of text.matchAll(/\(\s*(?:max|min)-width\s*:\s*(\d+)px\s*\)/g)) {
      hits.push({ file, value: Number(match[1]), line: index + 1 });
    }
    // 旧 range 语法也收进来，这样第 2 条的"不在断点集"能看见它，第 4 条再单独判语法。
    for (const match of text.matchAll(/\(\s*width\s*[<>]=?\s*(\d+)px\s*\)/g)) {
      hits.push({ file, value: Number(match[1]), line: index + 1 });
    }
  });
  return hits;
}

function relativeToSrc(absolute: string): string {
  return relative(SRC_ROOT, absolute).split(sep).join("/");
}

describe("断点单一事实源", () => {
  it("CSS 变量与 TS 常量逐值相等、键集合相同", () => {
    const css = readFileSync(TOKENS_FILE, "utf8");
    const declared: Record<string, number> = {};
    for (const match of css.matchAll(new RegExp(`${TOKEN_PREFIX}([a-z]+):\\s*(\\d+)px`, "g"))) {
      declared[match[1]] = Number(match[2]);
    }
    const expected: Record<string, number> = { ...BREAKPOINTS };
    expect(declared, "design-tokens.css 的 --rf-bp-* 必须与 theme/breakpoints.ts 一一对应").toEqual(
      expected,
    );
  });

  it("所有媒体查询的数值都属于断点集（或已登记的 LEGACY）", () => {
    const offenders: string[] = [];
    for (const absolute of collectCssFiles()) {
      const file = relativeToSrc(absolute);
      for (const hit of collectMediaHits(file, readFileSync(absolute, "utf8"))) {
        if (BREAKPOINT_VALUES.includes(hit.value)) continue;
        if ((LEGACY[`${hit.file}:${hit.value}`] ?? 0) > 0) continue;
        offenders.push(`${hit.file}:${hit.line}  ${hit.value}px`);
      }
    }
    expect(
      offenders,
      "新写的 @media 数值必须来自 theme/breakpoints.ts（767/1092/1366/1536/1920/2048）。" +
        "存量非标准值登记在 LEGACY，新增它们需要先说明理由：\n" +
        offenders.join("\n"),
    ).toEqual([]);
  });

  it("LEGACY 棘轮：非标准数值的出现次数不得超过登记计数（只降不升）", () => {
    const counts = new Map<string, number>();
    for (const absolute of collectCssFiles()) {
      const file = relativeToSrc(absolute);
      for (const hit of collectMediaHits(file, readFileSync(absolute, "utf8"))) {
        if (BREAKPOINT_VALUES.includes(hit.value)) continue;
        const key = `${hit.file}:${hit.value}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }

    const grown: string[] = [];
    const tightened: string[] = [];
    for (const [key, allowed] of Object.entries(LEGACY)) {
      const actual = counts.get(key) ?? 0;
      if (actual > allowed) grown.push(`${key}：${allowed} → ${actual}`);
      if (actual < allowed) tightened.push(`${key}：${allowed} → ${actual}（可以收紧基线了）`);
    }
    // 未登记的非标准值已经在第 2 条判过；这里只判"同一个键变多"，所以只看 known key。
    expect(
      grown,
      "非标准断点的出现次数上涨了。要么改用 6 个标准值，要么先登记 LEGACY：" + grown.join("；"),
    ).toEqual([]);
    if (tightened.length > 0) {
      // 只提示，不失败：下降本来就允许。
      console.log(`[breakpointGuard] ${tightened.join("；")}`);
    }
  });

  it("容器查询只在登记的两个文件里出现", () => {
    // 为什么钉住文件数：`container-type: inline-size` 会让该元素成为 position:fixed 后代的
    // 包含块（方案 §3.5）。工作台弹窗体与中栏内部没有 fixed 后代，所以安全；一旦有人在
    // `.app-content` 上开容器查询，网申页右下角的浮球会改为相对内容区定位、滚出屏幕。
    // bilingual.css —— 双语工作台容器查询：`字段对照` 面板按实际宽度切换版式，
    // 面板内部无 fixed 后代，已按 §3.5 评估安全。
    const allowed = new Set([
      "styles/workbench-narrow.css",
      "styles/resume-workbench-tabs.css",
      "styles/bilingual.css",
      // resume-panels.css —— 简历详情弹窗（问题 8）：`container-type` 挂在
      // `.resume-detail-preview`（弹窗内容根），只用来让诊断条在窄档换行。
      // 该根节点内部没有 position:fixed 后代（antd 的 Dropdown/Popover 都 portal 到 body），
      // 按方案 §3.5 的判据安全。
      "styles/resume-panels.css",
      // assistant-composer.css —— 助手输入区（T11）：`container-type` 挂在 `.assistant-composer`
      // （输入区单容器）。左栏可拖拽/窗口变窄时输入区宽度与视口宽度不是一回事，模型 chip
      // 的隐藏（<480px）必须按**容器宽**判断，视口媒体查询在这里语义是错的。
      // 该容器内部没有 position:fixed 后代（相机/浮球/弹层都 portal 到 body 或在页面级容器），
      // 按方案 §3.5 判据安全。
      "styles/assistant-composer.css",
      // interview-setup.css —— 面试设定卡（第 8 条）：`container-type` 挂在 `.interview-setup-stack`
      // 上，只影响该卡的字段分档；该卡内没有 position:fixed 后代（§3.5 判据），已在 768/380 实测无溢出。
      "styles/modules-interview-setup.css",
      // settings-shell.css —— 设置页左侧导航（F38）：`container-type` 挂在 `.settings-shell`
      // 上，≤900 时侧栏由吸顶改静态、导航收成顶部下拉。该容器内没有 position:fixed 后代
      // （页头在容器外，弹层 portal 到 body），按方案 §3.5 判据安全。
      "styles/settings-shell.css",
      // webform-workbench.css —— 网申填表页两栏（I-11）：`container-type` 挂在
      // `.webform-workbench` 上，只按内容区实际宽度决定两栏/单栏。侧栏可折叠时视口宽度
      // 与内容宽差 200px 以上，用媒体查询会在 1440 + 展开侧栏时切错列。
      // 该容器内没有 position:fixed 后代（浮球/弹层都 portal 到 body），按 §3.5 判据安全。
      "styles/webform-workbench.css",
      // T20：制作台左栏的参数网格。容器是 `.resume-wb-col-params .resume-wb-group-body`
      // （不是整列：整列设 `container-type` 会让 `ChipStylePopover` 的 position:fixed
      // 浮层被困在列内）。该分组内容盒内没有 fixed 后代，按 §3.5 判据安全。
      "styles/resume-workbench-controls-wide.css",
    ]);
    const offenders: string[] = [];
    for (const absolute of collectCssFiles()) {
      const file = relativeToSrc(absolute);
      const source = stripComments(readFileSync(absolute, "utf8"));
      if (!source.includes("container-type")) continue;
      if (!allowed.has(file)) offenders.push(file);
    }
    expect(offenders, "容器查询新增了文件，先读方案 §3.5 的包含块风险再登记").toEqual([]);
  });

  it("禁止 range 语法（width <= Npx）", () => {
    const offenders: string[] = [];
    for (const absolute of collectCssFiles()) {
      const file = relativeToSrc(absolute);
      const lines = stripComments(readFileSync(absolute, "utf8")).split(String.fromCharCode(10));
      lines.forEach((text, index) => {
        if (/\(\s*width\s*[<>]=?\s*\d+px\s*\)/.test(text)) {
          offenders.push(`${file}:${index + 1}  ${text.trim()}`);
        }
      });
    }
    expect(
      offenders,
      "媒体查询统一写成 `@media (max-width: Npx)`；range 语法会让断点扫描失效：" +
        offenders.join("\n"),
    ).toEqual([]);
  });
});
