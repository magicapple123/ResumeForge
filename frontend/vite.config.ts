import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { codeInspectorPlugin } from "code-inspector-plugin";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { generateServiceWorker } from "./scripts/build-browser-sw.mjs";
import { runBuildBrowserVersion } from "./scripts/build-browser-version.mjs";

// RF-09 方案 A：构建结束时在产物目录写 version.json（{"version": "...", "flavor": "..."}），
// 供后端同源挂载静态资产时与 app_version 做配对校验（不一致记 ERROR 不阻断启动）。
// `flavor` 区分生产产物与在线体验产物：版本号相同但口味不同时，启动器守卫必须判为过期并重建。
// 老产物没有 `flavor` 字段，读取侧按生产版处理（兼容）。
function distVersionMarker(version: string, flavor: "production" | "demo" | "browser"): Plugin {
  let outDir = "dist";
  return {
    name: "write-dist-version-json",
    apply: "build",
    configResolved(resolvedConfig) {
      outDir = resolvedConfig.build.outDir;
    },
    closeBundle() {
      const markerPath = path.resolve(process.cwd(), outDir, "version.json");
      mkdirSync(path.dirname(markerPath), { recursive: true });
      writeFileSync(markerPath, `${JSON.stringify({ version, flavor })}\n`, "utf-8");
    },
  };
}

// Browser preview flavour: static SPA deployed under /ResumeForge/ on GitHub Pages.
// Emits version metadata, a versioned service worker limited to the static app shell and a
// 404.html copy of index.html for deep links. Desktop and demo builds never run this plugin.
function browserEditionPlugin(base: string): Plugin {
  let outDir = "dist-browser";
  let command = "build";
  return {
    name: "resume-forge-browser-edition",
    enforce: "post",
    configResolved(resolvedConfig) {
      outDir = resolvedConfig.build.outDir;
      command = resolvedConfig.command;
    },
    transformIndexHtml: {
      // Runs before Vite's HTML entry analysis; the rest of the plugin stays post-build.
      order: "pre",
      handler(html) {
        // Load the isolated browser entry instead of the desktop main.tsx so no desktop
        // routes or chunks are bundled into the preview build.
        const rewritten = html.replace("/src/main.tsx", "/src/browser/main.tsx");
        if (rewritten === html) throw new Error("browser entry script not found in index.html");
        return {
          html: rewritten,
          tags: [
            {
              tag: "link",
              attrs: { rel: "manifest", href: `${base}browser/manifest.webmanifest` },
              injectTo: "head",
            },
            { tag: "meta", attrs: { name: "theme-color", content: "#1f5fbf" }, injectTo: "head" },
            {
              tag: "link",
              attrs: {
                rel: "apple-touch-icon",
                href: `${base}browser/icons/apple-touch-icon-180.png`,
              },
              injectTo: "head",
            },
          ],
        };
      },
    },
    async closeBundle() {
      if (command !== "build") return;
      const distDir = path.resolve(process.cwd(), outDir);
      const { info, warnings } = await runBuildBrowserVersion({
        outFile: path.resolve(distDir, "browser/browser-version.json"),
        frontendRoot: process.cwd(),
        repoRoot: path.resolve(process.cwd(), ".."),
      });
      for (const warning of warnings) console.warn(`[browser-version] warning: ${warning}`);
      const sw = generateServiceWorker({
        distDir,
        base,
        version: info.browserVersion,
        commit: info.commit,
        builtAt: info.builtAt,
      });
      for (const warning of sw.warnings) console.warn(`[browser-sw] warning: ${warning}`);
      copyFileSync(path.resolve(distDir, "index.html"), path.resolve(distDir, "404.html"));
      writeFileSync(
        path.resolve(distDir, "version.json"),
        `${JSON.stringify({ version: info.browserVersion, flavor: "browser" })}\n`,
        "utf-8",
      );
      console.log(
        `[browser-build] version=${info.browserVersion} commit=${info.commit || "none"} release=${info.latestDesktopRelease || "none"} sw=${sw.cacheName} precache=${sw.precacheUrls.length}`,
      );
    },
  };
}

/** L-21：构建时读一次短 commit；非 git 环境或命令失败回落空串。运行时不再执行 git。 */
function readGitCommit(): string {
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendUrl = env.VITE_BACKEND_URL || "http://127.0.0.1:8000";
  // 在线体验产物：会被官网 iframe 从子路径（GitHub Pages 的 /ResumeForge-demo/）加载，
  // 所以资源引用必须是相对路径。普通构建保持默认的 "/"，不受影响。
  const demoMode = env.VITE_DEMO_MODE === "1";
  // Browser preview is opt-in: `vite build --mode browser` (or VITE_BROWSER_MODE=1).
  const browserMode = mode === "browser" || env.VITE_BROWSER_MODE === "1";
  const browserBase = "/ResumeForge/";
  const pkgVersion = (JSON.parse(readFileSync("package.json", "utf-8")) as { version: string })
    .version;

  return {
    base: browserMode ? browserBase : demoMode ? "./" : "/",
    // L-21：构建时间与短提交号只在构建时注入；dev / 缺 git 时由 buildInfo 的 typeof 守卫回落空串。
    define: {
      __RF_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __RF_GIT_COMMIT__: JSON.stringify(readGitCommit()),
      // Constant-fold the browser entry guard so desktop/demo builds drop the browser app entirely
      // and browser builds drop the desktop app.
      "import.meta.env.VITE_BROWSER_MODE": JSON.stringify(browserMode ? "1" : "0"),
    },
    // 开发调试辅助：按住 Alt+Shift（Windows）点击页面元素，自动在 VS Code 中定位到对应源码行。
    // 插件自身只在 dev server 生效，生产构建不受影响。
    plugins: [
      react(),
      codeInspectorPlugin({ bundler: "vite", editor: "code" }),
      browserMode
        ? browserEditionPlugin(browserBase)
        : distVersionMarker(pkgVersion, demoMode ? "demo" : "production"),
    ],
    build: {
      outDir: browserMode ? "dist-browser" : "dist",
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(
                id,
              )
            ) {
              return "react-vendor";
            }
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: backendUrl,
          changeOrigin: true,
        },
      },
    },
  };
});
