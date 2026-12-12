// SPDX-License-Identifier: Apache-2.0
/**
 * 写信弹窗共用的纯函数（收件人拆分、附件去重键、附件上限）。
 *
 * 单独成文件是因为它们同时被 `useMailCompose`（草稿与发送）和 `useMailAiDraft`
 * （任务 payload 的收件人列表）使用——放在任一 hook 里都会让另一个反向依赖它。
 */
import type { MailAttachmentPick } from "./types";

/** 单封邮件的附件总上限（与后端 `services/attachments.MAX_ATTACHMENT_BYTES` 同值）。 */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** 逗号 / 分号 / 换行分隔的地址串 → 去重小写地址列表。 */
export function splitAddresses(value: string): string[] {
  const seen: string[] = [];
  for (const part of value.split(/[,;\n]/)) {
    const address = part.trim().toLowerCase();
    if (address && !seen.includes(address)) seen.push(address);
  }
  return seen;
}

/** 附件去重键：同一份内/外部简历或同一个上传文件只出现一次。 */
export function attachmentKey(pick: MailAttachmentPick): string {
  if (pick.source === "internal_resume")
    return `internal:${pick.resume_id ?? 0}:${pick.export_format ?? "pdf"}`;
  if (pick.source === "external_resume") return `external:${pick.external_resume_id ?? 0}`;
  return `device:${pick.user_file_id ?? pick.filename ?? ""}`;
}
