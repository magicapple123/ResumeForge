// SPDX-License-Identifier: Apache-2.0
/**
 * 页头悬停卡的「生命体征」：简历 / 岗位 / 待跟进计数 + 当前模型名。
 *
 * ## 为什么要有这一层
 *
 * 悬停卡必须在指针进入的瞬间出现。如果卡片自己"打开时才发请求"，用户每次扫过头像都会
 * 打两次接口（`GET /api/stats` + `GET /settings/llm`），弱网下卡片先是空白再补数字，
 * 而且鼠标划过页头的正常操作会变成一串无意义的请求。台账 §35 因此要求
 * **预取 + 60s 缓存**：
 *
 * 1. 页头挂载后在空闲时（`requestIdleCallback`，无则 `setTimeout 1500ms`）拉一次；
 * 2. 结果进模块级缓存，60 秒内任何一方（预取、卡片）再要都直接拿缓存，不发请求；
 * 3. 同一时刻只允许一个在途请求——预取还没回来时用户已经悬停，两边共用同一个 Promise，
 *    不会打成两次。
 *
 * ## 为什么缓存放在模块作用域
 *
 * 页头在路由切换时会重新挂载（`AppHeaderContext` 的取数 effect 依赖 `location.pathname`），
 * 缓存若挂在组件里，每次导航都会重新拉一遍。模块级缓存的生命周期与"这一份数据集"绑定，
 * 切数据集本来就整页重载（见 `AppHeaderContext` 的切换流程），缓存自然一起清掉。
 *
 * ## 降级口径（与卡片逐条对应）
 *
 * 统计失败不等于整个卡片空白：计数退化成 `null`（卡片画「—」），模型配置失败用
 * `modelKnown=false` 表达，**不与"读到了但没填模型"混为一谈**——后者才是「未配置」。
 */
import { getStats } from "../../api/search";
import { getLLMConfig } from "../../api/settings";

/** 成功结果的有效期：60 秒内反复悬停不再发请求。 */
export const HEADER_VITALS_CACHE_TTL_MS = 60_000;
/**
 * 全失败结果的有效期（短得多）。
 *
 * 失败结果也要进缓存，否则"后端没起来"时每一次悬停都是一轮重试；但缓存太久又会让
 * 后端恢复后迟迟不刷新，所以只锁 10 秒——足够挡掉鼠标划过造成的请求串，又能很快自愈。
 */
export const HEADER_VITALS_FAILURE_TTL_MS = 10_000;
/** 空闲调度的兜底上限：浏览器一直忙时最多等这么久也要开始预取。 */
export const HEADER_VITALS_IDLE_TIMEOUT_MS = 2_000;
/** 没有 `requestIdleCallback` 的环境（jsdom、旧浏览器）用这个延迟代替。 */
export const HEADER_VITALS_FALLBACK_DELAY_MS = 1_500;
/** 两个请求都失败时静默重试一次，间隔这么长。 */
export const HEADER_VITALS_RETRY_DELAY_MS = 800;

/** 卡片要展示的一组环境数据。 */
export interface HeaderVitals {
  /** 简历份数；`null` = 统计接口失败（卡片画「—」，其余部分照常）。 */
  resumeCount: number | null;
  /** 岗位数；`null` 同上。 */
  jobCount: number | null;
  /** 待跟进投递数；`null` 同上。 */
  stalledCount: number | null;
  /** 当前模型名（已 trim）；空串 = 配置读到了但没填模型（即「未配置」）。 */
  model: string;
  /** 模型配置是否读成功：`false` 时模型行画「—」，不误报「未配置」。 */
  modelKnown: boolean;
  /** 取数完成时间（`Date.now()`），缓存有效期按它算。 */
  fetchedAt: number;
}

/** 模块级缓存：整个页头生命周期共用一份。 */
let cache: HeaderVitals | null = null;
/** 在途请求：预取与卡片共用，避免同一时刻打成两次。 */
let inflight: Promise<HeaderVitals> | null = null;

