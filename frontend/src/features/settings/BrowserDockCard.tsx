// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「浏览器窗口贴靠」卡（清单 #22）。
 *
 * 管的是**投递台 / 网申填表拉起的那只专用浏览器**摆在哪：开 / 关 + 宽度（480–1600）。
 * 默认开、720px——贴着主窗口并排用是这条链路的设计前提，不是可选装饰。
 *
 * 三件事都**即改即存**（与悬浮球卡同一手感，无保存按钮）：开关、宽度、以及「立即对齐」。
 * 取舍说明：
 * - 宽度**不在 onChange 里落库**，只在失焦 / 回车时提交：逐字符保存会把 "48" 这种中间态
 *   也发给后端（422 一次、再刷新一次），用户看到的是键盘一顿一顿的报错。
 * - 越界（<480 / >1600）与空值一律**不提交**：宽度是"用户填的数字"，悄悄夹取等于替用户
 *   改了值；越界时退回已保存的值并说明范围（见 `commitWidth`），不把 1600 默默存下去。
 * - 「立即对齐」调 `dockBrowser()`：主窗口 rect 由 api 层自己取（浏览器形态没有那条桥）。
 *   后端在开关关闭或浏览器没运行时回 409，detail 是给人看的一句话——原样透出，
 *   绝不静默成功（用户会以为窗口已经摆好了）。
 */
import { App, Button, Card, Divider, Flex, InputNumber, Space, Switch, Typography } from "antd";
import { AimOutlined } from "@ant-design/icons";
import { useCallback, useEffect, useState } from "react";
import LoadingBlock from "../../components/common/LoadingBlock";
import { getBrowserDockSetting, saveBrowserDockSetting } from "../../api/settingsBrowserDock";
import { dockBrowser } from "../../api/apply";
import type { BrowserDockSetting } from "../../types/settings";
import SettingsResetButton from "./SettingsResetButton";
import { useSettingsResetListener } from "./useSettingsResetListener";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

/**
 * I-10：本卡只有一条记录（`browser_dock` = `{enabled, width}`），按键复位整份。
 *
 * 不用 `scope="apply"`：那个作用域还包含屏蔽清单与招呼语模板，恢复默认时一并抹掉不是本卡
 * 该做的决定。
 */
const DOCK_RESET_KEYS = ["browser_dock"];

/** 宽度上下限与后端 `BrowserDockSetting` 的校验一致（越界 422，前端同样不提交）。 */
const WIDTH_MIN = 480;
const WIDTH_MAX = 1600;
const WIDTH_STEP = 20;

/** 出厂值（与后端 `SettingDefault` 相同）：读不到设置时按它展示，不留空白卡。 */
const DOCK_DEFAULT: BrowserDockSetting = { enabled: true, width: 720 };

