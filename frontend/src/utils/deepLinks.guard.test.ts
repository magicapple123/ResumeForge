// SPDX-License-Identifier: Apache-2.0
/**
 * 深链注册表守卫（整改 #40）：注册表与落地页声明**双向比对**。
 *
 * 两侧各是什么：
 * - 注册表：`utils/deepLinks.ts` 的 `DEEP_LINK_REGISTRY`，每条记 `route / param / kind /
 *   source`；
 * - 落地页声明：消费参数的模块导出 `export const DEEP_LINK_PARAMS = [...]`。
 *
 * 守卫挡的两类回归：
 * 1. **注册表缺页面声明**：落地页导出了深链参数，但注册表没登记（新深链绕过注册表）；
 * 2. **页面声明未登记**：登记表里写了某条参数，但消费模块的 `DEEP_LINK_PARAMS` 里没有，
 *    或两边参数清单对不上。
 *
 * 另外钉住：登记表的路由必须真实存在于 `appRoutes.tsx`；同一路由下参数不得重复；
 * `source` 指向的模块必须在源码扫描面里。
 *
 * 筛选 / 排序 / 分页状态参数（`keyword`、`page`、`sort`…）不是深链，不在本守卫比对范围。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error 同上：@types/node 未安装。
import { dirname, join, relative, sep } from "node:path";
// @ts-expect-error 同上：@types/node 未安装。
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { collectSourceFiles } from "../i18n/cjkScan";
import { DEEP_LINK_REGISTRY, type DeepLinkAction } from "./deepLinks";

const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROUTES_FILE = join(SRC_ROOT, "appRoutes.tsx");

const ACTIONS: readonly DeepLinkAction[] = [
  "open-entity",
  "open-view",
  "prefill",
  "restore",
  "attach-context",
  // 预填后自动提交一次（"hand this record to TouTou for analysis"）。落地页必须
  // 做一次性守卫：同一份 URL 刷新/回退不能重复替用户发出提问。
  "auto-run",
];

/** 参数名只允许字母开头的字母数字下划线（含 camelCase，如 `externalResumeId`）。 */
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/** 相对 `src/` 的路径（`/` 分隔），与注册表 `source` 同口径。 */
function toKey(absolute: string): string {
  return relative(SRC_ROOT, absolute).split(sep).join("/");
}

/** 在同一文件里把别名常量解析成它的数组字面量正文；找不到返回 `null`。 */
function resolveConstArray(source: string, identifier: string): string | null {
  const pattern = new RegExp(
    `(?:export\\s+)?const\\s+${identifier}\\s*(?::[^=]+)?=\\s*\\[([^\\]]*)\\]`,
  );
  const match = pattern.exec(source);
  return match ? match[1] : null;
}

/** 在同一文件里把别名常量解析成字符串字面量的值；找不到返回 `null`。 */
function resolveStringConst(source: string, identifier: string): string | null {
  const pattern = new RegExp(
    `(?:export\\s+)?const\\s+${identifier}\\s*(?::[^=]+)?=\\s*"([^"]*)"|'([^']*)'`,
  );
  const match = pattern.exec(source);
  return match ? (match[1] ?? match[2] ?? "") : null;
}

/** 数组正文里的一个元素：字符串字面量，或引用同文件的字符串常量。 */
function resolveArrayElement(source: string, token: string): string | null {
  const quoted = /^"([^"]*)"$|^'([^']*)'$/.exec(token);
  if (quoted) return quoted[1] ?? quoted[2] ?? "";
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(token)) return null;
  return resolveStringConst(source, token);
}

/**
 * 抽出模块导出的 `DEEP_LINK_PARAMS` 参数名；没有该导出返回 `null`。
 *
 * 支持三种写法：
 * - 数组字面量：`export const DEEP_LINK_PARAMS = ["a", "b"];`
 * - 别名既有数组常量：`export const DEEP_LINK_PARAMS = TRACKER_KEYS;`
 * - 数组元素引用字符串常量：`export const DEEP_LINK_PARAMS = [SNAPSHOT_PARAM, AI_PARAM];`
 */
export function parseDeclaredParams(source: string): string[] | null {
  const declaration =
    /export\s+const\s+DEEP_LINK_PARAMS\s*(?::[^=]+)?=\s*([A-Za-z_$][A-Za-z0-9_$]*|\[[^\]]*\])/.exec(
      source,
    );
  if (!declaration) return null;
  const rhs = declaration[1];
  let body: string | null;
  if (rhs.startsWith("[")) {
    body = rhs;
  } else {
    body = resolveConstArray(source, rhs);
    if (body === null) {
      const single = resolveStringConst(source, rhs);
      return single === null ? [] : [single];
    }
  }
  const params: string[] = [];
  const inner = body.replace(/^\[/, "").replace(/\]$/, "");
  for (const token of inner
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const value = resolveArrayElement(source, token);
    if (value === null) return [];
    params.push(value);
  }
  return params;
}

