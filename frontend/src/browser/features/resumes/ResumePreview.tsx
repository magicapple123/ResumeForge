// SPDX-License-Identifier: Apache-2.0
/** Pure React renderer for v2 resume documents (no dangerouslySetInnerHTML). */
import type { BrowserResumeDocument } from "../../domain/resumeDocument";
import { templateClassName } from "./resumeTemplates";
import {
  buildResumeView,
  hasHeaderContent,
  type ResumeViewEntry,
  type ResumeViewItem,
  type ResumeViewRole,
} from "./resumeViewModel";
import "./resumeTemplate.css";
import "./resumeTemplateThemes.css";

const HEAD_ROLES = new Set<ResumeViewRole>(["title", "meta", "lead", "trail"]);

function ItemContent({ item }: { item: ResumeViewItem }) {
  return (
    <>
      {item.showLabel && item.label ? <span className="rf-item-label">{item.label}</span> : null}
      <span className="rf-item-value">{item.wrapParen ? `(${item.value})` : item.value}</span>
    </>
  );
}

function InlineEntry({ entry }: { entry: ResumeViewEntry }) {
  return (
    <div className="rf-inline-entry">
      {entry.items.map((item, index) => (
        <span className={`rf-item rf-item--${item.role}`} key={`${item.id}-${index}`}>
          <ItemContent item={item} />
        </span>
      ))}
    </div>
  );
}

function EntryBlock({ entry }: { entry: ResumeViewEntry }) {
  const head = entry.items.filter((item) => HEAD_ROLES.has(item.role));
  const body = entry.items.filter((item) => !HEAD_ROLES.has(item.role));
  return (
    <div className="rf-entry">
      {head.length ? (
        <div className="rf-entry-head">
          {head.map((item, index) => (
            <span className={`rf-item rf-item--${item.role}`} key={`${item.id}-${index}`}>
              <ItemContent item={item} />
            </span>
          ))}
        </div>
      ) : null}
      {body.map((item, index) =>
        item.role === "bullet" ? (
          <div className="rf-bullet" key={`${item.id}-${index}`}>
            <ItemContent item={item} />
          </div>
        ) : (
          <p className="rf-paragraph" key={`${item.id}-${index}`}>
            <ItemContent item={item} />
          </p>
        ),
      )}
    </div>
  );
}

export default function ResumePreview({
  document: doc,
  template,
  testId,
}: {
  document: BrowserResumeDocument;
  template: string;
  testId?: string;
}) {
  const view = buildResumeView(doc);
  const tplClass = templateClassName(template);
  return (
    <article
      className={`rf-resume-paper ${tplClass}`}
      data-template={template}
      data-testid={testId}
    >
      {hasHeaderContent(view.header) ? (
        <header className="rf-resume-header">
          <div className="rf-header-main">
            {view.header.name ? <h1 className="rf-resume-name">{view.header.name}</h1> : null}
            {view.header.subtitle ? (
              <p className="rf-resume-subtitle">{view.header.subtitle}</p>
            ) : null}
            {view.header.meta.length ? (
              <div className="rf-header-meta">{view.header.meta.join(" · ")}</div>
            ) : null}
            {view.header.contacts.length ? (
              <div className="rf-resume-contacts">
                {view.header.contacts.map((contact) => (
                  <span className="rf-contact" key={contact.id}>
                    {contact.showLabel && contact.label ? (
                      <span className="rf-item-label">{contact.label}</span>
                    ) : null}
                    <span className="rf-item-value">{contact.value}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {view.header.photo ? (
            <img
              className="rf-resume-photo"
              src={view.header.photo}
              alt={view.header.name || view.header.subtitle || ""}
            />
          ) : null}
        </header>
      ) : null}
      {view.sections.map((section, sectionIndex) => (
        <section
          className={
            section.inline
              ? "rf-resume-section rf-section--inline"
              : "rf-resume-section rf-section--entries"
          }
          key={`${section.key}-${sectionIndex}`}
        >
          {!section.hideTitle && section.title ? (
            <h2 className="rf-resume-section-title">{section.title}</h2>
          ) : null}
          {section.inline ? (
            <div className="rf-inline-grid">
              {section.entries.map((entry, index) => (
                <InlineEntry entry={entry} key={`${entry.id}-${index}`} />
              ))}
            </div>
          ) : (
            <div className="rf-entry-list">
              {section.entries.map((entry, index) => (
                <EntryBlock entry={entry} key={`${entry.id}-${index}`} />
              ))}
            </div>
          )}
        </section>
      ))}
    </article>
  );
}
