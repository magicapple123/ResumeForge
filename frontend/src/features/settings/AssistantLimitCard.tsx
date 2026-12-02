// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「求职助手 · 运行上限与上下文压缩」卡（需求 #5 + #10）。
 *
 * 两块内容共用**一个保存按钮**：
 * 1. 运行上限：一次回复最多几轮工具调用、整条回复最多跑多少秒。默认 30 轮 / 1800 秒。
 * 2. 上下文压缩：摘要模型（可留空 = 跟随当前对话模型）+ 遮蔽 / 摘要两个百分比阈值。
 *
 * 为什么合并成一次提交：两类参数都是**全局**的，误触一次就影响所有人的下一轮对话；
 * 用户改完通常要"立刻跑一次验证"，一次点击落库两项，比两次点击更容易说清"什么时候生效"。
 * 两个接口各自整对象 PUT（后端契约不变），前端只在某项真的改过时才发那一次请求。
 *
 * 为什么前端先校验阈值：后端对越界与"遮蔽 ≥ 摘要"返回 422，但让用户填完再吃一个错误弹窗
 * 体验很差。前端用与后端**同一口径**（1–99 且摘要 > 遮蔽）直接禁用保存并给 inline 提示，
 * 同时不做静默夹取——夹取会悄悄改掉用户填的数字。
 */
import { App, Button, Card, Flex, Input, InputNumber } from "antd";
import { useCallback, useEffect, useState } from "react";
import LoadingBlock from "../../components/common/LoadingBlock";
import {
  getAssistantCompactionSetting,
  getAssistantLimitSetting,
  saveAssistantCompactionSetting,
  saveAssistantLimitSetting,
} from "../../api/settings";
import {
  getAssistantSearchLimit,
  saveAssistantSearchLimit,
} from "../../api/settingsAssistantSearch";
import type { AssistantSearchLimitSetting } from "../../types/assistantSearch";
import type { AssistantCompactionSetting, AssistantLimitSetting } from "../../types";
import SettingsResetButton from "./SettingsResetButton";
import { useSettingsResetListener } from "./useSettingsResetListener";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

// 与后端 schema 的 ge/le 逐项一致：前端先挡一层，用户不必等一次 422 才知道越界。
const ROUNDS_MIN = 1;
const ROUNDS_MAX = 100;
const BUDGET_MIN = 1;
const BUDGET_MAX = 86400;
// 联网搜索额度：与后端 `AssistantSearchLimitSetting`（ge=1/le=50）逐项一致。
const SEARCH_MIN = 1;
const SEARCH_MAX = 50;
// 压缩阈值是"窗口占用百分比"，后端同样限定 1–99（0% 会每次请求都压缩，100% 永远不触发）。
const PERCENT_MIN = 1;
const PERCENT_MAX = 99;

/** 后端缺省值（`services/assistant/assistant_compaction.py` 的常量）：读失败时占位用。 */
const COMPACTION_DEFAULTS: AssistantCompactionSetting = {
  model: "",
  mask_percent: 60,
  summary_percent: 75,
};

const LIMIT_DEFAULTS: AssistantLimitSetting = {
  max_tool_rounds: 30,
  stream_budget_seconds: 1800,
};

/** 后端缺省值（`assistant_limits.DEFAULT_MAX_WEB_SEARCHES`）；读失败时占位用。 */
const SEARCH_DEFAULTS: AssistantSearchLimitSetting = { max_web_searches: 5 };

/**
 * I-10：这张卡能恢复默认的键。
 *
 * 卡片级入口要**精确到本卡**：`assistant` 这个后端作用域还包含权限档位、记忆开关、
 * 任务卡开关（各自在别的卡上），按 scope 一起重置会把用户没在看的三张卡也打回默认。
 * 压缩三项（摘要模型与两个阈值）是「模型」卡的调参，同样在这里一起复位。
 */
const LIMIT_RESET_KEYS = [
  "assistant_max_tool_rounds",
  "assistant_stream_budget_seconds",
  "assistant_max_web_searches",
  "assistant_tool_result_max_chars",
  "assistant_compaction_model",
  "assistant_compaction_mask_percent",
  "assistant_compaction_summary_percent",
];