/** 扫描源码面，收集每个导出 `DEEP_LINK_PARAMS` 的模块及其参数清单。 */
function collectDeclarations(): Map<string, string[]> {
  const declarations = new Map<string, string[]>();
  for (const file of collectSourceFiles(SRC_ROOT, "src")) {
    const params = parseDeclaredParams(readFileSync(file, "utf8"));
    if (params !== null) declarations.set(toKey(file), params);
  }
  return declarations;
}

/** 注册表按 `source` 分组：模块 → 该模块登记的参数。 */
function groupRegistryBySource(): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const spec of DEEP_LINK_REGISTRY) {
    grouped.set(spec.source, [...(grouped.get(spec.source) ?? []), spec.param]);
  }
  return grouped;
}

/** `appRoutes.tsx` 里登记过的静态路径字面量。 */
function registeredRoutePaths(): string[] {
  const source = readFileSync(ROUTES_FILE, "utf8");
  const paths: string[] = [];
  const routePattern = /<Route\s+path="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = routePattern.exec(source))) paths.push(match[1]);
  return paths;
}

describe("深链注册表结构", () => {
  it("每条登记项字段完整、动作合法、参数名合规", () => {
    const problems: string[] = [];
    for (const spec of DEEP_LINK_REGISTRY) {
      if (!spec.route.startsWith("/")) problems.push(`${spec.param}: route 必须以 / 开头`);
      if (!PARAM_NAME.test(spec.param)) problems.push(`${spec.route}?${spec.param}: 参数名不合规`);
      if (!ACTIONS.includes(spec.kind)) problems.push(`${spec.route}?${spec.param}: 动作未知`);
      if (!spec.source) problems.push(`${spec.route}?${spec.param}: 缺 source`);
      if (!spec.note.trim()) problems.push(`${spec.route}?${spec.param}: 缺 note`);
    }
    expect(problems).toEqual([]);
  });

  it("同一路由下参数不重复登记", () => {
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const spec of DEEP_LINK_REGISTRY) {
      const key = `${spec.route}?${spec.param}`;
      if (seen.has(key)) duplicates.push(key);
      seen.add(key);
    }
    expect(duplicates, "重复的 route + param").toEqual([]);
  });

  it("登记表的路由都真实存在于路由表", () => {
    const paths = new Set(registeredRoutePaths());
    const missing = [...new Set(DEEP_LINK_REGISTRY.map((spec) => spec.route))].filter(
      (route) => !paths.has(route),
    );
    expect(missing, "注册表引用了路由表里不存在的路径").toEqual([]);
  });
});

describe("注册表 ↔ 落地页声明双向比对", () => {
  const declarations = collectDeclarations();
  const bySource = groupRegistryBySource();

  it("注册表登记的 source 模块都存在，且参数清单与页面声明一致（双向）", () => {
    const problems: string[] = [];
    for (const [source, registeredParams] of bySource) {
      const absolute = join(SRC_ROOT, source);
      if (!existsSync(absolute)) {
        problems.push(`${source}: 注册表指向的模块不存在`);
        continue;
      }
      const declared = declarations.get(source);
      if (declared === undefined) {
        problems.push(`${source}: 模块没有导出 DEEP_LINK_PARAMS`);
        continue;
      }
      const registered = new Set(registeredParams);
      const declaredSet = new Set(declared);
      const missingInPage = registeredParams.filter((param) => !declaredSet.has(param));
      const missingInRegistry = declared.filter((param) => !registered.has(param));
      if (missingInPage.length > 0) {
        problems.push(`${source}: 注册表登记了页面未声明的参数 [${missingInPage.join(", ")}]`);
      }
      if (missingInRegistry.length > 0) {
        problems.push(`${source}: 页面声明了注册表未登记的参数 [${missingInRegistry.join(", ")}]`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("页面导出的 DEEP_LINK_PARAMS 都已在注册表登记（新深链不得绕过注册表）", () => {
    const registeredSources = new Set(bySource.keys());
    const unregistered = [...declarations.keys()].filter(
      (source) => !registeredSources.has(source),
    );
    expect(unregistered, "这些模块声明了深链参数但未登记进注册表").toEqual([]);
  });
});

describe("声明解析器自测（不读仓库）", () => {
  it("数组字面量写法抽出全部参数", () => {
    expect(parseDeclaredParams('export const DEEP_LINK_PARAMS = ["a", "b"];')).toEqual(["a", "b"]);
  });

  it("别名既有常量时在同一文件内解析", () => {
    const source = [
      'export const KEYS = ["x", "y"];',
      "export const DEEP_LINK_PARAMS = KEYS;",
    ].join("\n");
    expect(parseDeclaredParams(source)).toEqual(["x", "y"]);
  });

  it("没有该导出返回 null", () => {
    expect(parseDeclaredParams('export const OTHER = ["a"];')).toBeNull();
  });

  it("别名找不到目标常量时返回空清单（交由结构断言报出）", () => {
    expect(parseDeclaredParams("export const DEEP_LINK_PARAMS = MISSING;")).toEqual([]);
  });
});
