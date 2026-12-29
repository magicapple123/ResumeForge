// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Settings (S42–S50): seven real sections in the prototype's subnav + panel layout. */
import {
  CloudDownloadOutlined,
  DatabaseOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  RobotOutlined,
  SunOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { Button } from "antd";
import type { ReactNode } from "react";
import { useV3 } from "../../ui/context";
import { Heading, LinkBtn, Pick } from "../../ui/primitives";
import AppearanceTab from "./AppearanceTab";
import AutoBackupTab from "./AutoBackupTab";
import BackupTab from "./BackupTab";
import DatasetsTab from "./DatasetsTab";
import RecoveryTab from "./RecoveryTab";
import StorageTab from "./StorageTab";
import VersionTab from "./VersionTab";
import "./settings.css";

const TABS = [
  V3.s_429e2e37,
  V3.s_fc2b4735,
  V3.s_656cd58f,
  V3.s_64c37620,
  V3.s_a0520754,
  V3.s_29b208b6,
  V3.s_96cfb158,
] as const;
type SettingsTab = (typeof TABS)[number];

const ICONS: Record<SettingsTab, ReactNode> = {
  [V3.s_429e2e37]: <DatabaseOutlined />,
  [V3.s_fc2b4735]: <FolderOpenOutlined />,
  [V3.s_656cd58f]: <CloudDownloadOutlined />,
  [V3.s_64c37620]: <SyncOutlined />,
  [V3.s_a0520754]: <HistoryOutlined />,
  [V3.s_29b208b6]: <SunOutlined />,
  [V3.s_96cfb158]: <InfoCircleOutlined />,
};

function isSettingsTab(value: string | null): value is SettingsTab {
  return value !== null && (TABS as readonly string[]).includes(value);
}

export default function SettingsPage() {
  const { go, open, small, tab } = useV3();
  const current: SettingsTab = isSettingsTab(tab) ? tab : V3.s_429e2e37;
  const switchTab = (next: string) => {
    if (next === current) return;
    go(`/settings?tab=${encodeURIComponent(next)}`);
  };

  return (
    <>
      <Heading
        title={V3.s_7debf9cb}
        extra={
          <LinkBtn icon={<RobotOutlined />} onClick={() => open("model")}>
            {V3.s_592dbb29}
          </LinkBtn>
        }
      />
      <div className="two settingsTwo">
        {small ? (
          <Pick
            label={V3.s_6e89d3a3}
            className="wide"
            value={current}
            onChange={switchTab}
            list={TABS}
          />
        ) : (
          <nav className="subnav">
            {TABS.map((name) => (
              <Button
                key={name}
                type="text"
                className={name === current ? "chosen" : ""}
                icon={ICONS[name]}
                onClick={() => switchTab(name)}
              >
                {name}
              </Button>
            ))}
          </nav>
        )}
        <div className="stack">
          {current === V3.s_429e2e37 ? <StorageTab /> : null}
          {current === V3.s_fc2b4735 ? <DatasetsTab /> : null}
          {current === V3.s_656cd58f ? <BackupTab /> : null}
          {current === V3.s_64c37620 ? <AutoBackupTab /> : null}
          {current === V3.s_a0520754 ? <RecoveryTab /> : null}
          {current === V3.s_29b208b6 ? <AppearanceTab /> : null}
          {current === V3.s_96cfb158 ? <VersionTab /> : null}
        </div>
      </div>
    </>
  );
}
