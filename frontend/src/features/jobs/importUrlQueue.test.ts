// SPDX-License-Identifier: Apache-2.0
/**
 * 队列内核的纯函数与调度时序（#17A/B）。
 *
 * 这些用例直接对着 `UrlImportRunner` 跑：并发额度、取消丢弃、只重试失败项都是**时序**，
 * 放进组件里只能靠假时钟去猜；这里用手动 resolve 的 Promise 就能把"谁在飞"钉死。
 */
import { describe, expect, it } from "vitest";
import type { FromUrlPreview, FromUrlRow, PreviewPayload } from "./importFromUrlApi";
import {
  buildImportPlan,
  classifyImportError,
  DEFAULT_RUNNER_LIMITS,
  normalizeUrlKey,
  parseUrlLines,
  Semaphore,
  UrlImportRunner,
  type ImportRunOptions,
  type PreviewFetcher,
  type RunnerItem,
} from "./importUrlQueue";

const RUN: ImportRunOptions = { engine: "auto", limit: 0, pages: 1, intent: "auto" };

function row(title: string): FromUrlRow {
  return {
    data: { title, company: "Acme", location: "Beijing" },
    detail_url: `https://jobs.example.com/${title}`,
    summary: title,
    evidence: {},
    field_states: { title: "filled", description: "not_fetched" },
    detail_error: "",
    posted_at_raw: "",
    posted_at_inferred: false,
    job_type_inferred: false,
    jd_split: false,
    existing_job_id: null,
  };
}

function preview(url: string, titles: string[] = ["Engineer"]): FromUrlPreview {
  return {
    url,
    engine: "http",
    method: "rules",
    fetched_on: "2026-12-03",
    total: titles.length,
    rows: titles.map(row),
    warnings: [],
    pages_requested: 1,
    pages_fetched: 1,
    truncated: false,
    stop_reason: "no_next",
  };
}

/** 手动 resolve 的请求：测试决定"什么时候回来"，才能量真实并发。 */
function controlledFetcher() {
  const calls: {
    payload: PreviewPayload;
    signal?: AbortSignal;
    done: boolean;
    resolve: () => void;
    reject: (e: unknown) => void;
  }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchPreview: PreviewFetcher = (payload, signal) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    return new Promise<FromUrlPreview>((resolve, reject) => {
      const call = {
        payload,
        signal,
        done: false,
        resolve: () => {
          if (call.done) return;
          call.done = true;
          inFlight -= 1;
          resolve(preview(payload.url));
        },
        reject: (error: unknown) => {
          if (call.done) return;
          call.done = true;
          inFlight -= 1;
          reject(error);
        },
      };
      calls.push(call);
    });
  };
  return {
    calls,
    fetchPreview,
    get inFlight() {
      return inFlight;
    },
    get maxInFlight() {
      return maxInFlight;
    },
  };
}

/** 让已排队的微任务跑完（调度里全是 await，一轮 setTimeout 足够）。 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type Controlled = ReturnType<typeof controlledFetcher>;

/** 反复"放行当前在飞的请求"，直到一整轮没有新请求发出。 */
async function drain(fetcher: Controlled, rounds = 20): Promise<void> {
  for (let round = 0; round < rounds; round += 1) {
    await flush();
    const pending = fetcher.calls.filter((call) => !call.done);
    if (pending.length === 0) return;
    pending.forEach((call) => call.resolve());
  }
}

describe("输入归一化与去重（#17B 规则 1）", () => {
  it("去 fragment、去跟踪参数、主机小写，保留 id 类参数", () => {
    const key = normalizeUrlKey(
      "https://Jobs.Example.COM/Position/Detail?id=42&utm_source=x&utm_medium=y#apply",
    );
    expect(key).toBe("https://jobs.example.com/Position/Detail?id=42");
  });

  it("from / source / spm / share_token / ref 都丢弃，id 与 token 保留", () => {
    const key = normalizeUrlKey(
      "https://a.example.com/j/1?from=wechat&source=share&spm=a1&share_token=zz&ref=home&token=keep",
    );
    expect(key).toBe("https://a.example.com/j/1?token=keep");
  });

  it("查询参数顺序与末尾斜杠不影响去重键", () => {
    expect(normalizeUrlKey("https://a.example.com/j/1/?b=2&a=1")).toBe(
      normalizeUrlKey("https://a.example.com/j/1?a=1&b=2"),
    );
  });

  it("不同 id 是两个岗位，不会被合并", () => {
    expect(normalizeUrlKey("https://a.example.com/j?id=1")).not.toBe(
      normalizeUrlKey("https://a.example.com/j?id=2"),
    );
  });

  it("非 http/https 与构造不出来的地址返回 null", () => {
    expect(normalizeUrlKey("ftp://a.example.com/x")).toBeNull();
    expect(normalizeUrlKey("随便写点什么")).toBeNull();
    expect(normalizeUrlKey("")).toBeNull();
  });
});

