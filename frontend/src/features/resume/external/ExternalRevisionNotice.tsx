// SPDX-License-Identifier: Apache-2.0
/**
 * 「正在查看历史版本」提示条（T12，来源口径见 #15）。
 *
 * 它和「原件」页的版本条是同一件事的两面：版本条说"当前是哪一版"，这条说"你现在
 * 看的**不是**当前版本"。两处必须用同一套来源标签（`revisions.source.*`），否则
 * 同一版在两条上会显示成两种说法。
 *
 * 从 `ExternalResumeDetailDrawer` 里抽出来是为了 500 行预算：弹层本身已经有五个页签、
 * 记录缓存与三条视图分支，再留着这段 JSX 就贴线了。
 */
import { Alert, Button } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../../utils/format";
import { revisionSourceKey } from "./blockGeometry";

/** 正在看的那一版：只带提示条需要的两项。 */
export interface VersionMoment {
  /** 那一版的时刻（ISO）。深链只给了版本 id 时为空串，提示条就不写时间。 */
  at: string;
  /** 来源协议值（`upload` / `edit` / `restore` / `recognize`）。空串 = 不知道来源。 */
  source: string;
}

export interface ExternalRevisionNoticeProps {
  viewing: VersionMoment;
  /** 「回到当前版本」：只收起提示条与那一版视图，不改任何数据。 */
  onBack: () => void;
}

/** 时间与来源各自可能缺失，四种组合各有自己的措辞（占位符不能留空）。 */
export function revisionNoticeText(viewing: VersionMoment): string {
  const hasTime = viewing.at.length > 0;
  const hasSource = viewing.source.length > 0;
  if (hasSource && hasTime) {
    return t("externalEdit.versionView.noticeWithSource", {
      source: t(revisionSourceKey(viewing.source)),
      time: formatDateTime(viewing.at),
    });
  }
  if (hasSource) {
    return t("externalEdit.versionView.noticeSourceNoTime", {
      source: t(revisionSourceKey(viewing.source)),
    });
  }
  return hasTime
    ? t("externalEdit.versionView.notice", { time: formatDateTime(viewing.at) })
    : t("externalEdit.versionView.noticeNoTime");
}

export function ExternalRevisionNotice({ viewing, onBack }: ExternalRevisionNoticeProps) {
  useLocale();
  return (
    <Alert
      data-testid="external-viewing-revision"
      type="info"
      showIcon
      className="rf-ext-version-notice"
      title={revisionNoticeText(viewing)}
      action={
        <Button size="small" data-testid="external-view-current" onClick={onBack}>
          {t("externalEdit.versionView.back")}
        </Button>
      }
    />
  );
}

export default ExternalRevisionNotice;
