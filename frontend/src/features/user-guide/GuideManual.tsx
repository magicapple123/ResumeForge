// SPDX-License-Identifier: Apache-2.0
/**
 * 使用指南（第 1 项）：九节手册。
 *
 * 左栏是九个章节，右栏一次只显示一节；顶部搜索跨全部 179 条说明，命中的句子
 * 用 <mark> 标出。章节打开时滚到顶部；从路线图某站进入时直接落到对应章节。
 *
 * 版式按定稿原型：编号圆点 + 竖线的左轨；正文第一步是「标题 + 打开动作」，
 * 三个要点是图标 + 加粗动词 + 说明的一行式；问答区标题右边给「全部说明（N）」
 * 一键展开。有两部分的章节（进度与邮件、助手与 AI 配置）用页签切换。
 */
import {
  AppstoreOutlined,
  AudioOutlined,
  BellOutlined,
  BookOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  EditOutlined,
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
import { Button, Collapse, Input, Select, Tabs, Typography } from "antd";
import type { ComponentType } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import EmptyState from "../../components/common/EmptyState";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { getGuideManualSections } from "./guideManualContent";
import { BREAKPOINTS } from "../../theme/breakpoints";

interface Props {
  activeSectionId?: string;
  onSectionChange?: (id: string) => void;
  onNavigate: (path: string) => void;
  onClose: () => void;
}

/** 每节的「打开…」按钮落到哪个真实路由；一节里有多个分组时按分组顺序取。 */
const SECTION_ACTION_PATHS: Record<string, string[]> = {
  profile: ["/profile"],
  jobs: ["/jobs"],
  resume: ["/resumes"],
  "progress-mail": ["/tracker", "/mail"],
  interview: ["/interview"],
  materials: ["/materials"],
  "assistant-ai": ["/assistant", "/settings?tab=model"],
  backup: ["/settings?tab=backup"],
};

/** 手册行左侧的图形：文案里的图标名 → antd 图标。缺名字时不留空洞，退回圆点。 */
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

export default function GuideManual({
  activeSectionId,
  onSectionChange,
  onNavigate,
  onClose,
}: Props) {
  const locale = useLocale();
  const sections = getGuideManualSections(locale);
  const [query, setQuery] = useState("");
  const [sectionId, setSectionId] = useState(activeSectionId ?? sections[0].id);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [compact, setCompact] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia(`(max-width: ${BREAKPOINTS.phone}px)`).matches,
  );
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${BREAKPOINTS.phone}px)`);
    const onChange = () => setCompact(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // 从路线图直接进来时按传入的章节定位；同一会话内再换章节由左栏控制。
  useEffect(() => {
    if (activeSectionId) setSectionId(activeSectionId);
  }, [activeSectionId]);

  useEffect(() => {
    // jsdom 没有实现 Element.scrollTo，测试环境直接跳过。
    const body = bodyRef.current;
    if (body && typeof body.scrollTo === "function") body.scrollTo({ top: 0 });
  }, [sectionId, groupKey]);

  const section = useMemo(
    () => sections.find((item) => item.id === sectionId) ?? sections[0],
    [sectionId, sections],
  );

  const selectSection = (id: string) => {
    setSectionId(id);
    setQuery("");
    setGroupKey(null);
    onSectionChange?.(id);
  };

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return sections.flatMap((item) =>
      item.groups.flatMap((group) =>
        group.items
          .filter(
            (entry) =>
              entry[0].toLowerCase().includes(needle) || entry[1].toLowerCase().includes(needle),
          )
          .map((entry) => ({ section: item, group, entry })),
      ),
    );
  }, [query, sections]);

  return (
    <div className="guide-manual">
      <div className="guide-manual-search">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={t("userGuideFlow.manual.searchPlaceholder")}
          aria-label={t("userGuideFlow.manual.searchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="guide-manual-body" ref={bodyRef}>
        {compact ? (
          <Select
            className="guide-manual-select"
            value={section.id}
            aria-label={t("userGuideFlow.manual.navAria")}
            options={sections.map((item, index) => ({
              value: item.id,
              label: `${index + 1}. ${item.label}`,
            }))}
            onChange={selectSection}
          />
        ) : (
          <nav className="guide-manual-nav" aria-label={t("userGuideFlow.manual.navAria")}>
            {sections.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={`guide-manual-nav-item${item.id === section.id ? " is-active" : ""}`}
                aria-current={item.id === section.id ? "true" : undefined}
                onClick={() => selectSection(item.id)}
              >
                <span className="guide-manual-nav-index">{index + 1}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        )}

        <section className="guide-manual-content" aria-live="polite">
          {query.trim() ? (
            <>
              <Typography.Title level={4} className="guide-manual-title">
                {t("userGuideFlow.manual.searchHeading", { count: results.length })}
              </Typography.Title>
              {results.length === 0 ? (
                <EmptyState inline description={t("userGuideFlow.manual.searchEmpty")} />
              ) : (
                <ul className="guide-manual-results">
                  {results.map(({ section: owner, entry }, index) => (
                    <li key={`${owner.id}-${index}`}>
                      <button
                        type="button"
                        className="guide-manual-result"
                        onClick={() => selectSection(owner.id)}
                      >
                        <span className="guide-manual-result-section">{owner.label}</span>
                        <span className="guide-manual-result-question">
                          {highlight(entry[0], query)}
                        </span>
                        <span className="guide-manual-result-answer">
                          {highlight(entry[1], query)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <ManualGroups
              sectionId={section.id}
              groups={section.groups}
              activeGroupKey={groupKey}
              onGroupChange={setGroupKey}
              onNavigate={(path) => {
                onClose();
                onNavigate(path);
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

/** 一节正文。有两部分时用页签（第一次渲染落在第一页签）；只有一部分时直接铺开。 */
function ManualGroups({
  sectionId,
  groups,
  activeGroupKey,
  onGroupChange,
  onNavigate,
}: {
  sectionId: string;
  groups: ReturnType<typeof getGuideManualSections>[number]["groups"];
  activeGroupKey: string | null;
  onGroupChange: (key: string) => void;
  onNavigate: (path: string) => void;
}) {
  if (groups.length <= 1) {
    return (
      <ManualGroup
        group={groups[0]}
        path={SECTION_ACTION_PATHS[sectionId]?.[0] ?? "/assistant"}
        onNavigate={onNavigate}
      />
    );
  }
  const selected = activeGroupKey ?? groups[0].label;
  return (
    <Tabs
      className="guide-manual-groups"
      activeKey={selected}
      onChange={onGroupChange}
      items={groups.map((group, index) => ({
        key: group.label,
        label: group.label,
        children: (
          <ManualGroup
            group={group}
            path={SECTION_ACTION_PATHS[sectionId]?.[index] ?? "/assistant"}
            onNavigate={onNavigate}
          />
        ),
      }))}
    />
  );
}

function ManualGroup({
  group,
  path,
  onNavigate,
}: {
  group: ReturnType<typeof getGuideManualSections>[number]["groups"][number];
  path: string;
  onNavigate: (path: string) => void;
}) {
  const [openAll, setOpenAll] = useState(false);
  const faqKeys = group.items.map((_, index) => `${group.label}-${index}`);

  return (
    <div className="guide-manual-group">
      <div className="guide-manual-group-head">
        <Typography.Title level={4} className="guide-manual-title">
          {group.title}
        </Typography.Title>
        <Button
          type="link"
          className="guide-manual-open"
          icon={<RightOutlined />}
          iconPlacement="end"
          onClick={() => onNavigate(path)}
        >
          {group.action}
        </Button>
      </div>
      <Typography.Paragraph type="secondary" className="guide-manual-intro">
        {group.intro}
      </Typography.Paragraph>

      <ul className="guide-manual-rows">
        {group.rows.map((row) => {
          const Icon = ROW_ICONS[row[0]];
          return (
            <li key={row[1]} className="guide-manual-row">
              <span className="guide-manual-row-icon" aria-hidden>
                {Icon ? <Icon /> : <span className="guide-manual-row-dot" />}
              </span>
              <span className="guide-manual-row-title">{row[1]}</span>
              <span className="guide-manual-row-text">{row[2]}</span>
            </li>
          );
        })}
      </ul>

      <div className="guide-manual-faq-head">
        <Typography.Text strong>{t("userGuideFlow.manual.faqHeading")}</Typography.Text>
        {group.items.length > 0 ? (
          <Button type="link" size="small" onClick={() => setOpenAll((value) => !value)}>
            {openAll
              ? t("userGuideFlow.manual.collapseAll")
              : t("userGuideFlow.manual.allNotes", { count: group.items.length })}
          </Button>
        ) : null}
      </div>
      <Collapse
        className="guide-manual-faq"
        size="small"
        activeKey={openAll ? faqKeys : undefined}
        items={group.items.map((entry, index) => ({
          key: `${group.label}-${index}`,
          label: entry[0],
          children: <p className="guide-manual-answer">{entry[1]}</p>,
        }))}
      />
    </div>
  );
}
