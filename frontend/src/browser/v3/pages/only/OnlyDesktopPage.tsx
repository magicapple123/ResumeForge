// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Notice shown for removed modules and retired URLs in ResumeForge Lite. */
import { DownloadOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useBrowserPlatform } from "../../../platform/context";
import { useV3 } from "../../ui/context";
import { Action, Panel } from "../../ui/primitives";

export default function OnlyDesktopPage() {
  const { go } = useV3();
  const platform = useBrowserPlatform();
  return (
    <Panel cls="only">
      <div className="onlycontent">
        <div className="symbol blue">
          <DownloadOutlined />
        </div>
        <div>
          <h1>{V3.lite_moved_title}</h1>
          <p>{V3.lite_moved_body}</p>
        </div>
        <div className="row wrap">
          <Action type="primary" onClick={() => go("/")}>
            {V3.lite_back_home}
          </Action>
          <Button
            icon={<DownloadOutlined />}
            target="_blank"
            rel="noopener"
            href={platform.version.desktopReleasesUrl}
          >
            {V3.lite_download_desktop}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
