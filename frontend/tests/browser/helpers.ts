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

/** Accept the first-run local-data notice on a fresh workspace. */
export async function acceptOnboarding(page: Page): Promise<void> {
  // The AntD modal root does not expose a visible data-testid; wait on its real controls.
  const checkbox = page.getByTestId("onboarding-accept-checkbox");
  const accept = page.getByTestId("onboarding-accept-button");
  await checkbox.waitFor({ state: "visible", timeout: 15_000 });
  // AntD renders a visually hidden input inside a label; WebKit occasionally drops a click that
  // lands during the modal enter animation. Retry via the wrapping label, then force-check.
  const label = checkbox.locator("xpath=ancestor::label[1]");
  await expect(async () => {
    if (await checkbox.isChecked()) return;
    await label.click({ timeout: 2_500 }).catch(() => undefined);
    if (!(await checkbox.isChecked())) await checkbox.check({ force: true }).catch(() => undefined);
    await expect(checkbox).toBeChecked({ timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  await accept.click();
  await expect(accept).toBeHidden();
  await expect(checkbox).toBeHidden();
}

/** Open the app from a fresh context, accept onboarding, then land on the requested route. */
export async function openApp(page: Page, route = "/"): Promise<void> {
  await page.goto("./");
  await page.getByTestId("home-page").waitFor({ state: "visible" });
  await acceptOnboarding(page);
  if (route !== "/") {
    await page.goto(route.replace(/^\/+/, ""));
    await waitForReady(page);
  }
}

/** Wait until the current route has rendered its page root (or an explicit unavailable page). */
export async function waitForReady(page: Page): Promise<void> {
  await page.locator("main#main-content").waitFor({ state: "visible" });
  await expect(page.getByTestId("boot-error")).toHaveCount(0);
  await page.waitForFunction(() => {
    const main = document.querySelector("main#main-content");
    if (!main) return false;
    const spinner = main.querySelector(".ant-spin-spinning");
    return !spinner;
  });
}

/** Find the numeric id embedded in a test id such as `job-card-12`. */
export async function idFromTestId(locator: Locator, prefix: string): Promise<string> {
  const testId = await locator.getAttribute("data-testid");
  if (!testId?.startsWith(prefix)) throw new Error(`expected ${prefix}*, got ${testId}`);
  return testId.slice(prefix.length);
}

export async function openPage(page: Page, route: string, pageTestId: string): Promise<void> {
  await page.goto(route.replace(/^\/+/, ""));
  await waitForReady(page);
  await expect(page.getByTestId(pageTestId).first()).toBeVisible();
}

export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.innerWidth + 1);
}
