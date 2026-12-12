// SPDX-License-Identifier: Apache-2.0
/**
 * 演示常驻小条（`demo/DemoBanner.tsx`）。
 *
 * 两条断言：
 * 1. 组件渲染出「演示回放、无法保存」的提示文案；
 * 2. `main.tsx` 只通过动态 `import()` 装载小条——静态依赖图里不出现演示组件，
 *    普通构建才能把整棵 `demo/*` 子树摇掉（主发行包零演示代码、零演示文案）。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error Node 内置模块：@types/node 未安装，本文件只在 Node（vitest）里跑。
import { readFileSync } from "node:fs";
// @ts-expect-error 同上：@types/node 未安装。
import { dirname, join } from "node:path";
// @ts-expect-error 同上：@types/node 未安装。
import { fileURLToPath } from "node:url";
import DemoBanner from "./DemoBanner";

afterEach(cleanup);

const ZH_BANNER = "在线体验 · 数据为演示回放，无法保存";

describe("DemoBanner 演示常驻小条", () => {
  it("渲染演示回放提示文案", () => {
    render(<DemoBanner />);
    expect(screen.getByRole("status", { name: ZH_BANNER })).toBeInTheDocument();
    expect(screen.getByText(ZH_BANNER)).toBeInTheDocument();
  });

  it("main.tsx 只动态装载小条，静态依赖图里不含演示组件", () => {
    const mainPath = join(dirname(fileURLToPath(import.meta.url)), "..", "main.tsx");
    const source = readFileSync(mainPath, "utf8");
    expect(source).toContain('import("./demo/DemoBanner")');
    expect(source).not.toMatch(/import\s+[^;]*DemoBanner\s+from/);
  });
});
