// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Browser v3 header tools: mirrors the reviewed prototype's right-hand tool cluster. */
import {
  AppstoreOutlined,
  BellOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  DownOutlined,
  DownloadOutlined,
  InfoCircleOutlined,
  MoonOutlined,
  MoreOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  SunOutlined,
} from "@ant-design/icons";
import { Button, Dropdown, Segmented } from "antd";
import type { MenuProps } from "antd";
import { useMemo } from "react";
import type { DatasetSummary, SaveStatus } from "../../core/model";
import { useV3, type ThemeMode } from "../ui/context";
import { Ico } from "../ui/primitives";
import { NAV, nameOf } from "./nav";
export interface V3HeaderProps {
  datasets: DatasetSummary[];
  activeId: string;
  switching: boolean;
  onSwitchDataset: (id: string) => void;
  saveStatus: SaveStatus;
  mode: ThemeMode;
  onModeChange: (mode: ThemeMode) => void;
  onOpen: (id: string) => void;
}

const MORE_MENU: MenuProps["items"] = [
  { key: "version", icon: <InfoCircleOutlined />, label: V3.s_0b778178 },
  { key: "backup", icon: <DatabaseOutlined />, label: V3.s_9199a160 },
  { key: "display", icon: <SunOutlined />, label: V3.s_29b208b6 },
  { key: "install", icon: <DownloadOutlined />, label: V3.s_5525dac5 },
  { key: "desktop", icon: <DesktopOutlined />, label: V3.s_e38c47f2 },
  { key: "guide", icon: <QuestionCircleOutlined />, label: V3.s_06c1e769 },
];

export default function V3Header({
  datasets,
  activeId,
  switching,
  onSwitchDataset,
  saveStatus,
  mode,
  onModeChange,
  onOpen,
}: V3HeaderProps) {
  const { path, go, small } = useV3();
  const spaceItems = NAV.filter((n) => n.group === "space" && n.key !== "/search");
  const here = spaceItems.find((n) => n.key === path);

  const modeValue =
    mode === V3.s_80ec9e2b ? V3.s_80ec9e2b : mode === V3.s_30b2c979 ? V3.s_30b2c979 : V3.s_f4bbd91f;
  const datasetName = datasets.find((d) => d.id === activeId)?.name ?? V3.s_543d92f0;

  const datasetMenu: MenuProps = useMemo(() => {
    const datasetItems: MenuProps["items"] = datasets.map((d) => ({
      key: `ds:${d.id}`,
      label: d.name,
    }));
    return {
      selectedKeys: [`ds:${activeId}`],
      items: [
        ...datasetItems,
        { type: "divider" as const },
        { key: "manage", label: V3.s_2aa8aa6b },
      ],
      onClick: ({ key }) => {
        if (key === "manage") {
          go(V3.s_f967f533);
          return;
        }
        const id = String(key).replace(/^ds:/, "");
        if (id !== activeId) onSwitchDataset(id);
      },
    };
  }, [datasets, activeId, go, onSwitchDataset]);

  const saveLabel =
    saveStatus.status === "saving"
      ? V3.s_9ca32f98
      : saveStatus.status === "error"
        ? V3.s_40525a73
        : V3.s_1f950d5a;
  const saveTone = saveStatus.status === "error" ? "#c0392b" : undefined;

  return (
    <div className="toptools">
      {!small ? (
        <>
          <Button type="text" className="preview" onClick={() => onOpen("version")}>
            {V3.s_82423d67}
          </Button>
          <span
            className="saved"
            title={V3.s_820a8fc7}
            style={saveTone ? { color: saveTone } : undefined}
            data-testid="save-status"
            data-status={saveStatus.status}
          >
            <CheckCircleOutlined /> {saveLabel}
          </span>
          <div className="themebox">
            <Segmented
              aria-label={V3.s_09b58aa3}
              size="middle"
              options={[
                { icon: <SunOutlined />, value: V3.s_80ec9e2b, title: V3.s_80ec9e2b },
                { icon: <MoonOutlined />, value: V3.s_30b2c979, title: V3.s_30b2c979 },
                { icon: <DesktopOutlined />, value: V3.s_f4bbd91f, title: V3.s_f4bbd91f },
              ]}
              value={modeValue}
              onChange={(value) => onModeChange(value as ThemeMode)}
            />
          </div>
          <Dropdown trigger={["click"]} menu={datasetMenu}>
            <Button
              className="identity data"
              aria-label={V3.s_ddc98972}
              icon={<DatabaseOutlined />}
              loading={switching || undefined}
            >
              {datasetName} <DownOutlined />
            </Button>
          </Dropdown>
          <Button
            className="identity"
            aria-label={V3.s_cd6fd5dd}
            icon={<AppstoreOutlined />}
            onClick={() => onOpen("space")}
          >
            {here?.name ?? V3.s_cd6fd5dd} <DownOutlined />
          </Button>
        </>
      ) : (
        <>
          <Button
            type="text"
            className="preview"
            aria-label={V3.s_66bbb57e}
            onClick={() => onOpen("version")}
          >
            {V3.s_6ab7bdf2}
          </Button>
          <div className="stretch" />
        </>
      )}
      <Ico title={V3.s_97b80399} onClick={() => go("/search")}>
        <SearchOutlined />
      </Ico>
      {small ? (
        <Ico title={V3.s_cd6fd5dd} onClick={() => onOpen("space")}>
          <AppstoreOutlined />
        </Ico>
      ) : (
        <Ico title={V3.s_19a47794} onClick={() => go(V3.s_1930f928)}>
          <BellOutlined />
        </Ico>
      )}
      <Dropdown
        trigger={["click"]}
        menu={{
          items: MORE_MENU,
          onClick: ({ key }) => {
            if (key === "backup") go(V3.s_9d01050d);
            else if (key === "display") go(V3.s_4c386fbc);
            else onOpen(String(key));
          },
        }}
      >
        <Button type="text" aria-label={V3.s_dfd99945} icon={<MoreOutlined />} />
      </Dropdown>
    </div>
  );
}

export function editionName(key: string): string {
  return nameOf(key);
}
