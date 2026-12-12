// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片底部的操作区：开始 / 继续改写 / 重新改写 / 替换选中 / 停止 / 取消。
 *
 * 从 `AiPolishCard` 拆出来的原因只有一条：卡片本体已贴近行数预算，而这块按钮组与
 * "改写状态"一一对应，自成一块；拆出来之后卡片只留输入、结果与拖动。
 *
 * 两个分支各带一个 key：不然 React 会按"同位置同类型"复用按钮实例，结果态的「继续改写」
 * 会继承上一步「开始改写」的 loading 退场动画——刚出结果时它先闪一下转圈图标，期间
 * 可访问名还会变成"loading继续改写"。
 */
import { Button, Space } from "antd";
import AbortButton from "../../components/common/AbortButton";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { AiPolishMode } from "./aiPolishStore";

interface Props {
  phase: "compose" | "result";
  /** 正在跑的是哪一档（`null` = 空闲）。 */
  pending: AiPolishMode | null;
  /** 同一时刻只允许一条在飞。 */
  busy: boolean;
  /** 选区本身超长：不能开始改写。 */
  tooLong: boolean;
  /** 结果框里的文字超长：不能再继续改写。 */
  followUpTooLong: boolean;
  /** 「继续改写」还有可用的输入（结果框非空）。 */
  canContinue: boolean;
  onRewrite: (mode: AiPolishMode) => void;
  onApply: () => void;
  onStop: () => void;
  onClose: () => void;
}

export default function AiPolishActions({
  phase,
  pending,
  busy,
  tooLong,
  followUpTooLong,
  canContinue,
  onRewrite,
  onApply,
  onStop,
  onClose,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这几颗按钮不重渲染。
  useLocale();
  return (
    <div className="rf-ai-polish-actions">
      {phase === "result" ? (
        <Space key="result" size={8} wrap>
          {/* 顺序按"改动幅度"排：继续改写（在同一版上接着改）→ 重新改写（从原文重来）
              → 替换选中（定稿）→ 取消。定稿仍是唯一的主按钮。 */}
          <Button
            size="small"
            onClick={() => onRewrite("followUp")}
            loading={pending === "followUp"}
            // 只在"别人在飞"时禁用：自己转圈时若也置灰，按钮会整块变灰白，看不出在跑。
            disabled={followUpTooLong || !canContinue || (busy && pending !== "followUp")}
          >
            {t("aiPolish.action.continue")}
          </Button>
          {/* 与「替换选中」同样受 `busy` 约束：原来只有守卫、按钮看着能点却点了没反应。
              与「继续改写」保持同一套写法——自己转圈时不置灰（否则整颗按钮变灰白，
              看不出在跑），别人在飞时才禁用。 */}
          <Button
            size="small"
            onClick={() => onRewrite("compose")}
            loading={pending === "compose"}
            disabled={busy && pending !== "compose"}
          >
            {t("aiPolish.action.restart")}
          </Button>
          <Button size="small" type="primary" onClick={onApply} disabled={busy}>
            {t("aiPolish.action.replace")}
          </Button>
          {/* 在跑时给「停止」：它真的让服务端停下（卡片上原本只有取消，那只是关掉浮层）。 */}
          {busy && <AbortButton size="small" onClick={onStop} />}
          <Button size="small" type="text" onClick={onClose}>
            {t("common.action.cancel")}
          </Button>
        </Space>
      ) : (
        <Space key="compose" size={8} wrap>
          <Button
            size="small"
            type="primary"
            onClick={() => onRewrite("compose")}
            loading={pending === "compose"}
            disabled={tooLong}
          >
            {t("aiPolish.action.start")}
          </Button>
          {busy && <AbortButton size="small" onClick={onStop} />}
          <Button size="small" type="text" onClick={onClose}>
            {t("common.action.cancel")}
          </Button>
        </Space>
      )}
    </div>
  );
}
