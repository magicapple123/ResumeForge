// SPDX-License-Identifier: Apache-2.0
/** Browser-preview navigation: the desktop navigation is the single source of truth. */
import { GlobalOutlined, RobotOutlined } from "@ant-design/icons";
import { createElement } from "react";
import type { MessageKey } from "../../i18n";
import {
  NAVIGATION_ITEMS,
  navigationPageLabelKey,
  pathMatchesNavigationItem,
} from "../../features/shell/navigationConfig";
import type { ShellNavigationItem } from "../../features/shell/shellNavigation";

/** Desktop destinations that the browser preview intentionally explains instead of running. */
export const BROWSER_DESKTOP_ONLY_KEYS = new Set([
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

/** Browser-only capabilities are appended after the desktop entries; desktop order never moves. */
export const BROWSER_EXTRA_NAVIGATION_ITEMS: ShellNavigationItem[] = [
  {
    key: "/ai",
    icon: createElement(RobotOutlined),
    labelKey: "browserCommon.nav.ai",
  },
  {
    key: "/search",
    icon: createElement(GlobalOutlined),
    labelKey: "browserCommon.nav.search",
  },
];

export const BROWSER_NAVIGATION_ITEMS: ShellNavigationItem[] = [
  ...NAVIGATION_ITEMS.map((item) => ({
    ...item,
    desktopOnly: BROWSER_DESKTOP_ONLY_KEYS.has(item.key),
  })),
  ...BROWSER_EXTRA_NAVIGATION_ITEMS,
];

export function browserSelectedNavKey(pathname: string): string {
  const extra = BROWSER_EXTRA_NAVIGATION_ITEMS.find(
    (item) => pathname === item.key || pathname.startsWith(`${item.key}/`),
  );
  if (extra) return extra.key;
  return NAVIGATION_ITEMS.find((item) => pathMatchesNavigationItem(pathname, item))?.key ?? "/";
}

export function browserPageLabelKey(pathname: string): MessageKey {
  const extra = BROWSER_EXTRA_NAVIGATION_ITEMS.find(
    (item) => pathname === item.key || pathname.startsWith(`${item.key}/`),
  );
  if (extra) return extra.labelKey;
  return navigationPageLabelKey(pathname);
}
