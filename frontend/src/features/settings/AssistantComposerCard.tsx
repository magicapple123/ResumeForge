// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「求职助手 · 输入区与长回答」卡（清单 #17 + #18）。
 *
 * 两个开关，同一份后端记录（`assistant_turn`，整对象 PUT）：
 * 1. 生成中再发一条：排队（默认）/ 打断并发送——决定输入区第二枚按钮是什么、以及
 *    Enter 与按钮共同走的那条路（`useAssistantQueuedSend.submit`）；
 * 2. 长回答默认展开：**只影响之后新出现的回答**，已经渲染的长回答不会被回溯展开
 *    （否则整页高度跳变、滚动位置被甩掉）。
 *
 * 两项**即改即存**（与悬浮球卡同一手感）：没有"保存"按钮，也就没有"以为存了其实没存"。
 * 保存失败回滚到改前的值并提示，不留下"界面开着、后端还关着"的两套真相。
 */
import { App, Card, Flex, Radio, Space, Switch, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import LoadingBlock from "../../components/common/LoadingBlock";
import { getAssistantTurnSetting, saveAssistantTurnSetting } from "../../api/settingsAssistantTurn";
import type { AssistantMidTurnMode, AssistantTurnSetting } from "../../types/settings";
import {
  ASSISTANT_TURN_DEFAULT,
  getAssistantTurnSettingSnapshot,
  setAssistantTurnSettingCache,
  useAssistantTurnSetting,
} from "../assistant/assistantTurnSettings";
import SettingsResetButton from "./SettingsResetButton";
import { useSettingsResetListener } from "./useSettingsResetListener";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

/** I-10：本卡只有一条记录，字段级恢复默认按它取。 */
const TURN_RESET_KEYS = ["assistant_turn"];

export default function AssistantComposerCard() {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 显示值直接来自模块缓存（唯一真源）：读不到时就是出厂值，不存在"本地抄一份"的漂移。
  const setting = useAssistantTurnSetting();

  const load = useCallback(async () => {
    try {
      const current = await getAssistantTurnSetting();
      // 读到就写进缓存：输入区与消息树不需要再发一次请求。
      setAssistantTurnSettingCache(current);
    } catch {
      // 读不到就按出厂值展示：这两项都是"偏好"，读失败不该让整张卡报错。
      setAssistantTurnSettingCache(ASSISTANT_TURN_DEFAULT);
    }
  }, []);

  // Compiler 规范：挂载加载用内联 async IIFE（setState 在自身回调里应用）。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await load();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  // I-10：恢复默认后重取（后端把整行删掉，回来的是出厂值）。
  useSettingsResetListener(() => void load());

  /**
   * 保存**整对象**：只带一项会把另一项打回默认（后端整行落库）。
   * 乐观更新 + 失败回滚：开关手感与悬浮球卡一致；回滚读缓存快照，不依赖闭包里的旧值。
   */
  const persist = useCallback(
    async (next: AssistantTurnSetting) => {
      if (saving) return;
      const previous = getAssistantTurnSettingSnapshot();
      setSaving(true);
      setAssistantTurnSettingCache(next);
      try {
        const saved = await saveAssistantTurnSetting(next);
        setAssistantTurnSettingCache(saved);
        message.success(t("assistantTurn.settings.saved"));
      } catch (err) {
        setAssistantTurnSettingCache(previous);
        message.error(err instanceof Error ? err.message : t("assistantTurn.settings.saveFailed"));
      } finally {
        setSaving(false);
      }
    },
    [message, saving],
  );

  return (
    <Card
      title={
        <Flex align="center" gap={8}>
          <span>{t("assistantTurn.settings.title")}</span>
          <SettingsResetButton keys={TURN_RESET_KEYS} />
        </Flex>
      }
      className="settings-card"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {t("assistantTurn.settings.intro")}
      </Typography.Paragraph>
      <LoadingBlock spinning={loading}>
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <div>
            <Typography.Text strong>{t("assistantTurn.settings.midTurn.label")}</Typography.Text>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 8, marginTop: 4 }}>
              {t("assistantTurn.settings.midTurn.hint")}
            </Typography.Paragraph>
            <Radio.Group
              aria-label={t("assistantTurn.settings.midTurn.label")}
              value={setting.mid_turn_mode}
              disabled={saving}
              onChange={(event) =>
                void persist({
                  ...setting,
                  mid_turn_mode: event.target.value as AssistantMidTurnMode,
                })
              }
            >
              <Space orientation="vertical" size={6}>
                <Radio value="queue">{t("assistantTurn.settings.midTurn.queue")}</Radio>
                <Radio value="interrupt">{t("assistantTurn.settings.midTurn.interrupt")}</Radio>
              </Space>
            </Radio.Group>
          </div>
          <div>
            <Flex align="center" gap={8}>
              <Switch
                checked={setting.expand_long_replies}
                disabled={saving}
                loading={saving}
                aria-label={t("assistantTurn.settings.expand.label")}
                onChange={(checked) => void persist({ ...setting, expand_long_replies: checked })}
              />
              <Typography.Text strong>{t("assistantTurn.settings.expand.label")}</Typography.Text>
            </Flex>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, marginTop: 6 }}>
              {t("assistantTurn.settings.expand.hint")}
            </Typography.Paragraph>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              {t("assistantTurn.settings.expand.cost")}
            </Typography.Paragraph>
          </div>
        </Space>
      </LoadingBlock>
    </Card>
  );
}
