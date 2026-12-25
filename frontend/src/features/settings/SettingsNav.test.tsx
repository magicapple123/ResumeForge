// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-020：设置页左侧导航 12 个条目左侧装饰图标的守卫。
 *
 * 守三件事：
 * 1. 图标映射与 `SETTINGS_SECTIONS` 一一对应（12 项、key 不重不漏、组件身份一致）；
 * 2. 每个导航项恰好一个 `aria-hidden="true"` 包裹的图标槽，槽内有一颗 svg；
 * 3. 可访问名仍是纯文字——图标自带的 `role="img"` / `aria-label` 被外层 `aria-hidden`
 *    藏掉，`getByRole("button", { name: 文案 })` 必须原样命中。
 *
 * 窄屏 Select 选项不加图标、分组标题不加图标，由 `SettingsNav.tsx` 的既有结构保证；
 * 深链与搜索索引只走 `settingsSections.ts` 的 key，不受图标字段影响。
 */
import { App as AntdApp } from "antd";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import {
  ApiOutlined,
  AudioOutlined,
  BellOutlined,
  BgColorsOutlined,
  BulbOutlined,
  ExperimentOutlined,
  HddOutlined,
  InteractionOutlined,
  LinkOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import SettingsNav from "./SettingsNav";
import { SETTINGS_SECTIONS } from "./settingsSections";
import type { SettingsSectionKey } from "./settingsSections";
import { t } from "../../i18n";

/** 分组键 → 导航图标组件（纯表断言，锁死一一对应关系）。 */
const EXPECTED_ICONS: Record<SettingsSectionKey, ComponentType> = {
  model: ApiOutlined,
  "assistant-behavior": RobotOutlined,
  "memory-skills": BulbOutlined,
  voice: AudioOutlined,
  connections: LinkOutlined,
  appearance: BgColorsOutlined,
  interaction: InteractionOutlined,
  notifications: BellOutlined,
  experimental: ExperimentOutlined,
  data: HddOutlined,
  backup: SafetyCertificateOutlined,
  about: QuestionCircleOutlined,
};

function renderNav(active: SettingsSectionKey) {
  const onChange = vi.fn();
  render(
    <AntdApp>
      <SettingsNav active={active} onChange={onChange} />
    </AntdApp>,
  );
  return onChange;
}

describe("设置导航图标映射", () => {
  it("covers all twelve sections with no duplicate or missing key", () => {
    expect(SETTINGS_SECTIONS).toHaveLength(12);
    const keys = SETTINGS_SECTIONS.map((section) => section.key);
    expect(new Set(keys).size).toBe(12);

    for (const section of SETTINGS_SECTIONS) {
      expect(section.icon, `分组 ${section.key} 的图标`).toBe(EXPECTED_ICONS[section.key]);
    }
  });
});

describe("设置导航图标渲染", () => {
  it("renders one hidden icon slot with an svg inside every item", () => {
    renderNav("model");

    const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".settings-nav-item"));
    expect(items).toHaveLength(12);

    for (const item of items) {
      const slots = item.querySelectorAll(".settings-nav-icon");
      expect(slots, item.dataset.section).toHaveLength(1);
      const slot = slots[0];
      expect(slot).toHaveAttribute("aria-hidden", "true");
      expect(slot.querySelectorAll("svg")).toHaveLength(1);
      expect(slot.querySelectorAll(".anticon")).toHaveLength(1);
    }
  });

  it("keeps the accessible name as plain text, without leaking the icon label", () => {
    renderNav("model");

    for (const section of SETTINGS_SECTIONS) {
      const button = screen.getByRole("button", { name: t(section.titleKey) });
      expect(button).toBeInTheDocument();
      // 图标已被外层 aria-hidden 藏进装饰槽，无障碍树里不应再出现裸 img 角色。
      expect(screen.queryByRole("img")).toBeNull();
    }
  });

  it("marks the active section with aria-current", () => {
    renderNav("backup");

    expect(screen.getByRole("button", { name: t("settings.tab.backup") })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("button", { name: t("settings.tab.model") })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
