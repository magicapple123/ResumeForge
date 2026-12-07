// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />

/**
 * 桌面壳注入的桥（desktop/ 批次实现）。浏览器里不存在 `window.splash`；
 * 桌面壳里 `isDesktop === true`，`quitApp()` 退出壳进程。
 */
interface SplashBridge {
  isDesktop?: boolean;
  quitApp?: () => void;
}

/**
 * 简历打印桥（R1，desktop/preload.js）：把预览用的 HTML 交给主进程用 Chromium
 * 打成 PDF。浏览器里不存在，前端据此回落到后端 PDF 引擎 / window.print。
 */
interface ResumeForgeBridge {
  printPdf: (payload: {
    html: string;
    suggestedName?: string;
  }) => Promise<{ saved: boolean; path?: string; canceled?: boolean }>;
}

interface Window {
  splash?: SplashBridge;
  resumeForge?: ResumeForgeBridge;
}

/** L-21：构建时间（ISO 串），vite.config.ts 构建期 define 注入；dev / 缺 git 时可能未定义。 */
declare const __RF_BUILD_TIME__: string | undefined;
/** L-21：短提交号，vite.config.ts 构建期 define 注入；非 git 环境回落空串。 */
declare const __RF_GIT_COMMIT__: string | undefined;

/** Prism 的语言组件是给浏览器 <script> 用的纯副作用文件，没有类型声明。 */
declare module "prismjs/components/*";
