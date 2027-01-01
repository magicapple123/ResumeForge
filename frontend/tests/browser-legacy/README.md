# 归档：Lite 重构前的浏览器 E2E 用例

这里的 10 个 spec（共 155 个历史用例）针对重构前的 21 入口浏览器版（投递台/邮件/求职助手/资料箱/知识库/工作台/统计数据/事实台账/回收站/外部简历等），其中多个模块已按《ResumeForge Lite 最终执行任务书》从浏览器轻量版明确移除。它们保留为历史迁移参考，不再被 `playwright.browser.config.ts` 的 `testDir: ./tests/browser` 发现或执行。

现行测试入口是 `tests/browser/lite.spec.ts`（Chromium / Firefox / WebKit / Android Chrome / iPhone Safari 五个 Playwright 项目），覆盖七个一级模块、模拟面试刷新恢复、真实 PDF 下载、数据备份与本轮同步守卫。迁移对应关系见 `docs/browser-feature-matrix.md` Lite 专项。