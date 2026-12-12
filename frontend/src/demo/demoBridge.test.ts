// SPDX-License-Identifier: Apache-2.0
/**
 * postMessage 桥的测试。
 *
 * 重点在**安全校验**：不校验来源或不做路由白名单，等于允许任意页面
 * 把一个字符串塞进本应用的路由。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEMO_ROUTES,
  installDemoBridge,
  parseDemoMessage,
  parseDemoThemeMessage,
} from "./demoBridge";
import { MENU_ITEMS } from "../App";

const ORIGIN = "https://magicapple123.github.io";

describe("parseDemoMessage 的来源校验", () => {
  it("官网来源 + 合法路由 → 通过", () => {
    expect(parseDemoMessage({ type: "rf-demo:navigate", path: "/jobs" }, ORIGIN)).toEqual({
      type: "rf-demo:navigate",
      path: "/jobs",
    });
  });

  it("未知来源一律拒绝", () => {
    expect(
      parseDemoMessage({ type: "rf-demo:navigate", path: "/jobs" }, "https://evil.example"),
    ).toBe(null);
  });

  it("消息类型不对时拒绝", () => {
    expect(parseDemoMessage({ type: "other", path: "/jobs" }, ORIGIN)).toBeNull();
  });

  it("路由不在白名单时拒绝（挡住任意外部字符串进路由）", () => {
    expect(parseDemoMessage({ type: "rf-demo:navigate", path: "/admin" }, ORIGIN)).toBeNull();
    expect(
      parseDemoMessage({ type: "rf-demo:navigate", path: "https://x.com" }, ORIGIN),
    ).toBeNull();
    expect(
      parseDemoMessage({ type: "rf-demo:navigate", path: "/jobs/../../../etc" }, ORIGIN),
    ).toBeNull();
  });

  it("path 不是字符串时拒绝", () => {
    expect(parseDemoMessage({ type: "rf-demo:navigate", path: 42 }, ORIGIN)).toBeNull();
  });

  it("非对象载荷不抛错", () => {
    expect(parseDemoMessage(null, ORIGIN)).toBeNull();
    expect(parseDemoMessage("rf-demo:navigate", ORIGIN)).toBeNull();
  });
});

describe("DEMO_ROUTES 与 App 路由保持一致", () => {
  it("覆盖 MENU_ITEMS 的每一条", () => {
    const routes = DEMO_ROUTES as readonly string[];
    for (const item of MENU_ITEMS) {
      expect(routes, `白名单缺少菜单路由 ${item.key}`).toContain(item.key);
    }
  });

  it("没有多余项（避免白名单指向已删除的页面）", () => {
    const menuKeys = MENU_ITEMS.map((item) => item.key);
    for (const route of DEMO_ROUTES) {
      expect(menuKeys, `白名单里的 ${route} 不在菜单里`).toContain(route);
    }
  });
});

describe("installDemoBridge", () => {
  let uninstall: (() => void) | undefined;
  let parentDescriptor: PropertyDescriptor | undefined;

  /**
   * jsdom 里 `window.parent === window`，桥会据此判定"不在 iframe 里"而直接返回。
   * 用 `Object.defineProperty` 造一个不同的 parent，才能走到真正的监听逻辑。
   */
  function pretendEmbedded() {
    parentDescriptor = Object.getOwnPropertyDescriptor(window, "parent");
    Object.defineProperty(window, "parent", {
      configurable: true,
      value: { postMessage: () => {} },
    });
  }

  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    if (parentDescriptor) {
      Object.defineProperty(window, "parent", parentDescriptor);
      parentDescriptor = undefined;
    } else {
      delete (window as unknown as Record<string, unknown>).parent;
    }
  });

  it("不在 iframe 里时不注册监听（独立打开演示站的场景）", () => {
    const navigate = vi.fn();
    uninstall = installDemoBridge(navigate);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/claims" },
        origin: ORIGIN,
      }),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("收到合法指令时调用 navigate", () => {
    pretendEmbedded();
    const navigate = vi.fn();
    uninstall = installDemoBridge(navigate);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/claims" },
        origin: ORIGIN,
      }),
    );
    expect(navigate).toHaveBeenCalledWith("/claims");
  });

  it("来源不合法时不调用 navigate", () => {
    pretendEmbedded();
    const navigate = vi.fn();
    uninstall = installDemoBridge(navigate);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/claims" },
        origin: "https://evil.example",
      }),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("个人网站镜像（阿里云 IP）也在白名单里", () => {
    // 镜像站把同一份 demo.html 部署在 http://101.200.155.138/resumeforge/ 下，
    // 父来源与 Pages 不同。漏掉它的话，镜像站的六步引导会**静默失效**
    // （postMessage 被丢弃、不报错），所以这里钉死。
    pretendEmbedded();
    const navigate = vi.fn();
    uninstall = installDemoBridge(navigate);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/claims" },
        origin: "http://101.200.155.138",
      }),
    );
    expect(navigate).toHaveBeenCalledWith("/claims");
  });

  it("个人网站镜像的 HTTPS 域名（huangcenguo.top）也在白名单里", () => {
    // 镜像已迁到 https://huangcenguo.top（域名 + 证书）。2026-10-06 的教训：
    // 重建演示实例后镜像站六步引导静默失效——白名单还停在老的 IP+HTTP 形态。
    pretendEmbedded();
    const navigate = vi.fn();
    uninstall = installDemoBridge(navigate);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/jobs" },
        origin: "https://huangcenguo.top",
      }),
    );
    expect(navigate).toHaveBeenCalledWith("/jobs");
  });

  it("卸载后不再响应", () => {
    pretendEmbedded();
    const navigate = vi.fn();
    const undo = installDemoBridge(navigate);
    undo();
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:navigate", path: "/claims" },
        origin: ORIGIN,
      }),
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("parseDemoThemeMessage", () => {
  it("官网来源 + light/dark → 通过", () => {
    expect(parseDemoThemeMessage({ type: "rf-demo:theme", mode: "dark" }, ORIGIN)).toEqual({
      type: "rf-demo:theme",
      mode: "dark",
    });
  });

  it("system 与其他来源一律拒绝", () => {
    expect(parseDemoThemeMessage({ type: "rf-demo:theme", mode: "system" }, ORIGIN)).toBeNull();
    expect(
      parseDemoThemeMessage({ type: "rf-demo:theme", mode: "dark" }, "https://evil.example"),
    ).toBeNull();
  });
});

