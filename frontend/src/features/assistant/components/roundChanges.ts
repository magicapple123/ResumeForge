// SPDX-License-Identifier: Apache-2.0
/**
 * 「本轮改动」的聚合口径（#31）：把**一条助手消息**里的写入折算成可读的三件事——
 * 对象（简历 / 岗位 / 资料…）、动作（新增 / 修改 / 删除）、**是否可撤销**。
 *
 * ## 口径（刻意的取舍，别随手动）
 *
 * 1. **只认后端说的话**：进入汇总的条件是 ``call.changed === true``（``ToolResult.changed``）。
 *    按工具名自己猜"哪些是写操作"必然与后端漂移，也是既有折叠标题已经踩过的坑。
 *    老消息没有 ``changed`` 字段 → 一条都不收（不猜、不凭空渲染一张"本轮 0 处"的卡）。
 * 2. **范围是"本轮"**：输入只有**这一条消息**的 ``tool_calls``。跨消息统计等于"整段会话"，
 *    用户看到一个一直在增长的计数，反而看不出刚才那句指令改了什么（守卫用例钉着这条）。
 * 3. **待确认的提案不算改动**：``proposal`` 表示"还没执行"，由 ``ActionProposalCard``
 *    自己显示状态；把它算进"本轮改动"会让用户以为已经写进去了。
 * 4. **可撤销只有一种**：简历文档写入自带写前留档的命名版本（``preview.version_id``
 *    + ``resume_id``），撤销 = 恢复整份简历到那个版本（与工具明细的按钮同一份实现）。
 *    其余写入（资料 / 岗位 / 提醒 / 投递记录…）**没有**通用逆操作，如实写"需要到对应
 *    页面手动修改"，并给一个落点链接——不画点了没用的按钮。
 */
import type { MessageKey } from "../../../i18n";
import type { AssistantToolCall } from "../../../types";

/**
 * 动作的身份就是它的文案 key（不再另立一套 ``create/update/delete`` 字符串）：
 * 键名看起来像语言包键，不会被"新增产品文案"的守卫误判成硬编码文案；
 * 颜色等展示差异按同一把 key 映射，也就不需要中间一层枚举翻译。
 */
export const ACTION_CREATE: MessageKey = "toolCalls.round.action.create";
export const ACTION_UPDATE: MessageKey = "toolCalls.round.action.update";
export const ACTION_DELETE: MessageKey = "toolCalls.round.action.delete";

/** 写工具 → 对象 + 落点页。落点只在路由真实存在时才给（点开是空页比不给链接更糟）。 */
export interface WriteToolSpec {
  objectKey: MessageKey;
  /** 站内路径；``null`` = 没有明确落点，只说"去对应页面处理"。 */
  page: string | null;
}

const RESUME: WriteToolSpec = { objectKey: "toolCalls.round.object.resume", page: "/resumes" };
const JOB: WriteToolSpec = { objectKey: "toolCalls.round.object.job", page: "/jobs" };

/**
 * 写工具的登记表：**只登记写工具**（读工具永远不会有 ``changed``）。
 *
 * 漏登记不会让写入消失，只会退化成"其他数据 + 需手动修改"——宁可保守，也不要按名字前缀
 * 猜对象：``apply_start`` 与 ``queue_update_priority`` 都在投递台，但 ``update_resume``
 * 与 ``update_resume_layout`` 语义完全不同，猜错就会指错页面。
 */
