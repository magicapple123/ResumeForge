import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectStableHover(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await page.mouse.move(4, 4);
  const idle = await target.evaluate((button) => {
    const dialog = button.closest(".guide-window")!;
    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    return {
      button: rect(button),
      dialog: rect(dialog),
      border: getComputedStyle(button).borderTopWidth,
    };
  });
  const [x, y, width, height] = idle.button;
  for (const edge of [y + 1, y + height - 1]) {
    await page.mouse.move(x + width / 2, edge);
    const frames = await target.evaluate(async (button) => {
      const dialog = button.closest(".guide-window")!;
      const rect = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height];
      };
      const result = [];
      for (let frame = 0; frame < 5; frame += 1) {
        await new Promise(requestAnimationFrame);
        result.push({
          hovered: button.matches(":hover"),
          button: rect(button),
          dialog: rect(dialog),
          border: getComputedStyle(button).borderTopWidth,
        });
      }
      return result;
    });
    expect(frames).toEqual(Array.from({ length: 5 }, () => ({ ...idle, hovered: true })));
    await page.mouse.move(4, 4);
  }
}

test("guide buttons keep their size and remain hovered at their edges", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("resumeforge.user-guide.seen", "1"));
  await page.goto("/resumes");
  await page
    .getByRole("main")
    .getByRole("button", { name: /新建简历/ })
    .waitFor();
  await page.getByRole("button", { name: "使用指南", exact: true }).click();
  const guide = page.locator(".user-guide-modal .guide-window");
  await expect(guide.locator(".roadmap-spot h2")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  await expectStableHover(page, guide.locator(".roadmap-stop:not(.is-active)").first());
  await expectStableHover(page, guide.locator(".roadmap-stop.is-active"));
  await expectStableHover(page, guide.locator(".roadmap-tool").nth(1));

  await guide.getByRole("button", { name: "全部入口", exact: true }).click();
  await expectStableHover(page, guide.locator(".roadmap-all-stage").first());
  await expectStableHover(page, guide.locator(".roadmap-all-link").first());

  await guide.getByRole("button", { name: /使用指南（9 节）/ }).click();
  await expectStableHover(page, guide.locator(".guide-manual-nav-item[aria-current=step]"));
  await expectStableHover(
    page,
    guide.locator(".guide-manual-nav-item:not([aria-current])").first(),
  );
  await expectStableHover(page, guide.locator("article summary").first());
});
