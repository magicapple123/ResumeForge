// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片里的三条提示：待改写内容超长 / 没配模型 / 请求失败。
 *
 * 从 `AiPolishCard` 拆出来的原因只有一条：卡片本体已贴近行数预算，而这三条提示彼此
 * 同构——都是"一个布尔（或一句话）决定要不要画一条 Alert"，不持有任何状态、不读写
 * 卡片的状态机，只把已经算好的结论画出来。
 *
 * 三条都排在操作区上方：先用文字说清"为什么这一颗按钮点了没反应"，再给按钮。
 */
import { Link } from "react-router-dom";
import { Alert } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  /** 选区本身超长：不能开始改写。 */
  tooLong: boolean;
  /** 模型没配置：连请求都发不出去，先去设置页。 */
  modelMissing: boolean;
  /** 上一次改写失败的原因（后端原样返回，或替换失败的人话）。 */
  error: string | null;
  /** 单次改写的字数上限：与「超长」两条文案里的数字同源（`MAX_SELECTION_CHARS`）。 */
  limit: number;
}

export default function AiPolishAlerts({ tooLong, modelMissing, error, limit }: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这几条提示不重渲染。
  useLocale();
  return (
    <>
      {tooLong && (
        <Alert
          type="warning"
          showIcon
          title={t("aiPolish.tooLong.title", { limit })}
          description={t("aiPolish.tooLong.body")}
        />
      )}

      {modelMissing && (
        <Alert
          type="warning"
          showIcon
          title={t("aiPolish.modelMissing.title")}
          description={
            <span>
              {t("aiPolish.modelMissing.body")}
              <Link to="/settings">{t("aiPolish.modelMissing.action")}</Link>
            </span>
          }
        />
      )}

      {error && (
        <Alert type="error" showIcon title={t("aiPolish.error.title")} description={error} />
      )}
    </>
  );
}