describe("多行解析（#17A）", () => {
  it("空行跳过、非法行给出行号与原因、合法行保留原文", () => {
    const lines = parseUrlLines(
      "https://a.example.com/j/1\n\nnot-a-url\nftp://a.example.com/x\nhttps://b.example.com/j/2",
    );
    expect(lines.map((line) => [line.lineNo, line.error])).toEqual([
      [1, null],
      [3, "invalid"],
      [4, "unsupported"],
      [5, null],
    ]);
    expect(lines[0].url).toBe("https://a.example.com/j/1");
  });

  it("同批重复链接只跑第一条，后续标 duplicateOf", () => {
    const plan = buildImportPlan(
      [
        "https://a.example.com/j/1?utm_source=x",
        "https://a.example.com/j/2",
        "https://A.example.com/j/1",
      ].join("\n"),
    );
    expect(plan.items).toHaveLength(3);
    expect(plan.items[0].duplicateOf).toBeNull();
    expect(plan.items[2].duplicateOf).toBe(plan.items[0].id);
    expect(plan.uniqueCount).toBe(2);
    expect(plan.overflow).toBe(false);
  });

  it("超过单批上限时 overflow 为 true（按不重复条数算）", () => {
    const text = Array.from({ length: 4 }, (_, index) => `https://a.example.com/j/${index}`).join(
      "\n",
    );
    expect(buildImportPlan(text, 3).overflow).toBe(true);
    expect(buildImportPlan(text, 4).overflow).toBe(false);
  });
});

describe("失败归因（#17A 分类）", () => {
  it("按状态码与传输层 code 分类", () => {
    expect(classifyImportError({ status: 400, message: "bad" })).toBe("rejected");
    expect(classifyImportError({ status: 422, message: "bad" })).toBe("no_structure");
    expect(classifyImportError({ status: 502, message: "bad" })).toBe("fetch_failed");
    expect(classifyImportError({ status: 401, message: "bad" })).toBe("login");
    expect(classifyImportError({ code: "timeout", status: 500, message: "bad" })).toBe("timeout");
  });

  it("状态码缺失时按后端原文兜底", () => {
    expect(classifyImportError(new Error("抓取超时（30 秒）"))).toBe("timeout");
    expect(classifyImportError(new Error("这个页面需要登录"))).toBe("login");
    expect(classifyImportError(new Error("没有找到岗位内容"))).toBe("no_structure");
  });

  it("认不出来的一律 other（原文照旧展示）", () => {
    expect(classifyImportError(new Error("weird failure"))).toBe("other");
  });
});

describe("并发额度（#17B）", () => {
  it("全局最多 4 条同时在飞", async () => {
    const fetcher = controlledFetcher();
    const changes: RunnerItem[][] = [];
    const runner = new UrlImportRunner({
      fetchPreview: fetcher.fetchPreview,
      onChange: (items) => changes.push(items),
    });
    const plan = buildImportPlan(
      Array.from({ length: 8 }, (_, index) => `https://host${index}.example.com/j/1`).join("\n"),
    );
    runner.start(plan, RUN);
    await flush();
    expect(fetcher.inFlight).toBe(DEFAULT_RUNNER_LIMITS.global);
    expect(fetcher.maxInFlight).toBe(4);
    await drain(fetcher);
    expect(changes[changes.length - 1]?.every((item) => item.status === "success")).toBe(true);
    expect(fetcher.maxInFlight).toBe(4);
  });

  it("同域串行：三个同 host 链接一次只发一条", async () => {
    const fetcher = controlledFetcher();
    const runner = new UrlImportRunner({ fetchPreview: fetcher.fetchPreview, onChange: () => {} });
    const plan = buildImportPlan(
      ["1", "2", "3"].map((id) => `https://same.example.com/j/${id}`).join("\n"),
    );
    runner.start(plan, RUN);
    await flush();
    expect(fetcher.calls).toHaveLength(1);
    fetcher.calls[0].resolve();
    await flush();
    expect(fetcher.calls).toHaveLength(2);
    expect(fetcher.maxInFlight).toBe(1);
  });

  it("浏览器引擎单独排队：跨域也只有 1 条在飞", async () => {
    const fetcher = controlledFetcher();
    const runner = new UrlImportRunner({ fetchPreview: fetcher.fetchPreview, onChange: () => {} });
    const plan = buildImportPlan(
      ["1", "2", "3"].map((id) => `https://host${id}.example.com/j/1`).join("\n"),
    );
    runner.start(plan, { ...RUN, engine: "browser" });
    await flush();
    expect(fetcher.maxInFlight).toBe(1);
    fetcher.calls[0].resolve();
    await flush();
    expect(fetcher.maxInFlight).toBe(1);
  });

  it("信号量释放时把名额转交给等待者", async () => {
    const slots = new Semaphore(1);
    await slots.acquire();
    let second = false;
    const waiter = slots.acquire().then(() => {
      second = true;
    });
    await flush();
    expect(second).toBe(false);
    slots.release();
    await waiter;
    expect(second).toBe(true);
    expect(slots.current).toBe(1);
  });
});

