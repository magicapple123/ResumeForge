// SPDX-License-Identifier: Apache-2.0
/**
 * 悬停信息卡的数据层（台账 §35 的"预取 + 60s 缓存"守卫）。
 *
 * 这一组用例守的是**请求次数**，不是返回值：卡片看起来对、但每次悬停都重新打两个接口，
 * 是这条需求最容易出现的退化（也是用户能感觉到的卡顿）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStats } from "../../api/search";
import { getLLMConfig } from "../../api/settings";
import {
  ensureHeaderVitals,
  HEADER_VITALS_CACHE_TTL_MS,
  HEADER_VITALS_FAILURE_TTL_MS,
  HEADER_VITALS_FALLBACK_DELAY_MS,
  HEADER_VITALS_RETRY_DELAY_MS,
  peekHeaderVitals,
  prefetchHeaderVitals,
  resetHeaderVitalsCache,
} from "./headerVitals";

vi.mock("../../api/search", () => ({ getStats: vi.fn() }));
vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));

const getStatsMock = vi.mocked(getStats);
const getLLMConfigMock = vi.mocked(getLLMConfig);

/** 统计接口的最小形状：本模块只读这三个数。 */
const STATS = {
  resume_count: 12,
  job_count: 3,
  stalled_application_count: 2,
} as unknown as Awaited<ReturnType<typeof getStats>>;

const CONFIG = {
  provider: "deepseek",
  model: "deepseek-chat",
} as unknown as Awaited<ReturnType<typeof getLLMConfig>>;

beforeEach(() => {
  resetHeaderVitalsCache();
  getStatsMock.mockReset();
  getLLMConfigMock.mockReset();
  getStatsMock.mockResolvedValue(STATS);
  getLLMConfigMock.mockResolvedValue(CONFIG);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("headerVitals：预取与缓存", () => {
  it("60 秒内反复取数只发一轮请求", async () => {
    const first = await ensureHeaderVitals();
    expect(getStatsMock).toHaveBeenCalledTimes(1);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(1);

    // 反复悬停 = 反复调 ensureHeaderVitals：只要还在有效期内就必须命中缓存。
    await ensureHeaderVitals(first.fetchedAt + 1);
    await ensureHeaderVitals(first.fetchedAt + HEADER_VITALS_CACHE_TTL_MS - 1);

    expect(getStatsMock).toHaveBeenCalledTimes(1);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(1);
  });

  it("超过 60 秒后重新取一轮（缓存不是永久的）", async () => {
    const first = await ensureHeaderVitals();
    await ensureHeaderVitals(first.fetchedAt + HEADER_VITALS_CACHE_TTL_MS + 1);

    expect(getStatsMock).toHaveBeenCalledTimes(2);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(2);
  });

  it("并发调用共用同一个在途请求（预取与卡片同时要数据时不打两次）", async () => {
    const [left, right] = await Promise.all([ensureHeaderVitals(), ensureHeaderVitals()]);

    expect(getStatsMock).toHaveBeenCalledTimes(1);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(1);
    expect(left).toBe(right);
  });

  it("统计失败时三个计数为 null，模型仍照常返回", async () => {
    getStatsMock.mockRejectedValue(new Error("boom"));

    const vitals = await ensureHeaderVitals();

    expect(vitals.resumeCount).toBeNull();
    expect(vitals.jobCount).toBeNull();
    expect(vitals.stalledCount).toBeNull();
    expect(vitals.modelKnown).toBe(true);
    expect(vitals.model).toBe("deepseek-chat");
  });

  it("模型读失败时 modelKnown 为 false（不误报「未配置」）", async () => {
    getLLMConfigMock.mockRejectedValue(new Error("boom"));

    const vitals = await ensureHeaderVitals();

    expect(vitals.modelKnown).toBe(false);
    expect(vitals.model).toBe("");
    expect(vitals.resumeCount).toBe(12);
  });

  it("两个来源都失败时静默重试一次，成功后进缓存", async () => {
    vi.useFakeTimers();
    getStatsMock.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(STATS);
    getLLMConfigMock.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(CONFIG);

    const pending = ensureHeaderVitals();
    await vi.advanceTimersByTimeAsync(HEADER_VITALS_RETRY_DELAY_MS + 10);
    const vitals = await pending;

    expect(getStatsMock).toHaveBeenCalledTimes(2);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(2);
    expect(vitals.resumeCount).toBe(12);
    expect(peekHeaderVitals()).not.toBeNull();
  });

  it("全失败的结果只当短命缓存用（10 秒后可重试）", async () => {
    getStatsMock.mockRejectedValue(new Error("boom"));
    getLLMConfigMock.mockRejectedValue(new Error("boom"));
    vi.useFakeTimers();

    const pending = ensureHeaderVitals();
    await vi.advanceTimersByTimeAsync(HEADER_VITALS_RETRY_DELAY_MS + 10);
    const vitals = await pending;

    expect(peekHeaderVitals(vitals.fetchedAt + 1)).not.toBeNull();
    expect(peekHeaderVitals(vitals.fetchedAt + HEADER_VITALS_FAILURE_TTL_MS + 1)).toBeNull();
  });
});

describe("headerVitals：空闲预取", () => {
  it("调度延迟内不发请求，调度到点后只发一轮", async () => {
    // jsdom 没有 requestIdleCallback：显式钉死 setTimeout 回退路径（与 AppShell 的做法一致）。
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.useFakeTimers();

    const cancel = prefetchHeaderVitals();
    expect(getStatsMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HEADER_VITALS_FALLBACK_DELAY_MS + 10);
    expect(getStatsMock).toHaveBeenCalledTimes(1);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(1);

    // 预取已经热了缓存：紧接着的一次取数不再发请求。
    await ensureHeaderVitals();
    expect(getStatsMock).toHaveBeenCalledTimes(1);

    cancel();
    vi.unstubAllGlobals();
  });

  it("卸载时取消预取：调度被撤掉后一个请求都不发", async () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.useFakeTimers();

    const cancel = prefetchHeaderVitals();
    cancel();
    await vi.advanceTimersByTimeAsync(HEADER_VITALS_FALLBACK_DELAY_MS + 10);

    expect(getStatsMock).not.toHaveBeenCalled();
    expect(getLLMConfigMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});
