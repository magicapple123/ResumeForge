// SPDX-License-Identifier: Apache-2.0
/** Settings Lite: eight real sections matching the final prototype. */
import {
  BgColorsOutlined,
  BellOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  InfoCircleOutlined,
  RocketOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { Button } from "antd";
import type { ReactNode } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { useV3 } from "../../ui/context";
import { Heading, Pick } from "../../ui/primitives";
import AppearanceTab from "./AppearanceTab";
import {
  AboutSection,
  AiSection,
  AppSection,
  DataSection,
  DesktopSection,
  ReminderSection,
} from "./LiteSections";
import StorageTab from "./StorageTab";
import "./settings.css";

const KEYS = [
  "appearance",
  "ai",
  "data",
  "storage",
  "reminder",
  "app",
  "about",
  "desktop",
] as const;
type SettingsTab = (typeof KEYS)[number];

const LABELS: Record<SettingsTab, string> = {
  appearance: V3.lite_set_appearance,
  ai: V3.lite_set_ai,
  data: V3.lite_set_data,
  storage: V3.lite_set_storage,
  reminder: V3.lite_set_reminder,
  app: V3.lite_set_app,
  about: V3.lite_set_about,
  desktop: V3.lite_set_desktop,
};

const ICONS: Record<SettingsTab, ReactNode> = {
  appearance: <BgColorsOutlined />,
  ai: <RobotOutlined />,
  data: <DatabaseOutlined />,
  storage: <CloudServerOutlined />,
  reminder: <BellOutlined />,
  app: <RocketOutlined />,
  about: <InfoCircleOutlined />,
  desktop: <DesktopOutlined />,
};

function resolveTab(raw: string | null): SettingsTab {
  if (!raw) return "appearance";
  if ((KEYS as readonly string[]).includes(raw)) return raw as SettingsTab;
  if (raw === "backup" || raw === V3.s_656cd58f || raw === V3.s_429e2e37) return "data";
  if (raw === "version" || raw === V3.s_96cfb158) return "about";
  if (raw === V3.s_29b208b6) return "appearance";
  return "appearance";
}

export default function SettingsPage() {
  const { go, small, tab } = useV3();
  const current = resolveTab(tab);
  const switchTab = (next: string) => {
    if (next === current) return;
    go(`/settings?tab=${encodeURIComponent(next)}`);
  };

  return (
    <>
      <Heading title={V3.s_7debf9cb} />
      <div className="two profileTwo">
        {small ? (
          <Pick
            label={V3.s_6e89d3a3}
            className="wide"
            value={LABELS[current]}
            onChange={(label) => {
              const found = KEYS.find((key) => LABELS[key] === label);
              if (found) switchTab(found);
            }}
            list={KEYS.map((key) => LABELS[key])}
          />
        ) : (
          <nav className="subnav">
            {KEYS.map((key) => (
              <Button
                key={key}
                type="text"
                className={key === current ? "chosen" : ""}
                icon={ICONS[key]}
                onClick={() => switchTab(key)}
              >
                {LABELS[key]}
              </Button>
            ))}
          </nav>
        )}
        <div className="stack">
          {current === "appearance" ? <AppearanceTab /> : null}
          {current === "ai" ? <AiSection /> : null}
          {current === "data" ? <DataSection /> : null}
          {current === "storage" ? <StorageTab /> : null}
          {current === "reminder" ? <ReminderSection /> : null}
          {current === "app" ? <AppSection /> : null}
          {current === "about" ? <AboutSection /> : null}
          {current === "desktop" ? <DesktopSection /> : null}
        </div>
      </div>
    </>
  );
}
