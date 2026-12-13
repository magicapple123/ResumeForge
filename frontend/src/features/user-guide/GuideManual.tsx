// SPDX-License-Identifier: Apache-2.0
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  AudioOutlined,
  BellOutlined,
  BookOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DatabaseOutlined,
  DownOutlined,
  EditOutlined,
  ExportOutlined,
  FileAddOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  FolderOpenOutlined,
  FormOutlined,
  InboxOutlined,
  KeyOutlined,
  LinkOutlined,
  MailOutlined,
  MessageOutlined,
  ProfileOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  SearchOutlined,
  SendOutlined,
  SettingOutlined,
  StarOutlined,
} from "@ant-design/icons";
import { Button, Input, Select, Tabs } from "antd";
import { Fragment, useLayoutEffect, useRef } from "react";
import type { ComponentType, KeyboardEvent, ReactNode } from "react";
import EmptyState from "../../components/common/EmptyState";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { GUIDE_TOPICS } from "./guideManualContent";
import type { GuideManualGroup, GuideManualItem } from "./guideManualTypes";
import type { GuideManualState } from "./useGuideManual";

const ROW_ICONS: Record<string, ComponentType> = {
  Appstore: AppstoreOutlined,
  Audio: AudioOutlined,
  Bell: BellOutlined,
  Book: BookOutlined,
  CheckCircle: CheckCircleOutlined,
  Database: DatabaseOutlined,
  Edit: EditOutlined,
  FileAdd: FileAddOutlined,
  FileDone: FileDoneOutlined,
  FileSearch: FileSearchOutlined,
  FolderOpen: FolderOpenOutlined,
  Form: FormOutlined,
  Inbox: InboxOutlined,
  Key: KeyOutlined,
  Link: LinkOutlined,
  Mail: MailOutlined,
  Message: MessageOutlined,
  Profile: ProfileOutlined,
  Reload: ReloadOutlined,
  SafetyCertificate: SafetyCertificateOutlined,
  Schedule: ScheduleOutlined,
  Search: SearchOutlined,
  Send: SendOutlined,
  Setting: SettingOutlined,
  Star: StarOutlined,
};

