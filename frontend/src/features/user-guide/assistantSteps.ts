// SPDX-License-Identifier: Apache-2.0
/** 使用指南数据：assistantSteps（正文在 `userGuide.*` 语言包里，这里只存 key）。 */
import { InboxOutlined, MessageOutlined } from "@ant-design/icons";
import type { GuideStep } from "./guideTypes";

export const ASSISTANT_STEPS: GuideStep[] = [
  {
    titleKey: "userGuideFlow.assistant.step1.title",
    headingKey: "userGuideFlow.assistant.step1.heading",
    descriptionKey: "userGuideFlow.assistant.step1.description",
    points: [
      {
        leadKey: "userGuideFlow.assistant.step1.point1.lead",
        textKey: "userGuideFlow.assistant.step1.point1.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point2.lead",
        textKey: "userGuideFlow.assistant.step1.point2.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point3.lead",
        textKey: "userGuideFlow.assistant.step1.point3.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point4.lead",
        textKey: "userGuideFlow.assistant.step1.point4.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point5.lead",
        textKey: "userGuideFlow.assistant.step1.point5.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point6.lead",
        textKey: "userGuideFlow.assistant.step1.point6.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point7.lead",
        textKey: "userGuideFlow.assistant.step1.point7.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point8.lead",
        textKey: "userGuideFlow.assistant.step1.point8.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point9.lead",
        textKey: "userGuideFlow.assistant.step1.point9.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point10.lead",
        textKey: "userGuideFlow.assistant.step1.point10.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point11.lead",
        textKey: "userGuideFlow.assistant.step1.point11.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point12.lead",
        textKey: "userGuideFlow.assistant.step1.point12.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point13.lead",
        textKey: "userGuideFlow.assistant.step1.point13.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point14.lead",
        textKey: "userGuideFlow.assistant.step1.point14.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step1.point15.lead",
        textKey: "userGuideFlow.assistant.step1.point15.text",
      },
      {
        // 跨全站通则：停止与"切页不打断"不只是助手的事，紧挨着上一条讲生成控制。
        leadKey: "userGuideFlow.assistant.step1.point16.lead",
        textKey: "userGuideFlow.assistant.step1.point16.text",
      },
    ],
    path: "/assistant",
    actionLabelKey: "userGuideFlow.assistant.step1.actionLabel",
    icon: MessageOutlined,
  },
  {
    titleKey: "userGuideFlow.assistant.step2.title",
    headingKey: "userGuideFlow.assistant.step2.heading",
    descriptionKey: "userGuideFlow.assistant.step2.description",
    points: [
      {
        leadKey: "userGuideFlow.assistant.step2.point1.lead",
        textKey: "userGuideFlow.assistant.step2.point1.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point2.lead",
        textKey: "userGuideFlow.assistant.step2.point2.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point3.lead",
        textKey: "userGuideFlow.assistant.step2.point3.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point4.lead",
        textKey: "userGuideFlow.assistant.step2.point4.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point5.lead",
        textKey: "userGuideFlow.assistant.step2.point5.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point6.lead",
        textKey: "userGuideFlow.assistant.step2.point6.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point7.lead",
        textKey: "userGuideFlow.assistant.step2.point7.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point8.lead",
        textKey: "userGuideFlow.assistant.step2.point8.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point9.lead",
        textKey: "userGuideFlow.assistant.step2.point9.text",
      },
      {
        leadKey: "userGuideFlow.assistant.step2.point10.lead",
        textKey: "userGuideFlow.assistant.step2.point10.text",
      },
    ],
    path: "/materials",
    actionLabelKey: "userGuideFlow.assistant.step2.actionLabel",
    icon: InboxOutlined,
  },
];
