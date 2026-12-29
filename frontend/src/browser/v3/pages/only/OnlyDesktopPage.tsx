// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { Button } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { useBrowserPlatform } from "../../../platform/context";
import { useV3 } from "../../ui/context";
import { Action, LinkBtn, Panel } from "../../ui/primitives";
import { DESKTOP_ONLY, navIcon, nameOf } from "../../shell/nav";

export default function OnlyDesktopPage({ route }: { route: string }) {
  const { go, open } = useV3();
  const platform = useBrowserPlatform();
  const [title, why, alt, a, b] = DESKTOP_ONLY[`/${route}`] ?? DESKTOP_ONLY["/apply"];
  return (
    <Panel cls="only">
      <div className="onlycontent">
        <div className="symbol blue">{navIcon(`/${route}`)}</div>
        <div>
          <div className="row wrap">
            <h1>{title}</h1>
            <span className="edition">{V3.s_875cda85}</span>
          </div>
          <p>{why}</p>
        </div>
        <div className="stack">
          <b>{V3.s_e48dee32}</b>
          <p>{alt}</p>
          <div className="row wrap">
            <Action type="primary" icon={navIcon(a)} onClick={() => go(a)}>
              {nameOf(a)}
            </Action>
            <Action icon={navIcon(b)} onClick={() => go(b)}>
              {nameOf(b)}
            </Action>
          </div>
        </div>
        <div className="rule stack">
          <p>{V3.s_e3275518}</p>
          <div className="row wrap">
            <Button
              type="link"
              className="link"
              icon={<DownloadOutlined />}
              target="_blank"
              rel="noopener"
              href={platform.version.desktopReleasesUrl}
            >
              {V3.s_6fd0b878}
            </Button>
            <LinkBtn onClick={() => open("desktop")}>{V3.s_ffbeb531}</LinkBtn>
            <LinkBtn onClick={() => go(V3.s_9d01050d)}>{V3.s_64981fe0}</LinkBtn>
          </div>
        </div>
      </div>
    </Panel>
  );
}
