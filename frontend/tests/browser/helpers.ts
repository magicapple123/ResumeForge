// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

export const SHOT_DIR =
  process.env.BROWSER_E2E_SCREENSHOT_DIR ??
  path.resolve(process.cwd(), "../runtime/browser-e2e-screenshots");

/** Save a full-page screenshot in the run-specific verification directory. */
export async function shot(page: Page, testInfo: TestInfo, name: string): Promise<string> {
  mkdirSync(SHOT_DIR, { recursive: true });
  const file = path.join(SHOT_DIR, `${testInfo.project.name}-${name}.png`);
  await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
  return file;
}

export function isSmallViewport(testInfo: TestInfo): boolean {
  return testInfo.project.name === "android-chrome" || testInfo.project.name === "iphone-safari";
}

/** Accept the first-run local-data notice on a fresh workspace (browser v3 StartModal). */
export async function acceptOnboarding(page: Page): Promise<void> {
  const dialog = page.locator(".ant-modal").filter({ hasText: "开始使用简历通" });
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  const checkbox = dialog.getByRole("checkbox");
  const label = dialog.locator(".ant-checkbox-wrapper");
  // AntD renders a visually hidden input inside a label; retry via the wrapping label, then
  // force-check, so the enter animation in any engine cannot swallow the click.
  await expect(async () => {
    if (await checkbox.isChecked()) return;
    await label.click({ timeout: 2_500 }).catch(() => undefined);
    if (!(await checkbox.isChecked())) await checkbox.check({ force: true }).catch(() => undefined);
    await expect(checkbox).toBeChecked({ timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  const enter = dialog.getByRole("button", { name: /进入工作区/ });
  await expect(enter).toBeEnabled();
  await enter.click();
  await expect(dialog).toBeHidden();
}

/** Open the browser edition from a fresh context, accept onboarding, then land on the route. */
export async function openApp(page: Page, route = "/"): Promise<void> {
  await page.goto("./");
  await page.locator("main#main-content").waitFor({ state: "visible" });
  await acceptOnboarding(page);
  if (route !== "/") {
    await page.goto(route.replace(/^\/+/, ""));
  }
  await waitForReady(page);
}

/** Wait until the current route has rendered its page root and its loading placeholder is gone. */
export async function waitForReady(page: Page): Promise<void> {
  await page.locator("main#main-content").waitFor({ state: "visible" });
  await expect(page.getByTestId("boot-error")).toHaveCount(0);
  await page.waitForFunction(() => {
    const main = document.querySelector("main#main-content");
    if (!main) return false;
    // `v3-loading` is shared by the loading placeholder and the role="alert" error block;
    // only the plain loading placeholder means "not ready yet".
    return !main.querySelector(".v3-loading:not([role='alert'])");
  });
}

/** Read a numeric-looking id from a data-testid attribute. */
export async function idFromTestId(locator: Locator, prefix: string): Promise<string> {
  const testId = await locator.getAttribute("data-testid");
  if (!testId?.startsWith(prefix)) throw new Error(`expected ${prefix}*, got ${testId}`);
  return testId.slice(prefix.length);
}

/**
 * Navigate to a route and wait until it is ready. When `expectedTitle` is given the document
 * title (`<路由名> · 简历通`) is asserted, which is the v3 equivalent of the old page test ids.
 */
export async function openPage(page: Page, route: string, expectedTitle?: string | RegExp): Promise<void> {
  await page.goto(route.replace(/^\/+/, ""));
  await waitForReady(page);
  if (expectedTitle) await expect(page).toHaveTitle(expectedTitle);
}

export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

/** The single scroll pane of the shared shell. */
export const SCROLL = '[data-testid="scroll-container"]';