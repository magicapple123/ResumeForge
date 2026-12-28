// SPDX-License-Identifier: Apache-2.0
/** Shared menu-item builder for desktop and browser shells. */
import { Tag } from "antd";
import type { MenuProps } from "antd";
import { t } from "../../i18n";
import type { ReactNode } from "react";
import type { MessageKey } from "../../i18n";

export interface ShellNavigationItem {
  key: string;
  icon: ReactNode;
  labelKey: MessageKey;
  /** Desktop-only destination shown in the browser preview as an explanatory link. */
  desktopOnly?: boolean;
}

export interface ShellMenuBuildOptions {
  /** Called when the label is hovered/focused so the desktop shell can preload chunks. */
  onHover?: (key: string) => void;
  /** When set, desktop-only items render a small tag and include it in their accessible name. */
  desktopOnlyLabel?: string;
}

export function buildShellMenuItems(
  items: readonly ShellNavigationItem[],
  options: ShellMenuBuildOptions = {},
): MenuProps["items"] {
  return items.map((item) => {
    const labelText = t(item.labelKey);
    const desktopOnly = Boolean(item.desktopOnly && options.desktopOnlyLabel);
    return {
      key: item.key,
      icon: item.icon,
      "aria-label": desktopOnly ? `${labelText} · ${options.desktopOnlyLabel}` : labelText,
      label: (
        <span
          className="app-nav-label"
          onMouseEnter={() => options.onHover?.(item.key)}
          onFocus={() => options.onHover?.(item.key)}
        >
          <span className="app-nav-label-text">{labelText}</span>
          {desktopOnly ? (
            <Tag bordered={false} className="app-nav-desktop-only">
              {options.desktopOnlyLabel}
            </Tag>
          ) : null}
        </span>
      ),
    };
  });
}
