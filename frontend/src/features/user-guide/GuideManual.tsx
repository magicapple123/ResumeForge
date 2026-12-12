// SPDX-License-Identifier: Apache-2.0
/**
 * 使用指南（第 1 项）：九节手册。
 *
 * 左栏是九个章节，右栏一次只显示一节；顶部搜索跨全部 179 条说明，命中的句子
 * 用 <mark> 标出。章节打开时滚到顶部；从路线图某站进入时直接落到对应章节。
 */
import { RightOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Collapse, Empty, Input, Select, Typography } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { GUIDE_MANUAL_SECTIONS } from "./guideManualContent";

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
  "assistant-ai": ["/assistant", "/settings?tab=connections"],
  backup: ["/settings?tab=storage"],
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
  useLocale();
  const [query, setQuery] = useState("");
  const [sectionId, setSectionId] = useState(activeSectionId ?? GUIDE_MANUAL_SECTIONS[0].id);
  const [compact, setCompact] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches,
  );
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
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
  }, [sectionId]);

  const section = useMemo(
    () => GUIDE_MANUAL_SECTIONS.find((item) => item.id === sectionId) ?? GUIDE_MANUAL_SECTIONS[0],
    [sectionId],
  );

  const selectSection = (id: string) => {
    setSectionId(id);
    setQuery("");
    onSectionChange?.(id);
  };

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return GUIDE_MANUAL_SECTIONS.flatMap((item) =>
      item.groups.flatMap((group) =>
        group.items
          .filter(
            (entry) =>
              entry[0].toLowerCase().includes(needle) || entry[1].toLowerCase().includes(needle),
          )
          .map((entry) => ({ section: item, group, entry })),
      ),
    );
  }, [query]);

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
            options={GUIDE_MANUAL_SECTIONS.map((item, index) => ({
              value: item.id,
              label: `${index + 1}. ${item.label}`,
            }))}
            onChange={selectSection}
          />
        ) : (
          <nav className="guide-manual-nav" aria-label={t("userGuideFlow.manual.navAria")}>
            {GUIDE_MANUAL_SECTIONS.map((item, index) => (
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
                <Empty description={t("userGuideFlow.manual.searchEmpty")} />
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
            <>
              {section.groups.map((group, groupIndex) => (
                <div key={group.label} className="guide-manual-group">
                  <Typography.Title level={4} className="guide-manual-title">
                    {group.title}
                  </Typography.Title>
                  <Typography.Paragraph type="secondary" className="guide-manual-intro">
                    {group.intro}
                  </Typography.Paragraph>

                  <ul className="guide-manual-rows">
                    {group.rows.map((row) => (
                      <li key={row[1]} className="guide-manual-row">
                        <span className="guide-manual-row-dot" aria-hidden />
                        <span className="guide-manual-row-copy">
                          <span className="guide-manual-row-title">{row[1]}</span>
                          <span className="guide-manual-row-text">{row[2]}</span>
                        </span>
                      </li>
                    ))}
                  </ul>

                  <Collapse
                    className="guide-manual-faq"
                    size="small"
                    items={group.items.map((entry, index) => ({
                      key: `${group.label}-${index}`,
                      label: entry[0],
                      children: <p className="guide-manual-answer">{entry[1]}</p>,
                    }))}
                  />

                  <div className="guide-manual-actions">
                    <Button
                      type="link"
                      icon={<RightOutlined />}
                      onClick={() => {
                        onClose();
                        onNavigate(SECTION_ACTION_PATHS[section.id]?.[groupIndex] ?? "/assistant");
                      }}
                    >
                      {group.action}
                    </Button>
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
