// SPDX-License-Identifier: Apache-2.0
/**
 * Read-only view of `outbound_preview` (memory-only body, categories, exclusions).
 * Rendered inside the compose modal as a pane so no second container is stacked.
 */
import { Tag } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";

interface Props {
  preview: Record<string, unknown>;
  contextUsed: string[];
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function listOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export default function MailOutboundPreview({ preview, contextUsed }: Props) {
  useLocale();
  const target = textOf(preview.target_service);
  const categories = listOf(preview.material_categories);
  const attachments = listOf(preview.attachment_types);
  const excluded = listOf(preview.excluded_fields);
  const fetchPages = numberOrZero(preview.fetch_pages);
  const body = textOf(preview.body_preview);
  const bodyChars = numberOrZero(preview.body_chars);
  const truncated = preview.body_truncated === true;
  const secret = preview.secret_leak_detected === true;

  const empty =
    !target &&
    categories.length === 0 &&
    !body &&
    excluded.length === 0 &&
    contextUsed.length === 0;

  return (
    <div className="rf-mail-outbound">
      <p className="rf-mail-modal-intro">{t("mail.outbound.intro")}</p>
      {empty ? <p className="rf-mail-context-hint">{t("mail.outbound.none")}</p> : null}
      {target ? (
        <div className="rf-mail-context-row">
          <span className="rf-mail-context-label">{t("mail.outbound.target")}</span>
          <span className="rf-mail-context-value">{target}</span>
        </div>
      ) : null}
      {contextUsed.length > 0 ? (
        <div className="rf-mail-context-row">
          <span className="rf-mail-context-label">{t("mail.compose.aiContext")}</span>
          <span className="rf-mail-context-value">{contextUsed.join(" · ")}</span>
        </div>
      ) : null}
      {categories.length > 0 ? (
        <div className="rf-mail-outbound-tags">
          <span className="rf-mail-context-label">{t("mail.outbound.categories")}</span>
          {categories.map((item) => (
            <Tag key={item}>{item}</Tag>
          ))}
        </div>
      ) : null}
      {attachments.length > 0 ? (
        <div className="rf-mail-outbound-tags">
          <span className="rf-mail-context-label">{t("mail.outbound.attachments")}</span>
          {attachments.map((item) => (
            <Tag key={item}>{item}</Tag>
          ))}
        </div>
      ) : null}
      {excluded.length > 0 ? (
        <div className="rf-mail-outbound-tags">
          <span className="rf-mail-context-label">{t("mail.outbound.excluded")}</span>
          {excluded.map((item) => (
            <Tag key={item}>{item}</Tag>
          ))}
        </div>
      ) : null}
      {fetchPages > 0 ? (
        <p className="rf-mail-context-hint">
          {t("mail.outbound.fetchPages", { count: fetchPages })}
        </p>
      ) : null}
      {body ? (
        <>
          <div className="rf-mail-outbound-body-head">
            <span className="rf-mail-context-label">{t("mail.outbound.body")}</span>
            <span className="rf-mail-context-hint">
              {t("mail.outbound.chars", { count: bodyChars })}
            </span>
          </div>
          <pre className="rf-mail-outbound-body">{body}</pre>
          {truncated ? (
            <p className="rf-mail-context-hint">{t("mail.outbound.truncated")}</p>
          ) : null}
        </>
      ) : null}
      {secret ? <p className="rf-mail-outbound-warning">{t("mail.outbound.secret")}</p> : null}
      <p className="rf-mail-context-hint">{t("mail.outbound.memoryOnly")}</p>
      <p className="rf-mail-context-hint">{t("mail.outbound.untrusted")}</p>
    </div>
  );
}
