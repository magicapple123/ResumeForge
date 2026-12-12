// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「划词辅助」卡（清单 #13A）。
 *
 * 三块内容：① 划词浮条总开关（Q9 时它在「投投悬浮球」卡上，本轮迁到这里——它管的是
 * 划词这条链路，不是球本身）；② 「问助手」三项（打开位置 / 是否直接发送 / 附加文字）；
 * ③ 按区域勾选浮条显示哪些动作。
 *
 * 结构照抄 `AssistantOrbCard`：即改即存、无保存按钮、失败 toast 回滚、卡片头部
 * `SettingsResetButton` 恢复默认。保存走**同一个** `PUT /settings/assistant-orb`
 * （后端对象不拆，见清单 #13 的决策）：只带被改的字段会把其它开关打回默认，所以一律
 * 整对象提交。
 */
import {
  App,
  Card,
  Checkbox,
  Divider,
  Flex,
  Input,
  Segmented,
  Space,
  Switch,
  Typography,
} from "antd";
import { useCallback, useEffect, useState } from "react";
import LoadingBlock from "../../components/common/LoadingBlock";
import { getAssistantOrbSetting, saveAssistantOrbSetting } from "../../api/settings";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { AssistantOrbSetting } from "../../types/settings";
import {
  normalizeAskAssistantSetting,
  primeAskAssistantSetting,
} from "../tou-tou/askAssistantSetting";
import {
  REGION_LABEL_KEYS,
  TOU_TU_SELECTION_REGIONS,
  groupedSelectionActions,
  resolveSelectionActions,
  selectionActionLabelKey,
  type TouTouSelectionRegion,
} from "../tou-tou/touTouSelection";
import { TOU_TOU_SETTING_EVENT } from "../tou-tou/touTouTypes";
import SettingsResetButton from "./SettingsResetButton";
import { useSettingsResetListener } from "./useSettingsResetListener";

/**
 * 本卡恢复默认的键。
 *
 * 与悬浮球卡同一个后端对象（`assistant_orb_enabled`，`kind=value` 整体回默认），
 * 所以两张卡的复位按钮点下去效果一致——这是后端对象不拆的必然结果。
 */
const ORB_RESET_KEYS = ["assistant_orb_enabled"];

type RegionActions = Record<TouTouSelectionRegion, string[]>;

/** 四个区域当前该显示的动作（没配过的区域回落到代码默认表）。 */
function actionMap(overrides?: Partial<Record<string, string[]>>): RegionActions {
  const map = {} as RegionActions;
  for (const region of TOU_TU_SELECTION_REGIONS) {
    map[region] = [...resolveSelectionActions(region, overrides)];
  }
  return map;
}

