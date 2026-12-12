// SPDX-License-Identifier: Apache-2.0
/**
 * 测试替身：把一条 `job_url_import` 服务端任务换成"逐条调同步预览接口"的假实现。
 *
 * 为什么这样替：组件现在发起的是**任务**（`startAiTask`），但每条链接真正抓什么、返回什么
 * 仍由既有的 `previewFromUrl` mock 决定——三层用例（弹窗交互 / 视觉重抓归属 / 视觉结果落位）
 * 里积累的时序断言不用重写，只换"谁去调用它"。
 *
 * 两条关键语义都照真实后端来：
 * - **逐条串行**、单条失败只进 `failed`（不拖垮整批）；
 * - 返回值立刻可用的 `{id, key}`（建任务很轻），抓取在后台继续——所以"停止抓取"能在
 *   抓取还没结束时拿到任务键去取消。
 */
import type { FromUrlPreview, PreviewPayload } from "../features/jobs/importFromUrlApi";

/** 任务 payload（与 `useUrlImportBatch` 组出来的一致）→ 同步预览接口的请求体。 */
export function previewRequestOf(
  url: string,
  payload: Record<string, unknown>,
): PreviewPayload {
  return {
    url,
    engine: (payload.engine as PreviewPayload["engine"]) ?? "auto",
    limit: typeof payload.limit === "number" ? payload.limit : 0,
    intent: (payload.intent as PreviewPayload["intent"]) ?? "auto",
    pages: typeof payload.pages === "number" ? payload.pages : 1,
  };
}

/** 把若干条预览结果拼成后端 `result_ref` 的形状（`entries` 逐条、`rows` 按顺序拼接）。 */
export function urlImportResult(
  urls: string[],
  previews: Map<string, FromUrlPreview>,
  failures: Map<string, string>,
): Record<string, unknown> {
  const rows: unknown[] = [];
  const entries = urls.flatMap((url, index) => {
    const preview = previews.get(url);
    if (!preview) return [];
    rows.push(...preview.rows);
    return [
      {
        index,
        url,
        page_url: preview.url,
        engine: preview.engine,
        method: preview.method,
        fetched_on: preview.fetched_on,
        count: preview.rows.length,
        warnings: preview.warnings,
        pages_requested: preview.pages_requested,
        pages_fetched: preview.pages_fetched,
        truncated: preview.truncated,
        stop_reason: preview.stop_reason,
      },
    ];
  });
  return {
    rows,
    failed: [...failures].map(([url, message]) => ({ url, message })),
    total: rows.length,
    requested: urls.length,
    entries,
  };
}

/**
 * 造一个 `startAiTask` 的假实现：后台逐条抓，抓完把结果派发给结果登记台。
 *
 * `dispatch` 由调用方给（测试里就是 `applyJobUrlImportResult`）——替身不 import 领域 store，
 * 免得测试文件各自 mock 的时候绕进真实轮询。
 */
export function urlImportTaskStub(
  fetcher: (payload: PreviewPayload) => Promise<FromUrlPreview>,
  dispatch: (taskId: number, data: Record<string, unknown>) => void,
  taskId = 1,
) {
  return (input: { payload: Record<string, unknown> }) => {
    void (async () => {
      const urls = Array.isArray(input.payload.urls) ? (input.payload.urls as string[]) : [];
      const previews = new Map<string, FromUrlPreview>();
      const failures = new Map<string, string>();
      for (const url of urls) {
        try {
          previews.set(url, await fetcher(previewRequestOf(url, input.payload)));
        } catch (error) {
          failures.set(url, error instanceof Error ? error.message : String(error));
        }
      }
      // 让 React 先把"等待中"的一批渲染完（item 的 ref 镜像在 effect 里），再派发结果。
      await new Promise((resolve) => setTimeout(resolve, 0));
      dispatch(taskId, urlImportResult(urls, previews, failures));
    })();
    return Promise.resolve({ id: taskId, key: `job_url_import#${taskId}` });
  };
}
