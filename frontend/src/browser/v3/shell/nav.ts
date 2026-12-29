// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Navigation single source for browser v3: desktop groups stay, browser adds AI + search. */
import { AppstoreOutlined, GlobalOutlined, RobotOutlined } from "@ant-design/icons";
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
  "/apply": V3.s_5c0094c1,
  "/webform": V3.s_9f447301,
  "/mail": V3.s_1c8e4641,
  "/tracker": V3.s_128df67a,
  "/interview": V3.s_36897b6b,
  "/assistant": V3.s_21387fc2,
  "/settings": V3.s_7debf9cb,
  "/profile": V3.s_9b1387ac,
  "/favorites": V3.s_e6f497d8,
  "/materials": V3.s_dbf558f7,
  "/knowledge": V3.s_1dda51f9,
  "/skills": V3.s_8483cd2b,
  "/research": V3.s_b8d3501a,
  "/analytics": V3.s_03c392b4,
  "/claims": V3.s_df82db48,
  "/trash": V3.s_64ea8751,
  "/ai": V3.s_247ce472,
  "/search": V3.s_97b80399,
  "/resumes/external": V3.s_3c993446,
  "/claims/drill": V3.s_745f1d46,
};

export const NAV: V3NavItem[] = [
  ...NAVIGATION_ITEMS.map((item) => ({
    key: item.key,
    name: NAMES[item.key] ?? item.key,
    icon: item.icon,
    group: item.group,
  })),
  {
    key: "/ai",
    name: NAMES["/ai"],
    icon: createElement(RobotOutlined),
    group: "primary" as const,
  },
  {
    key: "/search",
    name: NAMES["/search"],
    icon: createElement(GlobalOutlined),
    group: "space" as const,
  },
];

/** Desktop-only destinations: title, why, browser alternative text, two substitute routes. */
export const DESKTOP_ONLY: Record<string, [string, string, string, string, string]> = {
  "/apply": [V3.s_5c0094c1, V3.s_db1dd4cf, V3.s_6a51829a, "/tracker", "/jobs"],
  "/webform": [V3.s_9f447301, V3.s_a05b0bc7, V3.s_34c5e4a9, "/profile", "/resumes"],
  "/mail": [V3.s_1c8e4641, V3.s_f7661468, V3.s_30616d48, "/tracker", "/materials"],
  "/assistant": [V3.s_21387fc2, V3.s_5c070201, V3.s_82d2168a, "/ai", "/search"],
  "/skills": [V3.s_8483cd2b, V3.s_85ba9558, V3.s_49ec5b22, "/ai", "/resumes"],
};

export function nameOf(key: string): string {
  return NAMES[key] ?? NAV.find((n) => n.key === key)?.name ?? V3.s_ff93ad0e;
}

export function navIcon(key: string): ReactNode {
  return NAV.find((n) => n.key === key)?.icon ?? createElement(AppstoreOutlined);
}
