// SPDX-License-Identifier: Apache-2.0
/** 使用指南（九节）内容类型：文案来自本轮定稿的 179 条说明。
 *  行与问答用元组存：179 条逐条写出键名只会让文件翻倍，形状由这里的标签固定。 */

export type GuideManualRow = readonly [icon: string, title: string, text: string];

export type GuideManualItem = readonly [question: string, answer: string];

export interface GuideManualGroup {
  label: string;
  title: string;
  intro: string;
  action: string;
  rows: GuideManualRow[];
  items: GuideManualItem[];
}

export interface GuideManualSection {
  id: string;
  label: string;
  groups: GuideManualGroup[];
}
