// SPDX-License-Identifier: Apache-2.0
/** 使用指南数据：mailSteps（正文在 `userGuideFlow.*` 语言包里，这里只存 key）。 */
import { MailOutlined } from "@ant-design/icons";
import type { GuideStep } from "./guideTypes";

export const MAIL_STEPS: GuideStep[] = [
  {
    titleKey: "userGuideFlow.mail.step1.title",
    headingKey: "userGuideFlow.mail.step1.heading",
    descriptionKey: "userGuideFlow.mail.step1.description",
    points: [
      {
        leadKey: "userGuideFlow.mail.step1.point1.lead",
        textKey: "userGuideFlow.mail.step1.point1.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point2.lead",
        textKey: "userGuideFlow.mail.step1.point2.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point3.lead",
        textKey: "userGuideFlow.mail.step1.point3.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point4.lead",
        textKey: "userGuideFlow.mail.step1.point4.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point5.lead",
        textKey: "userGuideFlow.mail.step1.point5.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point6.lead",
        textKey: "userGuideFlow.mail.step1.point6.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point7.lead",
        textKey: "userGuideFlow.mail.step1.point7.text",
      },
      {
        leadKey: "userGuideFlow.mail.step1.point8.lead",
        textKey: "userGuideFlow.mail.step1.point8.text",
      },
    ],
    path: "/mail",
    actionLabelKey: "userGuideFlow.mail.step1.actionLabel",
    icon: MailOutlined,
  },
];
