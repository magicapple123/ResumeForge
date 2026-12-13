// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { GUIDE_TOPICS, getGuideManualSections } from "./guideManualContent";

describe("GUIDE_TOPICS", () => {
  it.each(["zh-CN", "en-US"] as const)(
    "points every curated question at an existing note (%s)",
    (locale) => {
      const sections = getGuideManualSections(locale);
      expect(new Set(Object.keys(GUIDE_TOPICS))).toEqual(
        new Set(sections.map((section) => section.id)),
      );

      for (const section of sections) {
        const topics = GUIDE_TOPICS[section.id];
        expect(topics, section.id).toBeDefined();
        expect(topics.length, section.id).toBe(section.groups.length);

        topics.forEach((topic, index) => {
          const group = section.groups[index];
          expect(topic.faq.length, `${section.id} / ${group.label}`).toBeLessThanOrEqual(
            group.items.length,
          );
          for (const faqIndex of topic.faq) {
            expect(
              group.items[faqIndex],
              `${section.id} / ${group.label} #${faqIndex}`,
            ).toBeDefined();
          }
        });
      }
    },
  );
});