/** 清空缓存与在途请求。只给测试用：真实运行里缓存随整页重载自然失效。 */
export function resetHeaderVitalsCache(): void {
  cache = null;
  inflight = null;
}

/** 两个来源都失败：此时结果只当"短命缓存"用（见 `HEADER_VITALS_FAILURE_TTL_MS`）。 */
function isFullyDegraded(vitals: HeaderVitals): boolean {
  return vitals.resumeCount === null && !vitals.modelKnown;
}

/** 缓存是否命中：未过期才返回，过期返回 `null`（调用方据此决定是否重新取数）。 */
export function peekHeaderVitals(now: number = Date.now()): HeaderVitals | null {
  if (cache === null) return null;
  const ttl = isFullyDegraded(cache) ? HEADER_VITALS_FAILURE_TTL_MS : HEADER_VITALS_CACHE_TTL_MS;
  return now - cache.fetchedAt < ttl ? cache : null;
}

/** 等一会儿。抽成函数是为了让失败重试的间隔可读、可被测试推进。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * 发一轮请求。
 *
 * 用 `allSettled` 而不是 `all`：两者互相独立，统计挂了不该把模型名一起吞掉
 * （反之亦然），这正是卡片"逐条降级"的数据基础。
 */
async function fetchVitals(): Promise<HeaderVitals> {
  const [statsResult, configResult] = await Promise.allSettled([getStats(), getLLMConfig()]);
  const stats = statsResult.status === "fulfilled" ? statsResult.value : null;
  const config = configResult.status === "fulfilled" ? configResult.value : null;
  return {
    resumeCount: stats ? stats.resume_count : null,
    jobCount: stats ? stats.job_count : null,
    stalledCount: stats ? stats.stalled_application_count : null,
    model: (config?.model ?? "").trim(),
    modelKnown: config !== null,
    fetchedAt: Date.now(),
  };
}

/** 取一轮；两边全失败时静默重试一次（后端刚起来的那几秒很常见，不值得让用户看见错误）。 */
async function fetchVitalsWithRetry(): Promise<HeaderVitals> {
  const first = await fetchVitals();
  if (!isFullyDegraded(first)) return first;
  await sleep(HEADER_VITALS_RETRY_DELAY_MS);
  return fetchVitals();
}

/**
 * 取「生命体征」：命中缓存直接返回，否则发请求（并发调用共用同一个 Promise）。
 *
 * 卡片与预取都调它——这是"预取与悬停不会各打一次接口"的唯一保证点。
 */
export function ensureHeaderVitals(now: number = Date.now()): Promise<HeaderVitals> {
  const cached = peekHeaderVitals(now);
  if (cached !== null) return Promise.resolve(cached);
  if (inflight !== null) return inflight;
  const request = fetchVitalsWithRetry().then(
    (vitals) => {
      cache = vitals;
      inflight = null;
      return vitals;
    },
    (error: unknown) => {
      // `fetchVitals` 走的是 allSettled，正常不会 reject；这里只是不让在途标记永久卡住。
      inflight = null;
      throw error;
    },
  );
  inflight = request;
  return request;
}

/**
 * 页头挂载后调一次：空闲时预取，返回一个取消函数（供 effect 清理）。
 *
 * 取消发生在预取开始前时直接跳过；已经发出的请求不中止——它的结果进缓存，对下一次
 * 悬停仍然有用。失败一律吞掉：页头是全局装饰，取不到就少显示一块。
 */
export function prefetchHeaderVitals(): () => void {
  let cancelled = false;
  const run = (): void => {
    if (cancelled) return;
    void ensureHeaderVitals().catch(() => undefined);
  };
  const hasIdleCallback = typeof window.requestIdleCallback === "function";
  const hasCancelIdle = typeof window.cancelIdleCallback === "function";
  const handle: number = hasIdleCallback
    ? window.requestIdleCallback(run, { timeout: HEADER_VITALS_IDLE_TIMEOUT_MS })
    : window.setTimeout(run, HEADER_VITALS_FALLBACK_DELAY_MS);
  return () => {
    cancelled = true;
    if (hasIdleCallback && hasCancelIdle) window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
  };
}