export default function SelectionAssistantCard() {
  useLocale();
  const { message } = App.useApp();
  const [setting, setSetting] = useState<AssistantOrbSetting>({
    enabled: true,
    tips_enabled: true,
    selection_enabled: true,
  });
  const [actions, setActions] = useState<RegionActions>(() => actionMap());
  const [suffixDraft, setSuffixDraft] = useState("");
  // 某区域被清空时就地拒绝：不提交、不悄悄打回默认，等用户勾回至少一项。
  const [emptyRegion, setEmptyRegion] = useState<TouTouSelectionRegion | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const applySetting = useCallback((next: AssistantOrbSetting) => {
    setSetting(next);
    setActions(actionMap(next.selection_actions));
    setSuffixDraft(normalizeAskAssistantSetting(next.ask_assistant).suffix);
  }, []);

  const fetchSetting = useCallback(async (): Promise<AssistantOrbSetting | null> => {
    try {
      return await getAssistantOrbSetting();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settingsUi.selection.loadFailed"));
      return null;
    }
  }, [message]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = await fetchSetting();
      if (cancelled) return;
      if (loaded !== null) applySetting(loaded);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [applySetting, fetchSetting]);

  /** 把后端值同步给浮条与浮窗（它们订阅事件，不跟着设置页重渲染）。 */
  const publish = useCallback((saved: AssistantOrbSetting) => {
    // 先刷新「问助手」的模块级缓存：点下去那一刻读的就是这份。
    primeAskAssistantSetting(saved.ask_assistant);
    window.dispatchEvent(
      new CustomEvent(TOU_TOU_SETTING_EVENT, {
        detail: {
          enabled: saved.enabled,
          tips_enabled: saved.tips_enabled,
          selection_enabled: saved.selection_enabled,
          ask_assistant: normalizeAskAssistantSetting(saved.ask_assistant),
          selection_actions: saved.selection_actions,
        },
      }),
    );
  }, []);

  /** 整对象提交：乐观更新 + 失败回滚，与其它即改即存的开关同一手感。 */
  const commit = useCallback(
    async (next: AssistantOrbSetting, successText: string) => {
      if (saving) return;
      setSaving(true);
      const previous = setting;
      applySetting(next);
      try {
        const saved = await saveAssistantOrbSetting(next);
        applySetting(saved);
        publish(saved);
        message.success(successText);
      } catch (err) {
        applySetting(previous);
        message.error(err instanceof Error ? err.message : t("settingsUi.selection.saveFailed"));
      } finally {
        setSaving(false);
      }
    },
    [applySetting, message, publish, saving, setting],
  );

  // I-10：恢复默认后重取，并同步给浮条（否则它要等下一次划词才更新）。
  useSettingsResetListener(() => {
    void (async () => {
      const saved = await fetchSetting();
      if (saved === null) return;
      applySetting(saved);
      publish(saved);
    })();
  });

  const ask = normalizeAskAssistantSetting(setting.ask_assistant);

  const updateAsk = (patch: Partial<typeof ask>, successText: string) => {
    void commit({ ...setting, ask_assistant: { ...ask, ...patch } }, successText);
  };

  const onRegionChange = (region: TouTouSelectionRegion, next: string[]) => {
    setActions((current) => ({ ...current, [region]: next }));
    if (next.length === 0) {
      // 保存层拦「某区域 0 个动作」：那条浮条只剩区域标签，等于功能失效。
      setEmptyRegion(region);
      return;
    }
    setEmptyRegion(null);
    void commit(
      { ...setting, selection_actions: { ...actions, [region]: next } },
      t("settingsUi.selection.actionsSavedToast"),
    );
  };

  const commitSuffix = () => {
    if (suffixDraft === ask.suffix) return;
    updateAsk({ suffix: suffixDraft }, t("settingsUi.selection.savedToast"));
  };

  return (
    <Card
      title={
        <Flex align="center" gap={8}>
          <span>{t("settingsUi.selection.title")}</span>
          <SettingsResetButton keys={ORB_RESET_KEYS} />
        </Flex>
      }
      className="settings-card"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {t("settingsUi.selection.intro")}
      </Typography.Paragraph>
      <LoadingBlock spinning={loading}>
        <Flex vertical gap={4}>
          {/* ① 划词浮条总开关：checked 用 `!== false`，更早的后端响应没有这个字段时按开处理。
              必须包一层横向 Flex：`Flex vertical` 的默认 `align-items: stretch` 会把
              Switch（inline-block）拉成整行宽，看起来像一条深色横带。 */}
          <Flex align="center">
            <Switch
              checked={setting.selection_enabled !== false}
              loading={saving}
              checkedChildren={t("settingsUi.switch.on")}
              unCheckedChildren={t("settingsUi.switch.off")}
              aria-label={t("settingsUi.orb.selectionAria")}
              onChange={(checked) =>
                void commit(
                  { ...setting, selection_enabled: checked },
                  checked
                    ? t("settingsUi.orb.selectionOnToast")
                    : t("settingsUi.orb.selectionOffToast"),
                )
              }
            />
          </Flex>
          <Typography.Text type="secondary">{t("settingsUi.orb.selectionHint")}</Typography.Text>

          <Divider style={{ margin: "12px 0 8px" }} />
          {/* ② 问助手三项 */}
          <Typography.Text strong>{t("settingsUi.selection.askTitle")}</Typography.Text>
          <Typography.Text type="secondary">{t("settingsUi.selection.askHint")}</Typography.Text>
          <Space size={8} wrap>
            <Typography.Text>{t("settingsUi.selection.targetLabel")}</Typography.Text>
            <Segmented<string>
              value={ask.target}
              disabled={saving || undefined}
              aria-label={t("settingsUi.selection.targetAria")}
              options={[
                {
                  label: t("settingsUi.selection.targetFloating"),
                  value: "floating",
                },
                { label: t("settingsUi.selection.targetPage"), value: "page" },
              ]}
              onChange={(value) =>
                updateAsk(
                  { target: value === "page" ? "page" : "floating" },
                  t("settingsUi.selection.savedToast"),
                )
              }
            />
          </Space>
          <Space size={8} wrap>
            <Switch
              checked={ask.auto_send}
              loading={saving}
              checkedChildren={t("settingsUi.switch.on")}
              unCheckedChildren={t("settingsUi.switch.off")}
              aria-label={t("settingsUi.selection.autoSendLabel")}
              onChange={(checked) =>
                updateAsk({ auto_send: checked }, t("settingsUi.selection.savedToast"))
              }
            />
            <Typography.Text>{t("settingsUi.selection.autoSendLabel")}</Typography.Text>
          </Space>
          <Typography.Text type="secondary">
            {t("settingsUi.selection.autoSendHint")}
          </Typography.Text>
          <Flex vertical gap={4}>
            <Typography.Text>{t("settingsUi.selection.suffixLabel")}</Typography.Text>
            <Input
              value={suffixDraft}
              maxLength={200}
              disabled={saving || undefined}
              aria-label={t("settingsUi.selection.suffixLabel")}
              onChange={(event) => setSuffixDraft(event.target.value)}
              onBlur={commitSuffix}
              onPressEnter={commitSuffix}
            />
            <Typography.Text type="secondary">
              {t("settingsUi.selection.suffixHint")}
            </Typography.Text>
          </Flex>

          <Divider style={{ margin: "12px 0 8px" }} />
          {/* ③ 按区域勾选动作：每个区域一行，选项 = 该区域适用的动作全集。 */}
          <Typography.Text strong>{t("settingsUi.selection.actionsTitle")}</Typography.Text>
          <Typography.Text type="secondary">
            {t("settingsUi.selection.actionsHint")}
          </Typography.Text>
          {TOU_TU_SELECTION_REGIONS.map((region) => {
            // Q-18：四列网格 + 默认/可选两段。四个区域上下叠着，同一个动作落在同一列，
            // 「默认就有的」和「可以再开的」之间用一条分隔线断开。
            const { defaults, optional } = groupedSelectionActions(region);
            return (
              <Flex key={region} vertical gap={4} style={{ paddingBottom: 6 }}>
                <Typography.Text strong>{t(REGION_LABEL_KEYS[region])}</Typography.Text>
                <Checkbox.Group
                  className="selection-actions-grid"
                  value={actions[region]}
                  disabled={saving || undefined}
                  aria-label={t(REGION_LABEL_KEYS[region])}
                  onChange={(next) => onRegionChange(region, next.map(String))}
                >
                  {defaults.map((action) => (
                    <Checkbox key={action} value={action}>
                      {t(selectionActionLabelKey(action))}
                    </Checkbox>
                  ))}
                  {optional.length > 0 ? (
                    <Divider
                      className="selection-actions-grid-divider"
                      style={{ gridColumn: "1 / -1", margin: "2px 0" }}
                    />
                  ) : null}
                  {optional.map((action) => (
                    <Checkbox key={action} value={action}>
                      {t(selectionActionLabelKey(action))}
                    </Checkbox>
                  ))}
                </Checkbox.Group>
                {emptyRegion === region ? (
                  <Typography.Text type="danger">
                    {t("settingsUi.selection.actionsEmpty")}
                  </Typography.Text>
                ) : null}
              </Flex>
            );
          })}
        </Flex>
      </LoadingBlock>
    </Card>
  );
}
