// SPDX-License-Identifier: Apache-2.0
/**
 * Q10「登录保持」卡片：嵌在投递台的「登录状态」抽屉里。
 *
 * 三条产品红线（都体现在文案与按钮语义里）：
 * 1. **不承诺"一定续期"**：BOSS 的令牌由服务端决定，自动保活是尽力而为；遇到
 *    `login_required` / `captcha` / `unknown` 时引导用户手动重新登录，不假装成功。
 * 2. **只有「打开 BOSS 登录」会显示窗口**：自动保活与「立即保存/立即保活」都由后端
 *    后台拉起（屏外 + 最小化），不抢焦点；打开后完成即关（用户自己开的不会被关）。
 * 3. **不展示任何 Cookie / token 值**：只显示"约剩几天"，且区分实时读取与历史记录。
 *
 * 不做定时轮询：动作结束后刷新一次，另有「刷新状态」按钮。
 */
import { App, Button, Card, Select, Space, Switch, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { startBrowser } from "../../api/apply";
import {
  getLoginKeepalive,
  runLoginKeepalive,
  saveLoginCookies,
  updateLoginKeepalive,
  type KeepaliveDays,
  type KeepaliveResult,
  type LoginKeepaliveState,
  type LoginKeepaliveUpdate,
} from "../../api/loginKeepalive";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { isoTimeText } from "./loginStatusLabels";

const DAY_OPTIONS = [30, 90, 365] as const;
const HISTORY_SHOWN = 10;

const RESULT_KEY = {
  "": "applyUi.loginStatus.keepalive.result.none",
  ok: "applyUi.loginStatus.keepalive.result.ok",
  login_required: "applyUi.loginStatus.keepalive.result.login_required",
  captcha: "applyUi.loginStatus.keepalive.result.captcha",
  error: "applyUi.loginStatus.keepalive.result.error",
  unknown: "applyUi.loginStatus.keepalive.result.unknown",
} as const;

const RESULT_COLOR: Record<KeepaliveResult, string> = {
  "": "default",
  ok: "success",
  login_required: "warning",
  captcha: "gold",
  error: "error",
  // 判不出：灰色，与成功（绿）/失效（橙）/验证码（金）/失败（红）视觉上区分开。
  unknown: "default",
};

/** 后端错误统一已是中文可展示文案（`ApiError.message`）；其它异常给一句兜底。 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 非成功结果带上后端脱敏原因；旧记录/未记录原因时保留兜底文案（ISSUE-007 B）。 */
function withReason(base: string, reason: string): string {
  const trimmed = reason.trim();
  return trimmed ? `${base}: ${trimmed}` : base;
}

export default function LoginKeepaliveCard() {
  useLocale();
  const { message } = App.useApp();
  const [data, setData] = useState<LoginKeepaliveState | null>(null);
  const [loading, setLoading] = useState(true);
  /** 正在跑的动作：`cookie` / `days` / `boss` / `auto` / `save` / `run` / `open` / `refresh`。 */
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        setData(await getLoginKeepalive());
      } catch (error) {
        if (!silent) message.error(errorText(error));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [message],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const update = async (payload: LoginKeepaliveUpdate, key: string) => {
    setBusy(key);
    try {
      setData(await updateLoginKeepalive(payload));
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const saveCookies = async () => {
    setBusy("save");
    try {
      const result = await saveLoginCookies();
      setData(result.state);
      message.success(
        result.promoted > 0
          ? t("applyUi.loginStatus.keepalive.saved", { promoted: result.promoted })
          : t("applyUi.loginStatus.keepalive.savedNone"),
      );
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const runNow = async () => {
    setBusy("run");
    try {
      const next = await runLoginKeepalive();
      setData(next);
      const result = next.boss.last_result;
      const days = next.boss.credential.days_left;
      const reason = next.boss.last_reason;
      if (result === "ok") {
        message.success(
          days === null
            ? t("applyUi.loginStatus.keepalive.runOk")
            : t("applyUi.loginStatus.keepalive.runOkDays", { days }),
        );
      } else if (result === "login_required") {
        message.warning(withReason(t("applyUi.loginStatus.keepalive.runLoginRequired"), reason));
      } else if (result === "captcha") {
        message.warning(withReason(t("applyUi.loginStatus.keepalive.runCaptcha"), reason));
      } else if (result === "unknown") {
        message.warning(withReason(t("applyUi.loginStatus.keepalive.runUnknown"), reason));
      } else {
        message.error(withReason(t("applyUi.loginStatus.keepalive.runError"), reason));
      }
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const openBoss = async () => {
    setBusy("open");
    try {
      await startBrowser(true);
      message.info(t("applyUi.loginStatus.keepalive.opened"));
      await load(true);
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    setBusy("refresh");
    await load(true);
    setBusy(null);
  };

  if (loading && data === null) {
    return <LoadingBlock />;
  }
  if (data === null) {
    return null;
  }

  const { boss, cookie } = data;
  const credential = boss.credential;
  const disabled = busy !== null || undefined;

  const credentialText =
    credential.days_left === null
      ? t("applyUi.loginStatus.keepalive.credential.unknown")
      : credential.live
        ? t("applyUi.loginStatus.keepalive.credential.live", { days: credential.days_left })
        : t("applyUi.loginStatus.keepalive.credential.stale", {
            days: credential.days_left,
            time: isoTimeText(credential.as_of),
          });

  return (
    <Card
      size="small"
      title={t("applyUi.loginStatus.keepalive.title")}
      extra={
        <Button
          size="small"
          loading={busy === "refresh"}
          disabled={disabled}
          onClick={() => void refresh()}
        >
          {t("applyUi.loginStatus.keepalive.action.refresh")}
        </Button>
      }
      style={{ marginBottom: 12 }}
    >
      <Space orientation="vertical" size={10} style={{ width: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Switch
            size="small"
            checked={cookie.enabled}
            aria-label={t("applyUi.loginStatus.keepalive.cookie")}
            disabled={disabled}
            onChange={(checked) => void update({ cookie_enabled: checked }, "cookie")}
          />
          <Typography.Text>{t("applyUi.loginStatus.keepalive.cookie")}</Typography.Text>
          <Select<KeepaliveDays>
            size="small"
            style={{ width: 96 }}
            aria-label={t("applyUi.loginStatus.keepalive.cookie")}
            value={cookie.days as KeepaliveDays}
            disabled={!cookie.enabled || busy !== null || undefined}
            onChange={(days) => void update({ cookie_days: days }, "days")}
            options={DAY_OPTIONS.map((days) => ({
              value: days,
              label: t("applyUi.loginStatus.keepalive.daysOption", { days }),
            }))}
          />
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t("applyUi.loginStatus.keepalive.cookie.hint")}
        </Typography.Text>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Switch
            size="small"
            checked={boss.enabled}
            aria-label={t("applyUi.loginStatus.keepalive.boss")}
            disabled={disabled}
            onChange={(checked) => void update({ boss_enabled: checked }, "boss")}
          />
          <Typography.Text>{t("applyUi.loginStatus.keepalive.boss")}</Typography.Text>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Switch
            size="small"
            checked={boss.auto_launch}
            aria-label={t("applyUi.loginStatus.keepalive.autoLaunch")}
            disabled={!boss.enabled || busy !== null || undefined}
            onChange={(checked) => void update({ auto_launch: checked }, "auto")}
          />
          <Typography.Text>{t("applyUi.loginStatus.keepalive.autoLaunch")}</Typography.Text>
        </div>

        <div
          style={{
            background: "var(--rf-surface-alt)",
            borderRadius: 8,
            padding: "8px 10px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <Typography.Text style={{ fontSize: 12 }}>
            {boss.last_at
              ? t("applyUi.loginStatus.keepalive.lastAt", { time: isoTimeText(boss.last_at) })
              : t("applyUi.loginStatus.keepalive.never")}
            {boss.last_result ? (
              <Tag color={RESULT_COLOR[boss.last_result]} style={{ marginInlineStart: 8 }}>
                {t(RESULT_KEY[boss.last_result])}
              </Tag>
            ) : null}
          </Typography.Text>
          {boss.last_reason ? (
            <Typography.Text type="secondary" style={{ fontSize: 12, wordBreak: "break-word" }}>
              {boss.last_reason}
            </Typography.Text>
          ) : null}
          <Typography.Text style={{ fontSize: 12 }}>{credentialText}</Typography.Text>
          <Typography.Text style={{ fontSize: 12 }}>
            {boss.due
              ? t("applyUi.loginStatus.keepalive.due", { time: isoTimeText(boss.due) })
              : t("applyUi.loginStatus.keepalive.due.none")}
          </Typography.Text>
          <Typography.Text style={{ fontSize: 12 }}>
            {boss.browser_running
              ? t("applyUi.loginStatus.keepalive.browser.running")
              : t("applyUi.loginStatus.keepalive.browser.stopped")}
          </Typography.Text>
        </div>

        <Space wrap size={8}>
          <Button
            size="small"
            loading={busy === "save"}
            disabled={disabled}
            onClick={() => void saveCookies()}
          >
            {t("applyUi.loginStatus.keepalive.action.save")}
          </Button>
          <Button
            size="small"
            type="primary"
            loading={busy === "run"}
            disabled={disabled || !boss.enabled || undefined}
            onClick={() => void runNow()}
          >
            {t("applyUi.loginStatus.keepalive.action.run")}
          </Button>
          <Button
            size="small"
            loading={busy === "open"}
            disabled={disabled}
            onClick={() => void openBoss()}
          >
            {t("applyUi.loginStatus.keepalive.action.open")}
          </Button>
        </Space>

        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 0 }}>
          {t("applyUi.loginStatus.keepalive.note")}
        </Typography.Paragraph>

        <div>
          <Typography.Text strong style={{ fontSize: 12 }}>
            {t("applyUi.loginStatus.keepalive.history")}
          </Typography.Text>
          {data.history.length === 0 ? (
            <EmptyState inline description={t("applyUi.loginStatus.keepalive.history.empty")} />
          ) : (
            <div
              data-testid="keepalive-history"
              style={{ maxHeight: 180, overflowY: "auto", marginTop: 4 }}
            >
              {data.history.slice(0, HISTORY_SHOWN).map((item, index) => (
                <div
                  key={`${item.at}-${index}`}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: 2,
                    fontSize: 12,
                    padding: "2px 0",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Typography.Text style={{ fontSize: 12 }}>
                      {isoTimeText(item.at)}
                    </Typography.Text>
                    <Tag color={RESULT_COLOR[item.result]} style={{ marginInlineEnd: 0 }}>
                      {t(RESULT_KEY[item.result])}
                    </Tag>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {item.trigger === "auto"
                        ? t("applyUi.loginStatus.keepalive.trigger.auto")
                        : t("applyUi.loginStatus.keepalive.trigger.manual")}
                      {" · "}
                      {item.days_left === null
                        ? t("applyUi.loginStatus.keepalive.history.daysUnknown")
                        : t("applyUi.loginStatus.keepalive.history.days", { days: item.days_left })}
                    </Typography.Text>
                  </div>
                  {item.reason ? (
                    <Typography.Text
                      type="secondary"
                      style={{ fontSize: 12, wordBreak: "break-word" }}
                    >
                      {item.reason}
                    </Typography.Text>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Space>
    </Card>
  );
}