describe("取消与晚到响应（#17B）", () => {
  it("取消后：等待项标 cancelled、在飞请求被 abort、晚到的结果不回写", async () => {
    const fetcher = controlledFetcher();
    const changes: RunnerItem[][] = [];
    const runner = new UrlImportRunner({
      fetchPreview: fetcher.fetchPreview,
      onChange: (items) => changes.push(items),
    });
    const plan = buildImportPlan(
      ["1", "2", "3", "4", "5", "6"].map((id) => `https://host${id}.example.com/j/1`).join("\n"),
    );
    runner.start(plan, RUN);
    await flush();
    expect(fetcher.inFlight).toBe(4);
    const cancelled = runner.cancel();
    expect(cancelled).toBe(6);
    expect(fetcher.calls.every((call) => call.signal?.aborted)).toBe(true);
    // 晚到的响应按 batchToken 丢弃：状态保持 cancelled，不会翻回 success。
    fetcher.calls.forEach((call) => call.resolve());
    await flush();
    expect(changes[changes.length - 1]?.every((item) => item.status === "cancelled")).toBe(true);
    expect(fetcher.calls).toHaveLength(4);
  });

  it("取消返回被取消的条数；已成功的项不动", async () => {
    const fetcher = controlledFetcher();
    const runner = new UrlImportRunner({ fetchPreview: fetcher.fetchPreview, onChange: () => {} });
    const plan = buildImportPlan("https://a.example.com/j/1\nhttps://a.example.com/j/2");
    runner.start(plan, RUN);
    await flush();
    fetcher.calls[0].resolve();
    await flush();
    expect(runner.current[0].status).toBe("success");
    expect(runner.cancel()).toBe(1);
    expect(runner.current.map((item) => item.status)).toEqual(["success", "cancelled"]);
  });
});

describe("重试（#17B）", () => {
  it("只重跑失败项，已成功的不再请求", async () => {
    const fetcher = controlledFetcher();
    const runner = new UrlImportRunner({ fetchPreview: fetcher.fetchPreview, onChange: () => {} });
    const plan = buildImportPlan("https://a.example.com/j/1\nhttps://b.example.com/j/2");
    runner.start(plan, RUN);
    await flush();
    expect(fetcher.calls).toHaveLength(2);
    fetcher.calls[0].resolve();
    fetcher.calls[1].reject(new Error("抓取失败"));
    await flush();
    expect(runner.current.map((item) => item.status)).toEqual(["success", "failed"]);

    const failedId = runner.current[1].id;
    expect(runner.retry([failedId, runner.current[0].id])).toBe(1);
    await flush();
    // 第三次请求只可能是失败项那一条。
    expect(fetcher.calls).toHaveLength(3);
    expect(fetcher.calls[2].payload.url).toBe("https://b.example.com/j/2");
    fetcher.calls[2].resolve();
    await flush();
    expect(runner.current.map((item) => item.status)).toEqual(["success", "success"]);
  });

  it("没有失败项时重试是空操作", async () => {
    const fetcher = controlledFetcher();
    const runner = new UrlImportRunner({ fetchPreview: fetcher.fetchPreview, onChange: () => {} });
    const plan = buildImportPlan("https://a.example.com/j/1");
    runner.start(plan, RUN);
    await flush();
    fetcher.calls[0].resolve();
    await flush();
    expect(runner.retry([runner.current[0].id])).toBe(0);
  });
});
