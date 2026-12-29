// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Lite header tools: version badge, local save indicator, theme toggle and settings. */
import { CheckCircleOutlined, MoonOutlined, SettingOutlined, SunOutlined } from "@ant-design/icons";
import { Button } from "antd";
import type { SaveStatus } from "../../core/model";
import { useV3 } from "../ui/context";
import { Ico } from "../ui/primitives";

export interface V3HeaderProps {
  saveStatus: SaveStatus;
  mode: string;
  onModeChange: (mode: string) => void;
  onOpen: (id: string) => void;
  dark: boolean;
  onToggleTheme: () => void;
}

export default function V3Header({ saveStatus, onOpen, dark, onToggleTheme }: V3HeaderProps) {
  const { go, small } = useV3();
  const saveLabel =
    saveStatus.status === "saving"
      ? V3.s_9ca32f98
      : saveStatus.status === "error"
        ? V3.s_40525a73
        : V3.s_1f950d5a;
  const saveTone = saveStatus.status === "error" ? "#c0392b" : undefined;
  return (
    <div className="toptools">
      <Button type="text" className="preview" onClick={() => onOpen("version")}>
        {small ? V3.s_6ab7bdf2 : V3.lite_version_preview}
      </Button>
      {!small ? (
        <span
          className="saved"
          title={V3.s_820a8fc7}
          style={saveTone ? { color: saveTone } : undefined}
          data-testid="save-status"
          data-status={saveStatus.status}
        >
          <CheckCircleOutlined /> {saveLabel}
        </span>
      ) : null}
      <Ico title={V3.s_09b58aa3} onClick={onToggleTheme}>
        {dark ? <SunOutlined /> : <MoonOutlined />}
      </Ico>
      <Ico title={V3.s_7debf9cb} onClick={() => go("/settings")}>
        <SettingOutlined />
      </Ico>
    </div>
  );
}