describe("官网明暗同步（rf-demo:theme）", () => {
  let uninstall: (() => void) | undefined;
  let parentDescriptor: PropertyDescriptor | undefined;
  let posted: unknown[] = [];

  function pretendEmbedded() {
    parentDescriptor = Object.getOwnPropertyDescriptor(window, "parent");
    posted = [];
    Object.defineProperty(window, "parent", {
      configurable: true,
      value: {
        postMessage: (data: unknown) => {
          posted.push(data);
        },
      },
    });
  }

  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    if (parentDescriptor) {
      Object.defineProperty(window, "parent", parentDescriptor);
      parentDescriptor = undefined;
    } else {
      delete (window as unknown as Record<string, unknown>).parent;
    }
  });

  it("挂上监听后主动向宿主报到（宿主的 load 常常早于 React 挂载）", () => {
    pretendEmbedded();
    uninstall = installDemoBridge(vi.fn());

    expect(posted).toEqual([{ type: "rf-demo:hello" }]);
  });

  it("收到官网的深色指令时立刻落地，不重载页面", () => {
    pretendEmbedded();
    uninstall = installDemoBridge(vi.fn());

    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:theme", mode: "dark" },
        origin: ORIGIN,
      }),
    );

    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("切回浅色时同样实时生效", () => {
    pretendEmbedded();
    uninstall = installDemoBridge(vi.fn());
    const send = (mode: string) =>
      window.dispatchEvent(
        new MessageEvent("message", { data: { type: "rf-demo:theme", mode }, origin: ORIGIN }),
      );

    send("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    send("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("来源不合法或档位不合法时忽略", () => {
    pretendEmbedded();
    uninstall = installDemoBridge(vi.fn());
    document.documentElement.dataset.theme = "light";

    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:theme", mode: "dark" },
        origin: "https://evil.example",
      }),
    );
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "rf-demo:theme", mode: "system" },
        origin: ORIGIN,
      }),
    );

    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