export default function AssistantLimitCard() {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();
  const { message } = App.useApp();
  const [rounds, setRounds] = useState(LIMIT_DEFAULTS.max_tool_rounds);
  const [budget, setBudget] = useState(LIMIT_DEFAULTS.stream_budget_seconds);
  const [savedLimits, setSavedLimits] = useState<AssistantLimitSetting>(LIMIT_DEFAULTS);
  // 联网搜索额度单独一条设置（独立接口）：与上面两项并行读写，互不覆盖。
  const [searches, setSearches] = useState(SEARCH_DEFAULTS.max_web_searches);
  const [savedSearches, setSavedSearches] = useState(SEARCH_DEFAULTS);
  const [model, setModel] = useState(COMPACTION_DEFAULTS.model);
  const [maskPercent, setMaskPercent] = useState(COMPACTION_DEFAULTS.mask_percent);
  const [summaryPercent, setSummaryPercent] = useState(COMPACTION_DEFAULTS.summary_percent);
  const [savedCompaction, setSavedCompaction] =
    useState<AssistantCompactionSetting>(COMPACTION_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 挂载加载与「恢复默认」后重取共用这一份：两组设置**各自** try——压缩接口读失败不该把
  // 上限一起打回默认值（反之亦然）。
  const load = useCallback(async () => {
    try {
      const current = await getAssistantLimitSetting();
      setRounds(current.max_tool_rounds);
      setBudget(current.stream_budget_seconds);
      setSavedLimits({
        max_tool_rounds: current.max_tool_rounds,
        stream_budget_seconds: current.stream_budget_seconds,
      });
    } catch {
      // 读不到就保持默认展示：上限卡只是"可调项"，读失败不该让整页报错。
    }
    try {
      const compaction = await getAssistantCompactionSetting();
      setModel(compaction.model);
      setMaskPercent(compaction.mask_percent);
      setSummaryPercent(compaction.summary_percent);
      setSavedCompaction(compaction);
    } catch {
      // 同上：压缩设置读失败只影响这一块，保持默认值让用户仍可改。
    }
    try {
      const search = await getAssistantSearchLimit();
      setSearches(search.max_web_searches);
      setSavedSearches(search);
    } catch {
      // 同上：搜索额度读失败保持默认 5 次，用户仍可改并保存。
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

  // I-10：恢复默认后重取两组值——`saved*` 一起刷新，"未保存改动"提示才会消失。
  useSettingsResetListener(() => void load());

  // 空白模型不是"脏"改动：保存时 trim，比较也用 trim 后的一致口径。
  const trimmedModel = model.trim();
  const limitsDirty =
    rounds !== savedLimits.max_tool_rounds || budget !== savedLimits.stream_budget_seconds;
  const compactionDirty =
    trimmedModel !== savedCompaction.model ||
    maskPercent !== savedCompaction.mask_percent ||
    summaryPercent !== savedCompaction.summary_percent;
  const searchDirty = searches !== savedSearches.max_web_searches;
  const dirty = limitsDirty || compactionDirty || searchDirty;

  // 与后端同口径的两条前端校验：范围 + 顺序。范围提示挂在**越界那个字段**下方，
  // 顺序提示挂在摘要字段下方——错误出现在用户要改的那一格旁边，而不是按钮上方。
  const maskOutOfRange = maskPercent < PERCENT_MIN || maskPercent > PERCENT_MAX;
  const summaryOutOfRange = summaryPercent < PERCENT_MIN || summaryPercent > PERCENT_MAX;
  const percentsInRange = !maskOutOfRange && !summaryOutOfRange;
  const percentsOrdered = summaryPercent > maskPercent;
  const thresholdsValid = percentsInRange && percentsOrdered;
  // 搜索额度越界：后端会 422，前端先挡一层并在该字段下方说明范围（不做静默夹取）。
  const searchOutOfRange = searches < SEARCH_MIN || searches > SEARCH_MAX;
  const canSave = dirty && thresholdsValid && !searchOutOfRange;

  const onSave = async () => {
    if (saving || !canSave) return;
    setSaving(true);
    try {
      // 只有真的改过的那一组才发请求：没改还 PUT 一次会白白重写一遍全局设置。
      if (limitsDirty) {
        const current = await saveAssistantLimitSetting({
          max_tool_rounds: rounds,
          stream_budget_seconds: budget,
        });
        // 以后端回传为准：整对象落库，本地不必猜。
        setRounds(current.max_tool_rounds);
        setBudget(current.stream_budget_seconds);
        setSavedLimits({
          max_tool_rounds: current.max_tool_rounds,
          stream_budget_seconds: current.stream_budget_seconds,
        });
      }
      if (compactionDirty) {
        const current = await saveAssistantCompactionSetting({
          model: trimmedModel,
          mask_percent: maskPercent,
          summary_percent: summaryPercent,
        });
        setModel(current.model);
        setMaskPercent(current.mask_percent);
        setSummaryPercent(current.summary_percent);
        setSavedCompaction(current);
      }
      if (searchDirty) {
        // 越界不夹取：用户填 80 就发 80，由后端 422 说清范围（本地已先挡住保存）。
        const current = await saveAssistantSearchLimit({ max_web_searches: searches });
        setSearches(current.max_web_searches);
        setSavedSearches(current);
      }
      message.success(t("assistantLimits.settings.saved"));
    } catch (err) {
      // 失败必须说出口：静默丢一次保存等于用户以为改好了，实际没改。
      message.error(err instanceof Error ? err.message : t("assistantLimits.settings.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  // InputNumber 清空时给 null：不能把 null 写进 number 状态。
  const asNumber = (value: number | null, fallback: number) =>
    typeof value === "number" ? value : fallback;

  return (
    <Card
      title={
        <Flex align="center" gap={8}>
          <span>{t("assistantLimits.settings.title")}</span>
          {/* I-10：卡片级恢复默认（轮数 / 时长 / 压缩三项回到出厂值）。 */}
          <SettingsResetButton keys={LIMIT_RESET_KEYS} />
        </Flex>
      }
      className="settings-card"
    >
      <LoadingBlock spinning={loading}>
        <div className="assistant-limits-sections">
          <section className="assistant-limits-section">
            <h3 className="assistant-limits-section-title">
              {t("assistantLimits.settings.section.limits")}
            </h3>
            <div className="assistant-limits-rows">
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-limit-rounds">
                  {t("assistantLimits.settings.rounds.label")}
                </label>
                <div className="assistant-limits-field">
                  <InputNumber
                    id="assistant-limit-rounds"
                    className="assistant-limits-number is-rounds"
                    min={ROUNDS_MIN}
                    max={ROUNDS_MAX}
                    step={1}
                    precision={0}
                    value={rounds}
                    disabled={saving}
                    suffix={t("assistantLimits.settings.rounds.unit")}
                    aria-label={t("assistantLimits.settings.rounds.label")}
                    onChange={(value) => setRounds(asNumber(value, rounds))}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.rounds.hint")}
                  </p>
                </div>
              </div>
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-limit-budget">
                  {t("assistantLimits.settings.budget.label")}
                </label>
                <div className="assistant-limits-field">
                  <InputNumber
                    id="assistant-limit-budget"
                    className="assistant-limits-number is-budget"
                    min={BUDGET_MIN}
                    max={BUDGET_MAX}
                    step={60}
                    precision={0}
                    value={budget}
                    disabled={saving}
                    suffix={t("assistantLimits.settings.budget.unit")}
                    aria-label={t("assistantLimits.settings.budget.label")}
                    onChange={(value) => setBudget(asNumber(value, budget))}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.budget.hint")}
                  </p>
                </div>
              </div>
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-limit-searches">
                  {t("assistantLimits.settings.search.label")}
                </label>
                <div className="assistant-limits-field">
                  <InputNumber
                    id="assistant-limit-searches"
                    className="assistant-limits-number is-searches"
                    min={SEARCH_MIN}
                    max={SEARCH_MAX}
                    step={1}
                    precision={0}
                    value={searches}
                    disabled={saving}
                    suffix={t("assistantLimits.settings.search.unit")}
                    aria-label={t("assistantLimits.settings.search.label")}
                    onChange={(value) => setSearches(asNumber(value, searches))}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.search.hint")}
                  </p>
                  {searchOutOfRange && (
                    <p className="assistant-limits-error" role="alert">
                      {t("assistantLimits.settings.search.rangeHint", {
                        min: SEARCH_MIN,
                        max: SEARCH_MAX,
                      })}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="assistant-limits-section">
            <h3 className="assistant-limits-section-title">
              {t("assistantLimits.settings.compaction.title")}
            </h3>
            <div className="assistant-limits-rows">
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-compaction-model">
                  {t("assistantLimits.settings.compaction.model.label")}
                </label>
                <div className="assistant-limits-field">
                  <Input
                    id="assistant-compaction-model"
                    className="assistant-limits-text"
                    value={model}
                    disabled={saving}
                    placeholder={t("assistantLimits.settings.compaction.model.placeholder")}
                    aria-label={t("assistantLimits.settings.compaction.model.label")}
                    onChange={(event) => setModel(event.target.value)}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.compaction.model.hint")}
                  </p>
                </div>
              </div>
            </div>
            {/* 两个阈值是一对：同组相邻，错误就近挂在各自字段下方。 */}
            <div className="assistant-limits-rows is-tight" style={{ marginTop: 16 }}>
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-compaction-mask">
                  {t("assistantLimits.settings.compaction.mask.label")}
                </label>
                <div className="assistant-limits-field">
                  <InputNumber
                    id="assistant-compaction-mask"
                    className="assistant-limits-number is-percent"
                    min={PERCENT_MIN}
                    max={PERCENT_MAX}
                    step={1}
                    precision={0}
                    value={maskPercent}
                    disabled={saving}
                    suffix={t("assistantLimits.settings.compaction.mask.unit")}
                    aria-label={t("assistantLimits.settings.compaction.mask.label")}
                    onChange={(value) => setMaskPercent(asNumber(value, maskPercent))}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.compaction.mask.hint")}
                  </p>
                  {maskOutOfRange && (
                    <p className="assistant-limits-error" role="alert">
                      {t("assistantLimits.settings.compaction.rangeHint", {
                        min: PERCENT_MIN,
                        max: PERCENT_MAX,
                      })}
                    </p>
                  )}
                </div>
              </div>
              <div className="assistant-limits-row">
                <label className="assistant-limits-label" htmlFor="assistant-compaction-summary">
                  {t("assistantLimits.settings.compaction.summary.label")}
                </label>
                <div className="assistant-limits-field">
                  <InputNumber
                    id="assistant-compaction-summary"
                    className="assistant-limits-number is-percent"
                    min={PERCENT_MIN}
                    max={PERCENT_MAX}
                    step={1}
                    precision={0}
                    value={summaryPercent}
                    disabled={saving}
                    suffix={t("assistantLimits.settings.compaction.summary.unit")}
                    aria-label={t("assistantLimits.settings.compaction.summary.label")}
                    onChange={(value) => setSummaryPercent(asNumber(value, summaryPercent))}
                  />
                  <p className="assistant-limits-hint">
                    {t("assistantLimits.settings.compaction.summary.hint")}
                  </p>
                  {summaryOutOfRange && (
                    <p className="assistant-limits-error" role="alert">
                      {t("assistantLimits.settings.compaction.rangeHint", {
                        min: PERCENT_MIN,
                        max: PERCENT_MAX,
                      })}
                    </p>
                  )}
                  {percentsInRange && !percentsOrdered && (
                    <p className="assistant-limits-error" role="alert">
                      {t("assistantLimits.settings.compaction.orderHint", {
                        mask: maskPercent,
                        summary: summaryPercent,
                      })}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
        <div className="assistant-limits-footer">
          {dirty ? (
            <span className="assistant-limits-dirty">{t("assistantLimits.settings.dirty")}</span>
          ) : null}
          <Button type="primary" loading={saving} disabled={!canSave} onClick={() => void onSave()}>
            {t("assistantLimits.settings.save")}
          </Button>
        </div>
      </LoadingBlock>
    </Card>
  );
}
