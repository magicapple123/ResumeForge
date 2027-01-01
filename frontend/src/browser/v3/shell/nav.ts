// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Lite navigation: exactly the seven modules kept in the browser edition, in prototype order. */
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

const NAMES: Record<string, string> = {
  "/": V3.s_ff93ad0e,
  "/jobs": V3.s_ec045bba,
  "/resumes": V3.s_1106f0c7,
  "/interview": V3.s_36897b6b,
  "/profile": V3.s_9b1387ac,
  "/settings": V3.s_7debf9cb,
  "/ai": V3.s_247ce472,
};

const desktopIcon = (key: string): ReactNode =>
  NAVIGATION_ITEMS.find((item) => item.key === key)?.icon ?? createElement(AppstoreOutlined);

const item = (key: string, group: V3NavItem["group"], icon?: ReactNode): V3NavItem => ({
  key,
  name: NAMES[key] ?? key,
  icon: icon ?? desktopIcon(key),
  group,
});

/** Prototype order: home/jobs/resumes/profile/interview, then AI collaboration and settings. */
export const NAV: V3NavItem[] = [
  item("/", "primary"),
  item("/jobs", "primary"),
  item("/resumes", "primary"),
  item("/profile", "primary"),
  item("/interview", "primary"),
  item("/ai", "space", createElement(RobotOutlined)),
  item("/settings", "space"),
];

/** Retained for shared overlay code: Lite exposes no desktop-only placeholders. */
export const DESKTOP_ONLY: Record<string, [string, string, string, string, string]> = {};

export function nameOf(key: string): string {
  return NAMES[key] ?? NAV.find((n) => n.key === key)?.name ?? V3.s_ff93ad0e;
}

export function navIcon(key: string): ReactNode {
  return NAV.find((n) => n.key === key)?.icon ?? createElement(AppstoreOutlined);
}
