// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Lite navigation: exactly the seven modules kept in the browser edition. */
import { AppstoreOutlined, RobotOutlined } from "@ant-design/icons";
import { createElement } from "react";
import type { ReactNode } from "react";
import { NAVIGATION_ITEMS } from "../../../features/shell/navigationConfig";

export interface V3NavItem {
  key: string;
  name: string;
  icon: ReactNode;
  group: "primary" | "space";
}

const LITE_KEYS = ["/", "/jobs", "/resumes", "/interview", "/profile", "/settings"];

const NAMES: Record<string, string> = {
  "/": V3.s_ff93ad0e,
  "/jobs": V3.s_ec045bba,
  "/resumes": V3.s_1106f0c7,
  "/interview": V3.s_36897b6b,
  "/profile": V3.s_9b1387ac,
  "/settings": V3.s_7debf9cb,
  "/ai": V3.s_247ce472,
};

const primary = NAVIGATION_ITEMS.filter(
  (item) => LITE_KEYS.includes(item.key) && item.group === "primary",
).map((item) => ({
  key: item.key,
  name: NAMES[item.key] ?? item.key,
  icon: item.icon,
  group: "primary" as const,
}));
const space: V3NavItem[] = [
  ...NAVIGATION_ITEMS.filter((item) => LITE_KEYS.includes(item.key) && item.group === "space").map(
    (item) => ({
      key: item.key,
      name: NAMES[item.key] ?? item.key,
      icon: item.icon,
      group: "space" as const,
    }),
  ),
  {
    key: "/ai",
    name: NAMES["/ai"],
    icon: createElement(RobotOutlined),
    group: "space" as const,
  },
];

export const NAV: V3NavItem[] = [...primary, ...space];

/** Retained for shared overlay code: Lite exposes no desktop-only placeholders. */
export const DESKTOP_ONLY: Record<string, [string, string, string, string, string]> = {};

export function nameOf(key: string): string {
  return NAMES[key] ?? NAV.find((n) => n.key === key)?.name ?? V3.s_ff93ad0e;
}

export function navIcon(key: string): ReactNode {
  return NAV.find((n) => n.key === key)?.icon ?? createElement(AppstoreOutlined);
}
