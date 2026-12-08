// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「求职助手 · 数据范围」卡（#4）：10 个范围 + 3 个预设。
 *
 * 这是**数据出网边界**，不是界面过滤：关掉某个范围不会隐藏任何页面/按钮，只是助手
 * 读不到它（工具不下发、选中项不注入、总览里写明已关闭）。因此卡上必须同时写三件事：
 *
 * 1. 边界的性质（`intro` + `boundary` 两行，缺一行用户就会理解成"关掉就看不见了"）；
 * 2. 每个开关关掉后**具体失去什么能力**（`scope.*.loss`），不是只写"关闭"；
 * 3. 保存与生效时机（下一轮对话），以及"有未保存修改"这个状态。
 *
 * 预设与 10 个键的顺序都来自后端响应（`presets` / `scope_keys`）：前端不复制一份集合，
 * 否则后端改了范围而这里还按旧的渲染，界面就成了第二个真相。
 */
import { Alert, App, Button, Card, Checkbox, Flex, Segmented, Space, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { getAssistantDataScope, saveAssistantDataScope } from "../../api/settingsAssistantScope";
import type { AssistantDataScopeKey, AssistantDataScopeSetting } from "../../types";
import type { MessageKey } from "../../i18n";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import SettingsResetButton from "./SettingsResetButton";
import { useSettingsResetListener } from "./useSettingsResetListener";

/** I-10：这张卡能恢复默认的键（默认 = 全部开启）。 */
const SCOPE_RESET_KEYS = ["assistant_data_scopes"];

/** 读不到响应时的兜底顺序（与后端 `SCOPE_KEYS` 一致；只为让卡片不至于空白）。 */
const FALLBACK_SCOPE_KEYS: AssistantDataScopeKey[] = [
  "jobs",
  "applications",
  "outreach",
  "resumes",
  "external_resumes",
  "profile_claims",
  "materials",
  "knowledge",
  "interview",
  "mail",
];

const SCOPE_LABEL_KEYS: Record<AssistantDataScopeKey, MessageKey> = {
  jobs: "assistantScope.scope.jobs.label",
  applications: "assistantScope.scope.applications.label",
  outreach: "assistantScope.scope.outreach.label",
  resumes: "assistantScope.scope.resumes.label",
  external_resumes: "assistantScope.scope.external_resumes.label",
  profile_claims: "assistantScope.scope.profile_claims.label",
  materials: "assistantScope.scope.materials.label",
  knowledge: "assistantScope.scope.knowledge.label",
  interview: "assistantScope.scope.interview.label",
  mail: "assistantScope.scope.mail.label",
};

const SCOPE_LOSS_KEYS: Record<AssistantDataScopeKey, MessageKey> = {
  jobs: "assistantScope.scope.jobs.loss",
  applications: "assistantScope.scope.applications.loss",
  outreach: "assistantScope.scope.outreach.loss",
  resumes: "assistantScope.scope.resumes.loss",
  external_resumes: "assistantScope.scope.external_resumes.loss",
  profile_claims: "assistantScope.scope.profile_claims.loss",
  materials: "assistantScope.scope.materials.loss",
  knowledge: "assistantScope.scope.knowledge.loss",
  interview: "assistantScope.scope.interview.loss",
  mail: "assistantScope.scope.mail.loss",
};

/** 顺序无关的集合比较：勾选顺序不同不算"改过"。 */
function sameSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const pool = new Set(left);
  return right.every((item) => pool.has(item));
}

/** 范围名与"关掉后失去什么"：后端若先加了新键，这里退回显示键名而不是崩掉整张卡。 */
function labelOf(key: AssistantDataScopeKey): string {
  const messageKey = SCOPE_LABEL_KEYS[key] as MessageKey | undefined;
  return messageKey === undefined ? key : t(messageKey);
}

function lossOf(key: AssistantDataScopeKey): string {
  const messageKey = SCOPE_LOSS_KEYS[key] as MessageKey | undefined;
  return messageKey === undefined ? "" : t(messageKey);
}