export default function BrowserDockCard() {
  // 模块级 t()：必须订阅语言变化，否则切到英文后这张卡还是中文。
  useLocale();
  const { message } = App.useApp();
  const [setting, setSetting] = useState<BrowserDockSetting>(DOCK_DEFAULT);
  /** 输入框里还没提交的宽度；null = 跟随已保存的值。 */
  const [widthDraft, setWidthDraft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aligning, setAligning] = useState(false);

  const fetchSetting = useCallback(async (): Promise<BrowserDockSetting | null> => {
    try {
      return await getBrowserDockSetting();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settingsUi.browserDock.loadFailed"));
      return null;
    }
  }, [message]);

  // Compiler 规范：挂载加载用内联 async IIFE（setState 在自身回调里应用）。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const current = await fetchSetting();
      if (!cancelled) {
        if (current !== null) setSetting(current);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchSetting]);

  /** 保存**整对象**：后端整行落库，只带一项会把另一项打回默认。乐观 + 失败回滚。 */
  const save = useCallback(
    async (next: BrowserDockSetting) => {
      if (saving) return;
      setSaving(true);
      const previous = setting;
      setSetting(next);
      try {
        const saved = await saveBrowserDockSetting(next);
        setSetting(saved);
        setWidthDraft(null);
        message.success(t("settingsUi.browserDock.saved"));
      } catch (err) {
        setSetting(previous);
        message.error(err instanceof Error ? err.message : t("settingsUi.browserDock.saveFailed"));
      } finally {
        setSaving(false);
      }
    },
    [message, saving, setting],
  );

  /**
   * 提交宽度：入参是**输入框里的原始文本**（不是 antd 归一后的数字）。
   *
   * 为什么要原始文本：antd 的 InputNumber 在失焦时会把越界值夹进 min/max（打 2000 会变成
   * 1600 再回调 `onChange`）。读夹取后的值等于替用户改了宽度，还会把 1600 默默存下去。
   * 输入框原生的 `onBlur` / `onPressEnter` 早于 antd 的归一动作，能拿到 "2000" 本身。
   *
   * 越界、非整数与空值一律**不提交**，退回已保存的值并说明范围——不夹取、不静默改数字。
   */
  const commitWidth = (rawText: string) => {
    const text = rawText.trim();
    const parsed = Number(text);
    if (text === "" || !Number.isFinite(parsed)) {
      setWidthDraft(null);
      return;
    }
    if (!Number.isInteger(parsed) || parsed < WIDTH_MIN || parsed > WIDTH_MAX) {
      setWidthDraft(null);
      message.warning(t("settingsUi.browserDock.widthRange", { min: WIDTH_MIN, max: WIDTH_MAX }));
      return;
    }
    if (parsed === setting.width) {
      setWidthDraft(null);
      return;
    }
    void save({ ...setting, width: parsed });
  };

  /** 「立即对齐」：后端把已在运行的浏览器窗口挪过来；失败原因原样展示，不静默。 */
  const align = async () => {
    if (aligning) return;
    setAligning(true);
    try {
      await dockBrowser();
      message.success(t("settingsUi.browserDock.aligned"));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      message.error(t("settingsUi.browserDock.alignFailed", { reason }));
    } finally {
      setAligning(false);
    }
  };

  // I-10：恢复默认后重取（后端删掉那一行，回来的是「开 / 720」）。
  useSettingsResetListener(() => {
    void (async () => {
      const current = await fetchSetting();
      if (current === null) return;
      setWidthDraft(null);
      setSetting(current);
    })();
  });

  return (
    <Card
      title={
        <Flex align="center" gap={8}>
          <span>{t("settingsUi.browserDock.title")}</span>
          <SettingsResetButton keys={DOCK_RESET_KEYS} />
        </Flex>
      }
      className="settings-card"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {t("settingsUi.browserDock.intro")}
      </Typography.Paragraph>
      <LoadingBlock spinning={loading}>
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          <Flex align="center" gap={8}>
            <Switch
              checked={setting.enabled}
              loading={saving}
              disabled={saving}
              checkedChildren={t("settingsUi.switch.on")}
              unCheckedChildren={t("settingsUi.switch.off")}
              aria-label={t("settingsUi.browserDock.enableAria")}
              onChange={(checked) => void save({ ...setting, enabled: checked })}
            />
            <Typography.Text strong>{t("settingsUi.browserDock.enableAria")}</Typography.Text>
          </Flex>
          <div>
            <Typography.Text type="secondary">
              {t("settingsUi.browserDock.widthLabel")}
            </Typography.Text>
            <div style={{ marginTop: 4 }}>
              <InputNumber
                min={WIDTH_MIN}
                max={WIDTH_MAX}
                step={WIDTH_STEP}
                precision={0}
                value={widthDraft ?? setting.width}
                // 贴靠关掉时宽度没有意义：禁用而不是隐藏，用户仍看得到自己原来的值。
                disabled={!setting.enabled || saving}
                aria-label={t("settingsUi.browserDock.widthLabel")}
                onChange={(value) => setWidthDraft(typeof value === "number" ? value : null)}
                onBlur={(event) => commitWidth(event.target.value)}
                onPressEnter={(event) => commitWidth(event.currentTarget.value)}
              />
            </div>
          </div>
          <Divider style={{ margin: "4px 0" }} />
          <div>
            <Button
              icon={<AimOutlined />}
              loading={aligning}
              // 图标自带 aria-label（"aim"），不盖住按钮名的话读屏会念成「aim 立即对齐」。
              aria-label={t("settingsUi.browserDock.align")}
              onClick={() => void align()}
            >
              {t("settingsUi.browserDock.align")}
            </Button>
            <Typography.Paragraph type="secondary" style={{ margin: "6px 0 0" }}>
              {t("settingsUi.browserDock.hint")}
            </Typography.Paragraph>
          </div>
        </Space>
      </LoadingBlock>
    </Card>
  );
}