function highlight(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let index = lower.indexOf(target);
  while (index >= 0) {
    if (index > from) parts.push(text.slice(from, index));
    parts.push(
      <mark key={`${index}-${parts.length}`}>{text.slice(index, index + needle.length)}</mark>,
    );
    from = index + needle.length;
    index = lower.indexOf(target, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export function GuideManualSearch({
  manual,
  onShowResult,
}: {
  manual: GuideManualState;
  onShowResult: () => void;
}) {
  useLocale();
  const label = t("userGuideFlow.manual.searchPlaceholder");
  return (
    <Input
      size="small"
      className="guide-manual-search"
      classNames={{ clear: "guide-manual-search-clear" }}
      prefix={<SearchOutlined aria-hidden />}
      allowClear={{ clearIcon: <CloseCircleOutlined aria-hidden /> }}
      placeholder={label}
      aria-label={label}
      maxLength={80}
      autoComplete="off"
      value={manual.query}
      onChange={(event) => manual.updateQuery(event.target.value)}
      onPressEnter={onShowResult}
    />
  );
}

export default function GuideManual({
  manual,
  onNavigate,
}: {
  manual: GuideManualState;
  onNavigate: (path: string) => void;
}) {
  const { sections, sectionIndex, section, topicIndex, view, query, results } = manual;
  const compact = useMediaQuery("(max-width: 695px), (max-height: 530px)");
  const articleRef = useRef<HTMLElement | null>(null);
  const group = section.groups[topicIndex];
  const topics = GUIDE_TOPICS[section.id];
  const topic = topics[topicIndex];

  useLayoutEffect(() => {
    if (articleRef.current) articleRef.current.scrollTop = 0;
  }, [sectionIndex, topicIndex, view, query]);

  const moveInDirectory = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const total = sections.length;
    const target = {
      ArrowDown: (index + 1) % total,
      ArrowUp: (index + total - 1) % total,
      Home: 0,
      End: total - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    manual.selectSection(target);
    event.currentTarget.parentElement?.querySelectorAll("button").item(target)?.focus();
  };

  const returnToSection = () => {
    manual.showSection();
    articleRef.current?.focus({ preventScroll: true });
  };

  const openLibrary = () => {
    manual.openLibrary();
    requestAnimationFrame(() => {
      articleRef.current?.querySelector<HTMLElement>(".guide-manual-return")?.focus();
    });
  };

  return (
    <div className="guide-manual">
      {compact ? (
        <div className="guide-manual-compact">
          <span>
            {t("userGuideFlow.manual.sectionPosition", {
              current: sectionIndex + 1,
              total: sections.length,
            })}
          </span>
          <Select
            variant="borderless"
            size="small"
            className="guide-manual-select"
            value={sectionIndex}
            aria-label={t("userGuideFlow.manual.navAria")}
            options={sections.map((item, index) => ({ value: index, label: item.label }))}
            onChange={manual.selectSection}
            virtual={false}
            listHeight={240}
            classNames={{ popup: { root: "guide-manual-directory-popup" } }}
            getPopupContainer={(trigger: HTMLElement) =>
              trigger.closest<HTMLElement>(".guide-manual-compact") ?? document.body
            }
          />
        </div>
      ) : (
        <nav className="guide-manual-nav" aria-label={t("userGuideFlow.manual.navAria")}>
          {sections.map((item, index) => (
            <Button
              key={item.id}
              type="text"
              className="guide-manual-nav-item"
              aria-current={index === sectionIndex && view !== "search" ? "step" : undefined}
              onClick={() => manual.selectSection(index)}
              onKeyDown={(event) => moveInDirectory(event, index)}
            >
              <span className="guide-manual-nav-index">{index + 1}</span>
              <span>{item.label}</span>
            </Button>
          ))}
        </nav>
      )}

      <article
        ref={articleRef}
        className="guide-manual-content"
        tabIndex={0}
        aria-label={t("userGuideFlow.manual.contentAria")}
      >
        {view === "search" ? (
          <>
            <div className="guide-manual-heading">
              <h2 className="guide-manual-title" aria-live="polite">
                {t("userGuideFlow.manual.searchHeading")}{" "}
                <small>{t("userGuideFlow.manual.searchCount", { count: results.length })}</small>
              </h2>
              <Button type="link" onClick={returnToSection}>
                {t("userGuideFlow.manual.backToGuide")}
              </Button>
            </div>
            {results.length ? (
              <NoteList
                key={query.trim()}
                list={results}
                query={query}
                className="guide-manual-note-list is-search"
              />
            ) : (
              <EmptyState inline description={t("userGuideFlow.manual.searchEmpty")} />
            )}
          </>
        ) : view === "library" ? (
          <>
            <Button
              type="link"
              className="guide-manual-return"
              icon={<ArrowLeftOutlined aria-hidden />}
              onClick={returnToSection}
            >
              {t("userGuideFlow.manual.backToSection")}
            </Button>
            <h2 className="guide-manual-title">
              {group.title}{" "}
              <small>{t("userGuideFlow.manual.noteCount", { count: group.items.length })}</small>
            </h2>
            <NoteList
              list={group.items.map((item) => ({ item }))}
              className="guide-manual-note-list is-library"
            />
          </>
        ) : section.groups.length > 1 ? (
          <Tabs
            key={section.id}
            size="small"
            className="guide-manual-topics"
            classNames={{ header: "guide-manual-topic-bar" }}
            activeKey={String(topicIndex)}
            destroyOnHidden
            onChange={(key) => manual.selectTopic(Number(key))}
            items={section.groups.map((item, index) => ({
              key: String(index),
              label: item.label,
              children: (
                <ManualTopic
                  group={item}
                  topic={topics[index]}
                  onNavigate={onNavigate}
                  onAllNotes={openLibrary}
                />
              ),
            }))}
          />
        ) : (
          <ManualTopic
            key={section.id}
            group={group}
            topic={topic}
            onNavigate={onNavigate}
            onAllNotes={openLibrary}
          />
        )}
      </article>
    </div>
  );
}

function ManualTopic({
  group,
  topic,
  onNavigate,
  onAllNotes,
}: {
  group: GuideManualGroup;
  topic: (typeof GUIDE_TOPICS)[string][number];
  onNavigate: (path: string) => void;
  onAllNotes: () => void;
}) {
  return (
    <>
      <div className="guide-manual-heading">
        <h2 className="guide-manual-title">
          {group.title}
          {topic.optional && <small>{t("userGuideFlow.manual.optional")}</small>}
        </h2>
        <Button
          type="link"
          icon={<ExportOutlined aria-hidden />}
          iconPlacement="end"
          onClick={() => onNavigate(topic.path)}
        >
          {group.action}
        </Button>
      </div>
      <p className="guide-manual-intro">{group.intro}</p>
      <dl className="guide-manual-rows">
        {group.rows.map(([icon, title, text]) => {
          const Icon = ROW_ICONS[icon];
          return (
            <Fragment key={title}>
              <dt>
                {Icon && <Icon aria-hidden />}
                {title}
              </dt>
              <dd>{text}</dd>
            </Fragment>
          );
        })}
      </dl>

      <div className="guide-manual-faq-head">
        <h3>{t("userGuideFlow.manual.faqHeading")}</h3>
        <Button
          type="link"
          icon={<RightOutlined aria-hidden />}
          iconPlacement="end"
          onClick={onAllNotes}
        >
          {t("userGuideFlow.manual.allNotes", { count: group.items.length })}
        </Button>
      </div>
      <NoteList
        list={topic.faq.map((index) => ({ item: group.items[index] }))}
        className="guide-manual-note-list"
      />
    </>
  );
}

function NoteList({
  list,
  className,
  query = "",
}: {
  list: Array<{ item: GuideManualItem; caption?: string }>;
  className: string;
  query?: string;
}) {
  return (
    <div className={className}>
      {list.map(({ item: [question, answer], caption }) => (
        <details key={JSON.stringify([caption, question, answer])}>
          <summary>
            <span>
              {caption && <small>{highlight(caption, query)}</small>}
              {highlight(question, query)}
            </span>
            <DownOutlined aria-hidden />
          </summary>
          <p className="guide-manual-answer">{highlight(answer, query)}</p>
        </details>
      ))}
    </div>
  );
}
