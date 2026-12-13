// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { getGuideManualSections } from "./guideManualContent";
import type { GuideManualItem } from "./guideManualTypes";

export function useGuideManual() {
  const sections = getGuideManualSections(useLocale());
  const [sectionIndex, setSectionIndex] = useState(0);
  const [topicBySection, setTopicBySection] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [showAllNotes, setShowAllNotes] = useState(false);

  const section = sections[sectionIndex];
  const topicIndex = topicBySection[section.id] ?? 0;
  const keyword = query.trim().toLowerCase();
  const view = keyword ? "search" : showAllNotes ? "library" : "section";

  const results = useMemo(() => {
    if (!keyword) return [];
    return sections.flatMap(({ groups }) =>
      groups.flatMap(({ title, label, intro, items }) => {
        const uniqueMatches = new Map<string, GuideManualItem>();
        // Curated questions are selected from these same entries.
        for (const item of items) {
          const [question, answer] = item;
          if (`${question} ${answer}`.toLowerCase().includes(keyword)) {
            uniqueMatches.set(JSON.stringify(item), item);
          }
        }
        const matches = [...uniqueMatches.values()];
        if (!matches.length && `${title} ${label} ${intro}`.toLowerCase().includes(keyword)) {
          matches.push([title, intro]);
        }
        return matches.map((item) => ({ caption: title, item }));
      }),
    );
  }, [keyword, sections]);

  const showSection = () => {
    setQuery("");
    setShowAllNotes(false);
  };

  return {
    sections,
    sectionIndex,
    section,
    topicIndex,
    query,
    view,
    results,
    showSection,
    openLibrary: () => setShowAllNotes(true),
    selectSection: (index: number) => {
      setSectionIndex(index);
      showSection();
    },
    selectTopic: (index: number) =>
      setTopicBySection((previous) => ({ ...previous, [section.id]: index })),
    updateQuery: (value: string) => {
      setQuery(value);
      setShowAllNotes(false);
    },
  };
}

export type GuideManualState = ReturnType<typeof useGuideManual>;
