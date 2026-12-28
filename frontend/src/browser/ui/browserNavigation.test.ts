// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { NAVIGATION_ITEMS } from "../../features/shell/navigationConfig";
import {
  BROWSER_DESKTOP_ONLY_KEYS,
  BROWSER_EXTRA_NAVIGATION_ITEMS,
  BROWSER_NAVIGATION_ITEMS,
  browserPageLabelKey,
  browserSelectedNavKey,
} from "./browserNavigation";

describe("browserNavigation", () => {
  it("keeps every desktop navigation entry in desktop order, then appends browser extras", () => {
    expect(BROWSER_NAVIGATION_ITEMS.map((item) => item.key)).toEqual([
      ...NAVIGATION_ITEMS.map((item) => item.key),
      ...BROWSER_EXTRA_NAVIGATION_ITEMS.map((item) => item.key),
    ]);
    expect(BROWSER_EXTRA_NAVIGATION_ITEMS.map((item) => item.key)).toEqual(["/ai", "/search"]);
  });

  it("marks only the trimmed desktop destinations as desktop-only", () => {
    const marked = BROWSER_NAVIGATION_ITEMS.filter((item) => item.desktopOnly).map(
      (item) => item.key,
    );
    expect(new Set(marked)).toEqual(BROWSER_DESKTOP_ONLY_KEYS);
    expect(marked).toEqual([
      "/apply",
      "/webform",
      "/mail",
      "/assistant",
      "/knowledge",
      "/skills",
      "/research",
      "/analytics",
      "/claims",
    ]);
    // Favorites and trash have browser equivalents via filtered job views.
    expect(marked).not.toContain("/favorites");
    expect(marked).not.toContain("/trash");
  });

  it("resolves shared desktop labels, subpage labels and browser-only routes", () => {
    expect(browserPageLabelKey("/jobs")).toBe("navigation.item.jobs");
    expect(browserPageLabelKey("/claims/drill")).toBe("navigation.page.claimsDrill");
    expect(browserPageLabelKey("/resumes/external")).toBe("navigation.page.externalResumes");
    expect(browserPageLabelKey("/ai")).toBe("browserCommon.nav.ai");
    expect(browserPageLabelKey("/search")).toBe("browserCommon.nav.search");
  });

  it("selects the desktop entry for subroutes and the extra entry for browser tools", () => {
    expect(browserSelectedNavKey("/")).toBe("/");
    expect(browserSelectedNavKey("/jobs")).toBe("/jobs");
    expect(browserSelectedNavKey("/claims/drill")).toBe("/claims");
    expect(browserSelectedNavKey("/resumes/external")).toBe("/resumes");
    expect(browserSelectedNavKey("/ai")).toBe("/ai");
    expect(browserSelectedNavKey("/search")).toBe("/search");
    expect(browserSelectedNavKey("/unknown")).toBe("/");
  });
});
