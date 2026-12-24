// SPDX-License-Identifier: Apache-2.0
/**
 * 工具名的中文说法（`toolLabel`）。
 *
 * 从 MessageToolCalls.tsx 拆出（#26）：新的「执行过程」组件与兼容包装都要用它，
 * 独立成模块可避免循环引用。`TOOL_LABELS` 必须覆盖后端注册的**全部**工具——漏掉的
 * 会露出 `import_candidate_job` 这样的内部名字，而这里正是用户确认助手改了什么的地方。
 * 后端新增工具时同步补（`services/assistant_tools.py` 的 `_TOOLS`）。
 */

import { t } from "../../../i18n";
import type { MessageKey } from "../../../i18n";

/**
 * 工具名的中文说法；没列到的直接显示原名。
 *
 * 必须覆盖后端注册的**全部**工具：漏掉的那些会在"助手做了什么"这一行里露出
 * `import_candidate_job` 这样的内部名字，而这一行正是用户用来确认助手改动了什么的地方。
 * 后端新增工具时这里要一起补（`services/assistant_tools.py` 的 `_TOOLS`）。
 */
const TOOL_LABELS: Record<string, MessageKey> = {
  search_product_docs: "toolLabel.search_product_docs",
  research_company: "toolLabel.research_company",
  get_overview: "toolLabel.get_overview",
  list_jobs: "toolLabel.list_jobs",
  get_job: "toolLabel.get_job",
  list_resumes: "toolLabel.list_resumes",
  get_resume: "toolLabel.get_resume",
  // 外部简历（用户上传的 PDF）两条只读工具：与内置简历分开说，避免混淆。
  list_external_resumes: "toolLabel.list_external_resumes",
  get_external_resume: "toolLabel.get_external_resume",
  get_profile: "toolLabel.get_profile",
  create_job: "toolLabel.create_job",
  update_job: "toolLabel.update_job",
  update_profile: "toolLabel.update_profile",
  add_profile_entry: "toolLabel.add_profile_entry",
  list_application_tracks: "toolLabel.list_application_tracks",
  get_application_track: "toolLabel.get_application_track",
  create_application_track: "toolLabel.create_application_track",
  update_application_track: "toolLabel.update_application_track",
  list_materials: "toolLabel.list_materials",
  get_material: "toolLabel.get_material",
  create_material: "toolLabel.create_material",
  update_material: "toolLabel.update_material",
  list_claims: "toolLabel.list_claims",
  get_claim: "toolLabel.get_claim",
  create_claim: "toolLabel.create_claim",
  update_claim: "toolLabel.update_claim",
  list_candidate_jobs: "toolLabel.list_candidate_jobs",
  get_candidate_job: "toolLabel.get_candidate_job",
  create_candidate_job: "toolLabel.create_candidate_job",
  update_candidate_job: "toolLabel.update_candidate_job",
  import_candidate_job: "toolLabel.import_candidate_job",
  list_drill_sessions: "toolLabel.list_drill_sessions",
  get_drill_report: "toolLabel.get_drill_report",
  list_interview_sessions: "toolLabel.list_interview_sessions",
  get_interview_report: "toolLabel.get_interview_report",
  list_skills: "toolLabel.list_skills",
  get_skill: "toolLabel.get_skill",
  create_skill: "toolLabel.create_skill",
  update_skill: "toolLabel.update_skill",
  get_job_preferences: "toolLabel.get_job_preferences",
  create_job_preference: "toolLabel.create_job_preference",
  update_job_preference: "toolLabel.update_job_preference",
  read_skill_knowledge: "toolLabel.read_skill_knowledge",
  update_resume_layout: "toolLabel.update_resume_layout",
  update_resume: "toolLabel.update_resume",
  create_format_template: "toolLabel.create_format_template",
  update_format_template: "toolLabel.update_format_template",
  list_format_templates: "toolLabel.list_format_templates",
  web_search: "toolLabel.web_search",
  list_reminders: "toolLabel.list_reminders",
  list_referrals: "toolLabel.list_referrals",
  list_apply_queue: "toolLabel.list_apply_queue",
  list_apply_records: "toolLabel.list_apply_records",
  queue_list: "toolLabel.queue_list",
  queue_update_priority: "toolLabel.queue_update_priority",
  apply_start: "toolLabel.apply_start",
  list_interview_experiences: "toolLabel.list_interview_experiences",
  list_question_banks: "toolLabel.list_question_banks",
  list_reviews: "toolLabel.list_reviews",
  list_knowledge: "toolLabel.list_knowledge",
  get_knowledge: "toolLabel.get_knowledge",
  create_knowledge: "toolLabel.create_knowledge",
  update_knowledge: "toolLabel.update_knowledge",
  get_analytics_overview: "toolLabel.get_analytics_overview",
  list_share_packages: "toolLabel.list_share_packages",
  create_reminder: "toolLabel.create_reminder",
  update_reminder: "toolLabel.update_reminder",
  list_match_analyses: "toolLabel.list_match_analyses",
  get_job_match: "toolLabel.get_job_match",
  analyze_job_match: "toolLabel.analyze_job_match",
  create_interview_experience: "toolLabel.create_interview_experience",
  create_referral: "toolLabel.create_referral",
  update_referral: "toolLabel.update_referral",
  create_share_package: "toolLabel.create_share_package",
  get_question_bank: "toolLabel.get_question_bank",
  get_interview_review: "toolLabel.get_interview_review",
  create_interview_review: "toolLabel.create_interview_review",
  list_user_files: "toolLabel.list_user_files",
  read_user_file: "toolLabel.read_user_file",
  list_web_form_fills: "toolLabel.list_web_form_fills",
  get_web_form_fill: "toolLabel.get_web_form_fill",
  list_chat_conversations: "toolLabel.list_chat_conversations",
  get_chat_conversation: "toolLabel.get_chat_conversation",
  get_resume_status: "toolLabel.get_resume_status",
  list_versions: "toolLabel.list_versions",
  list_variants: "toolLabel.list_variants",
  get_entry: "toolLabel.get_entry",
  update_resume_field: "toolLabel.update_resume_field",
  add_resume_entry: "toolLabel.add_resume_entry",
  reorder_sections: "toolLabel.reorder_sections",
  set_entry_layout: "toolLabel.set_entry_layout",
  create_resume_version: "toolLabel.create_resume_version",
  restore_resume_version: "toolLabel.restore_resume_version",
  run_resume_quality_check: "toolLabel.run_resume_quality_check",
  check_ats_match: "toolLabel.check_ats_match",
  get_resume_preflight: "toolLabel.get_resume_preflight",
  compare_resume_versions: "toolLabel.compare_resume_versions",
  diagnose_recent_errors: "toolLabel.diagnose_recent_errors",
  // #16 链接抓取/导入
  web_extract: "toolLabel.web_extract",
  import_jobs_from_url: "toolLabel.import_jobs_from_url",
  // 18A 长任务
  task_create: "toolLabel.task_create",
  task_status: "toolLabel.task_status",
  task_cancel: "toolLabel.task_cancel",
  // #29A 知识库检索
  search_knowledge: "toolLabel.search_knowledge",
  // 求职邮件中心（只读；范围默认关闭）
  search_mail: "toolLabel.search_mail",
  get_mail_message: "toolLabel.get_mail_message",
  list_mail_threads: "toolLabel.list_mail_threads",
  summarize_mail_actions: "toolLabel.summarize_mail_actions",
  // Q-30 助手产出的可下载文件：用户在这里确认"助手到底给我存了什么"。
  export_resume: "toolLabel.export_resume",
  write_text_file: "toolLabel.write_text_file",
  write_document_pdf: "toolLabel.write_document_pdf",
  // ISSUE-017 工具按需发现元工具。
  search_tools: "toolLabel.search_tools",
  load_tool_schema: "toolLabel.load_tool_schema",
};

/** 工具名的本地化说法（步骤视图等处复用）；没登记的工具返回原名。 */
export function toolLabel(name: string): string {
  const key = TOOL_LABELS[name];
  return key ? t(key) : name;
}
