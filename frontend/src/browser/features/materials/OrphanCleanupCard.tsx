// SPDX-License-Identifier: Apache-2.0
/** Stored bytes without a user_file row (failed rollback/cleanup) stay visible for a retry. */
import { Alert, Button, Tag } from "antd";
import type { Translate } from "./display";
import { formatFileSize } from "./format";
import type { MaterialAsset } from "./repository";

interface Props {
  orphans: MaterialAsset[];
  t: Translate;
  cleaningName: string | null;
  onCleanup: (asset: MaterialAsset) => void;
}

export default function OrphanCleanupCard({ orphans, t, cleaningName, onCleanup }: Props) {
  return (
    <section className="bp-card browser-materials-orphans" data-testid="materials-orphan-list">
      <h2 className="bp-card-title">{t("browserMaterials.orphans.title")}</h2>
      <Alert type="warning" showIcon title={t("browserMaterials.orphans.description")} />
      <ul className="browser-materials-orphan-list">
        {orphans.map((asset, index) => (
          <li
            key={asset.name}
            className="browser-materials-orphan"
            data-testid={`materials-orphan-${index}`}
          >
            <div>
              <div className="browser-materials-orphan-name">{asset.name}</div>
              <div className="browser-materials-orphan-meta">
                <Tag color="orange">{t("browserMaterials.orphans.pendingTag")}</Tag>
                <span>{formatFileSize(asset.size)}</span>
              </div>
            </div>
            <Button
              danger
              loading={cleaningName === asset.name}
              disabled={cleaningName !== null && cleaningName !== asset.name ? true : undefined}
              onClick={() => onCleanup(asset)}
              aria-label={t("browserMaterials.orphans.cleanAria", { name: asset.name })}
              className="bp-touch-target"
              data-testid={`materials-orphan-clean-${index}`}
            >
              {cleaningName === asset.name
                ? t("browserMaterials.orphans.cleanup")
                : t("browserMaterials.orphans.clean")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