export default function AssistantDataScopeCard() {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();
  const { message } = App.useApp();
  const [data, setData] = useState<AssistantDataScopeSetting | null>(null);
  const [enabled, setEnabled] = useState<AssistantDataScopeKey[]>(FALLBACK_SCOPE_KEYS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  /** 纯取数（不含 loading 收尾）：挂载与「恢复默认」后走同一份实现。 */
  const load = useCallback(async () => {
    try {
      const saved = await getAssistantDataScope();
      setData(saved);
      setEnabled(saved.scopes);
    } catch {
      // 读不到按「全部开启」显示：这一页是"缩小可见面"，把没关的显示成关了
      // 会让用户以为自己已经关过，反而更危险。
      setData(null);
      setEnabled(FALLBACK_SCOPE_KEYS);
      message.error(t("assistantScope.settings.loadFailed"));
    }
  }, [message]);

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

  useSettingsResetListener(() => {
    void load();
  });

  const savedScopes: AssistantDataScopeKey[] = data?.scopes ?? FALLBACK_SCOPE_KEYS;
  const dirty = !sameSet(savedScopes, enabled);
  const scopeKeys = data?.scope_keys ?? FALLBACK_SCOPE_KEYS;
  const total = scopeKeys.length;

  // 当前勾选匹配哪个预设（都不匹配 = 空串，界面显示「自定义」）：预设只改勾选，
  // 不直接落库。用空串而不是字面量 "custom"：这个值会进 Segmented 的选项（输出位置），
  // 中文棘轮守卫会把它当"疑似产品文案"；真正的文案只该来自语言包。
  const matchedPreset = (() => {
    for (const preset of data?.presets ?? []) {
      if (sameSet(preset.scopes, enabled)) return preset.key;
    }
    return "";
  })();

  const presetLabel = (key: string): string => {
    if (key === "") return t("assistantScope.preset.custom");
    if (key === "all") return t("assistantScope.preset.all");
    if (key === "job_loop") return t("assistantScope.preset.job_loop");
    if (key === "minimal") return t("assistantScope.preset.minimal");
    return t("assistantScope.preset.custom");
  };

  const presetHint = (key: string): string => {
    if (key === "all") return t("assistantScope.preset.all.hint");
    if (key === "job_loop") return t("assistantScope.preset.job_loop.hint");
    if (key === "minimal") return t("assistantScope.preset.minimal.hint");
    return "";
  };

  const applyPreset = (key: string) => {
    const preset = (data?.presets ?? []).find((item) => item.key === key);
    if (preset) setEnabled(preset.scopes);
  };

  const toggle = (key: AssistantDataScopeKey, checked: boolean) => {
    setEnabled((prev) =>
      checked ? [...prev.filter((item) => item !== key), key] : prev.filter((item) => item !== key),
    );
  };

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await saveAssistantDataScope({ scopes: enabled });
      setData(saved);
      setEnabled(saved.scopes);
      message.success(t("assistantScope.settings.saved"));
    } catch (err) {
      message.error(
        t("assistantScope.settings.saveFailed", {
          message: err instanceof Error ? err.message : "",
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title={
        <Flex align="center" gap={8}>
          <span>{t("assistantScope.settings.title")}</span>
          {/* I-10：卡片级恢复默认（回到升级后默认：9 个既有范围全开、邮件关闭）。 */}
          <SettingsResetButton keys={SCOPE_RESET_KEYS} />
        </Flex>
      }
      className="settings-card"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 4 }}>
        {t("assistantScope.settings.intro")}
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {t("assistantScope.settings.boundary")}
      </Typography.Paragraph>

      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <div>
          <Typography.Text strong style={{ display: "block", marginBottom: 6 }}>
            {t("assistantScope.settings.presets")}
          </Typography.Text>
          <Segmented
            aria-label={t("assistantScope.settings.presets")}
            value={matchedPreset}
            disabled={loading || saving}
            onChange={(value) => applyPreset(String(value))}
            options={[
              ...(data?.presets ?? []).map((preset) => ({
                label: presetLabel(preset.key),
                value: preset.key,
              })),
              { label: presetLabel(""), value: "" },
            ]}
          />
          <Typography.Text type="secondary" style={{ display: "block", marginTop: 6 }}>
            {matchedPreset === ""
              ? t("assistantScope.settings.state", { on: enabled.length, total })
              : presetHint(matchedPreset)}
          </Typography.Text>
        </div>

        <div role="group" aria-label={t("assistantScope.settings.aria")}>
          <Typography.Text strong style={{ display: "block", marginBottom: 6 }}>
            {t("assistantScope.settings.scopes")}
          </Typography.Text>
          <Space orientation="vertical" size={8} style={{ width: "100%" }}>
            {scopeKeys.map((key) => {
              const checked = enabled.includes(key);
              return (
                <Checkbox
                  key={key}
                  checked={checked}
                  disabled={loading || saving}
                  onChange={(event) => toggle(key, event.target.checked)}
                >
                  <span>
                    <Space size={6}>
                      <span>{labelOf(key)}</span>
                      <Tag color={checked ? "green" : "default"}>
                        {checked
                          ? t("assistantScope.settings.on")
                          : t("assistantScope.settings.off")}
                      </Tag>
                    </Space>
                    <Typography.Text
                      type="secondary"
                      style={{ display: "block", fontSize: 12, marginTop: 2 }}
                    >
                      {lossOf(key)}
                    </Typography.Text>
                  </span>
                </Checkbox>
              );
            })}
          </Space>
        </div>

        {enabled.length === 0 ? (
          <Alert type="warning" showIcon title={t("assistantScope.settings.emptyWarn")} />
        ) : null}

        <Flex align="center" gap={12} wrap>
          {/* aria-label 与可见文案一致：antd 会在两个汉字之间插空格，读屏/测试都不该
              依赖那半个空格。 */}
          <Button
            type="primary"
            loading={saving}
            disabled={!dirty || loading}
            aria-label={t("assistantScope.settings.save")}
            onClick={() => void submit()}
          >
            {t("assistantScope.settings.save")}
          </Button>
          <Button
            disabled={!dirty || saving}
            aria-label={t("assistantScope.settings.revert")}
            onClick={() => setEnabled(savedScopes)}
          >
            {t("assistantScope.settings.revert")}
          </Button>
          <Typography.Text type="secondary">
            {dirty
              ? t("assistantScope.settings.dirty")
              : t("assistantScope.settings.state", { on: enabled.length, total })}
          </Typography.Text>
        </Flex>
      </Space>
    </Card>
  );
}
