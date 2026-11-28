// SPDX-License-Identifier: Apache-2.0
/**
 * 按视角切换的起步提问（#23）：空态那排按钮跟着当前视角换一版。
 *
 * 不是新机制——仍然是"点一下把一句话填进输入框"（`onChoosePrompt`），只是这份清单
 * 从固定 4 条变成了 `starterPromptsFor(personaId)`：通用保留原 4 条，其余 7 个视角各 3 条。
 *
 * 文案全部走语言包（`assistantUi.starter.<persona>.*`）：`cjkRatchet` 的 product-copy 扫描
 * 把内联中文一律当新增界面文案，语言包是唯一合法的落点；顺带按界面语言发送对应语言的开场白。
 *
 * 漏项不会报错，只会让某个视角退回通用清单——所以 `starterPrompts.test.ts` 遍历
 * `PERSONA_IDS` 断言每一组都是 3 条、key 不重复、且文案都能取到。
 */
import { STARTER_PROMPTS, type StarterPrompt } from "./assistantTypes";
import type { PersonaId, PersonaSelection } from "./personas/personaApi";

/** 每个视角一组（`Record<PersonaId, …>`：漏一个 id 编译期就红）。 */
const PERSONA_STARTERS: Record<PersonaId, readonly StarterPrompt[]> = {
  hr_scan: [
    {
      labelKey: "assistantUi.starter.hrScan.one.label",
      promptKey: "assistantUi.starter.hrScan.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.hrScan.two.label",
      promptKey: "assistantUi.starter.hrScan.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.hrScan.three.label",
      promptKey: "assistantUi.starter.hrScan.three.prompt",
    },
  ],
  interviewer: [
    {
      labelKey: "assistantUi.starter.interviewer.one.label",
      promptKey: "assistantUi.starter.interviewer.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.interviewer.two.label",
      promptKey: "assistantUi.starter.interviewer.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.interviewer.three.label",
      promptKey: "assistantUi.starter.interviewer.three.prompt",
    },
  ],
  headhunter: [
    {
      labelKey: "assistantUi.starter.headhunter.one.label",
      promptKey: "assistantUi.starter.headhunter.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.headhunter.two.label",
      promptKey: "assistantUi.starter.headhunter.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.headhunter.three.label",
      promptKey: "assistantUi.starter.headhunter.three.prompt",
    },
  ],
  offer_negotiate: [
    {
      labelKey: "assistantUi.starter.offerNegotiate.one.label",
      promptKey: "assistantUi.starter.offerNegotiate.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.offerNegotiate.two.label",
      promptKey: "assistantUi.starter.offerNegotiate.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.offerNegotiate.three.label",
      promptKey: "assistantUi.starter.offerNegotiate.three.prompt",
    },
  ],
  pipeline_coach: [
    {
      labelKey: "assistantUi.starter.pipelineCoach.one.label",
      promptKey: "assistantUi.starter.pipelineCoach.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.pipelineCoach.two.label",
      promptKey: "assistantUi.starter.pipelineCoach.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.pipelineCoach.three.label",
      promptKey: "assistantUi.starter.pipelineCoach.three.prompt",
    },
  ],
  overseas: [
    {
      labelKey: "assistantUi.starter.overseas.one.label",
      promptKey: "assistantUi.starter.overseas.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.overseas.two.label",
      promptKey: "assistantUi.starter.overseas.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.overseas.three.label",
      promptKey: "assistantUi.starter.overseas.three.prompt",
    },
  ],
  reword: [
    {
      labelKey: "assistantUi.starter.reword.one.label",
      promptKey: "assistantUi.starter.reword.one.prompt",
    },
    {
      labelKey: "assistantUi.starter.reword.two.label",
      promptKey: "assistantUi.starter.reword.two.prompt",
    },
    {
      labelKey: "assistantUi.starter.reword.three.label",
      promptKey: "assistantUi.starter.reword.three.prompt",
    },
  ],
};

/** 当前视角的起步提问；`""`（通用）退回通用那一组。 */
export function starterPromptsFor(personaId: PersonaSelection): readonly StarterPrompt[] {
  if (!personaId) return STARTER_PROMPTS;
  return PERSONA_STARTERS[personaId];
}
