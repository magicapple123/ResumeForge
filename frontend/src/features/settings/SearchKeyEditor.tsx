// SPDX-License-Identifier: Apache-2.0
/**
 * 一把搜索 Key 的摘要行 + 配置弹层（条目 02）。
 *
 * 卡片只回答「配没配、能不能用」，输入框、空串规则与掩码说明全在 Popover 里：
 * 三把 Key 各写一套就地输入，会让来源卡看起来像三张叠起来的小表单，也把卡片撑高。
 *
 * 测试只对 DeepSeek 开放：后端只有它提供零计费的鉴权探针（`/v1/models`），
 * Tavily / Jina 没有探针，放一个必然失败的按钮没有意义。
 */
import { Button, Input, Popover, Space, Tag, Typography } from "antd";
import { useState } from "react";
import { testSearchKey } from "../../api/settings";
import type { MessageKey } from "../../i18n";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { SearchConfig } from "../../types";
import SettingsField from "./SettingsField";

type KeySource = "deepseek" | "tavily" | "jina";
type KeyField = "deepseek_api_key" | "tavily_api_key" | "jina_api_key";

interface KeyMeta {
  field: KeyField;
  labelKey: MessageKey;
  ariaKey: MessageKey;
  placeholderKey: MessageKey;
  ruleKey: MessageKey;
  testable?: boolean;
}

const KEY_META: Record<KeySource, KeyMeta> = {
  deepseek: {
    field: "deepseek_api_key",
    labelKey: "searchCard.source.deepseek",
    ariaKey: "searchCard.deepseek.keyAria",
    placeholderKey: "searchCard.deepseek.keyPlaceholder",
    ruleKey: "searchCard.deepseek.keyRule",
    testable: true,
  },
  tavily: {
    field: "tavily_api_key",
    labelKey: "searchCard.source.tavily",
    ariaKey: "searchCard.tavily.keyAria",
    placeholderKey: "searchCard.tavily.keyPlaceholder",
    ruleKey: "searchCard.tavily.keyRule",
  },
  jina: {
    field: "jina_api_key",
    labelKey: "searchCard.source.jina",
    ariaKey: "searchCard.jina.keyAria",
    placeholderKey: "searchCard.jina.keyPlaceholder",
    ruleKey: "searchCard.jina.keyRule",
  },
};

/** 服务端掩码字面量：测试时要测已保存的那把，而不是把星号当 Key 发出去。 */
const API_KEY_MASK_PREFIX = "********";

type TestState = { status: "idle" | "running" | "ok" | "error"; message: string };

/** 测试失败原因 → 字段级说明（`reason` 是后端的稳定协议值）。 */
const TEST_FAILURE_KEYS: Record<string, MessageKey> = {
  missing_key: "searchCard.deepseek.fail.missingKey",
  unauthorized: "searchCard.deepseek.fail.unauthorized",
  insufficient_balance: "searchCard.deepseek.fail.balance",
  rate_limited: "searchCard.deepseek.fail.rateLimited",
  network: "searchCard.deepseek.fail.network",
  parse: "searchCard.deepseek.fail.parse",
};

export default function SearchKeyEditor({
  source,
  config,
  onChange,
}: {
  source: KeySource;
  config: SearchConfig;
  onChange: (changes: Partial<SearchConfig>) => void;
}) {
  useLocale();
  const meta = KEY_META[source];
  const [open, setOpen] = useState(false);
  const [testState, setTestState] = useState<TestState>({ status: "idle", message: "" });
  const value = config[meta.field] ?? "";
  const configured = value.trim().length > 0;

  const update = (next: string) => onChange({ [meta.field]: next } as Partial<SearchConfig>);

  const runTest = async () => {
    setTestState({ status: "running", message: t("searchCard.deepseek.testing") });
    const typed = value.trim();
    // 掩码 = "用已保存的那把"：把 `********` 当 Key 发出去必然 401。
    const key = typed.startsWith(API_KEY_MASK_PREFIX) ? "" : typed;
    try {
      const result = await testSearchKey(key);
      if (result.ok) {
        setTestState({
          status: "ok",
          message: t("searchCard.deepseek.testOk", { ms: result.latency_ms ?? 0 }),
        });
        return;
      }
      const reasonKey = TEST_FAILURE_KEYS[result.reason];
      setTestState({
        status: "error",
        message: t("searchCard.deepseek.testFailed", {
          name: t(meta.labelKey),
          reason: reasonKey ? t(reasonKey) : result.message || t("searchCard.deepseek.testUnknown"),
        }),
      });
    } catch (err) {
      setTestState({
        status: "error",
        message: t("searchCard.deepseek.testFailed", {
          name: t(meta.labelKey),
          reason: err instanceof Error ? err.message : t("searchCard.saveFailed"),
        }),
      });
    }
  };

  const testing = testState.status === "running";
  const editor = (
    <div style={{ width: 280 }}>
      <SettingsField
        label={t(meta.labelKey)}
        hint={
          <>
            {t(meta.ruleKey)}
            <br />
            {t("searchCard.key.mask")}
          </>
        }
        action={
          meta.testable && !configured ? (
            <Button
              size="small"
              aria-label={t("searchCard.key.test")}
              onClick={() => void runTest()}
              loading={testing}
            >
              {t("searchCard.key.test")}
            </Button>
          ) : undefined
        }
      >
        <Input.Password
          aria-label={t(meta.ariaKey)}
          value={value}
          onChange={(event) => update(event.target.value)}
          placeholder={t(meta.placeholderKey)}
          allowClear
          autoComplete="off"
        />
      </SettingsField>
    </div>
  );

  return (
    <div>
      <Space wrap size={8}>
        <Tag color={configured ? "success" : undefined} variant="filled">
          {t(configured ? "searchCard.key.configured" : "searchCard.key.notConfigured")}
        </Tag>
        <Popover
          content={editor}
          trigger="click"
          placement="bottomLeft"
          open={open}
          onOpenChange={setOpen}
        >
          <Button
            size="small"
            aria-label={t(configured ? "searchCard.key.change" : "searchCard.key.configure")}
            onClick={() => setOpen(true)}
          >
            {t(configured ? "searchCard.key.change" : "searchCard.key.configure")}
          </Button>
        </Popover>
        {meta.testable && configured ? (
          <Button
            size="small"
            aria-label={t("searchCard.key.test")}
            onClick={() => void runTest()}
            loading={testing}
          >
            {t("searchCard.key.test")}
          </Button>
        ) : null}
      </Space>
      {testState.status === "ok" || testState.status === "error" ? (
        <Typography.Text
          className="search-key-test-result"
          type={testState.status === "ok" ? "success" : "danger"}
          style={{ display: "block", fontSize: 12, marginTop: 4 }}
        >
          {testState.message}
        </Typography.Text>
      ) : null}
    </div>
  );
}