export const WRITE_TOOL_SPECS: Record<string, WriteToolSpec> = {
  // 简历文档（自带撤销点）
  update_resume_field: RESUME,
  add_resume_entry: RESUME,
  reorder_sections: RESUME,
  set_entry_layout: RESUME,
  update_resume_layout: RESUME,
  update_resume: RESUME,
  // 版式（模板）
  create_format_template: { objectKey: "toolCalls.round.object.formatTemplate", page: "/resumes" },
  update_format_template: { objectKey: "toolCalls.round.object.formatTemplate", page: "/resumes" },
  // 岗位
  create_job: JOB,
  update_job: JOB,
  create_candidate_job: JOB,
  update_candidate_job: JOB,
  import_candidate_job: JOB,
  import_jobs_from_url: JOB,
  // 个人资料
  update_profile: { objectKey: "toolCalls.round.object.profile", page: "/profile" },
  add_profile_entry: { objectKey: "toolCalls.round.object.profile", page: "/profile" },
  // 事实台账
  create_claim: { objectKey: "toolCalls.round.object.claim", page: "/claims" },
  update_claim: { objectKey: "toolCalls.round.object.claim", page: "/claims" },
  // 求职进度
  create_application_track: {
    objectKey: "toolCalls.round.object.applicationTrack",
    page: "/tracker",
  },
  update_application_track: {
    objectKey: "toolCalls.round.object.applicationTrack",
    page: "/tracker",
  },
  // 资料箱
  create_material: { objectKey: "toolCalls.round.object.material", page: "/materials" },
  update_material: { objectKey: "toolCalls.round.object.material", page: "/materials" },
  // 助手技能
  create_skill: { objectKey: "toolCalls.round.object.skill", page: "/skills" },
  update_skill: { objectKey: "toolCalls.round.object.skill", page: "/skills" },
  // 知识库
  create_knowledge: { objectKey: "toolCalls.round.object.knowledge", page: "/knowledge" },
  update_knowledge: { objectKey: "toolCalls.round.object.knowledge", page: "/knowledge" },
  // 面经
  create_interview_experience: {
    objectKey: "toolCalls.round.object.interview",
    page: "/interview",
  },
  // 提醒（首页提醒卡）
  create_reminder: { objectKey: "toolCalls.round.object.reminder", page: "/" },
  update_reminder: { objectKey: "toolCalls.round.object.reminder", page: "/" },
  // 内推
  create_referral: { objectKey: "toolCalls.round.object.referral", page: "/tracker" },
  // 投递队列
  queue_update_priority: { objectKey: "toolCalls.round.object.apply", page: "/apply" },
  apply_start: { objectKey: "toolCalls.round.object.apply", page: "/apply" },
  // 求职偏好
  create_job_preference: { objectKey: "toolCalls.round.object.jobPreference", page: "/settings" },
  update_job_preference: { objectKey: "toolCalls.round.object.jobPreference", page: "/settings" },
  // 长任务（首页任务卡）
  task_create: { objectKey: "toolCalls.round.object.task", page: "/" },
  task_cancel: { objectKey: "toolCalls.round.object.task", page: "/" },
};

/** 没登记的工具名：对象如实说"其他数据"，不给落点。 */
const OTHER_OBJECT: MessageKey = "toolCalls.round.object.other";

/** 名字以这些前缀开头的、且未登记的写工具，动作按"新增"算。 */
const CREATE_PREFIXES: readonly string[] = ["create_", "add_", "import_"];

/** 可撤销的撤销点（撤销 = 整份简历恢复到 ``versionId``）。 */
export interface RoundUndo {
  resumeId: number;
  versionId: number;
  revision: number | null;
}

/** 汇总里的一行。 */
export interface RoundChange {
  /** 稳定 key：同一工具可能被调用多次，用序号区分。 */
  key: string;
  /** 工具名（协议值；未登记时只用于 key 与排障，不上界面）。 */
  tool: string;
  /** 对象文案 key。 */
  objectKey: MessageKey;
  /** 落点页；``null`` = 没有明确落点。 */
  page: string | null;
  /** 动作文案 key（新增 / 修改 / 删除）。 */
  actionKey: MessageKey;
  /** 可撤销时给出撤销点；``null`` = 这类写入没有自动撤销。 */
  undo: RoundUndo | null;
  /** 后端的结果摘要（"改了什么"的原话，可能为空）。 */
  summary: string;
}

function actionKeyOf(call: AssistantToolCall): MessageKey {
  const preview = call.preview;
  if (preview) {
    // 简历文档写入自带 before/after：null 一侧直接说明是新增还是删除。
    if (preview.before === null) return ACTION_CREATE;
    if (preview.after === null) return ACTION_DELETE;
    return ACTION_UPDATE;
  }
  return CREATE_PREFIXES.some((prefix) => call.name.startsWith(prefix))
    ? ACTION_CREATE
    : ACTION_UPDATE;
}

function undoOf(call: AssistantToolCall): RoundUndo | null {
  const preview = call.preview;
  if (!preview) return null;
  // 没有撤销点（老版本后端/未留档）就不给按钮：点了也只能报错。
  if (preview.version_id === null || preview.resume_id === null) return null;
  return {
    resumeId: preview.resume_id,
    versionId: preview.version_id,
    revision: preview.revision ?? null,
  };
}

/**
 * 把一条助手消息的工具调用折成"本轮改动"清单。无写入时返回空数组（调用方据此不渲染卡片）。
 */
export function collectRoundChanges(
  calls: readonly AssistantToolCall[] | null | undefined,
): RoundChange[] {
  const changes: RoundChange[] = [];
  (calls ?? []).forEach((call, index) => {
    // 只认后端声明的"这次真的写了"；提案与失败调用都不算。
    if (call.changed !== true || !call.ok) return;
    if (call.proposal) return;
    const spec = WRITE_TOOL_SPECS[call.name];
    changes.push({
      key: `${call.name}-${index}`,
      tool: call.name,
      objectKey: spec?.objectKey ?? OTHER_OBJECT,
      page: spec?.page ?? null,
      actionKey: actionKeyOf(call),
      undo: undoOf(call),
      summary: (call.summary ?? "").trim(),
    });
  });
  return changes;
}
