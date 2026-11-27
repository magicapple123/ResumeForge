// SPDX-License-Identifier: Apache-2.0
/** 深链定位条（#38）：目标岗位被当前筛选排除时，给一条「清除筛选并定位」。 */
import { Alert, Button } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  onClear: () => void;
}

export default function JobPositionNotice({ onClear }: Props) {
  useLocale();
  return (
    <Alert
      className="job-position-notice"
      type="warning"
      showIcon
      title={t("jobsPage.position.missing")}
      action={
        <Button size="small" onClick={onClear}>
          {t("jobsPage.position.clearAndLocate")}
        </Button>
      }
    />
  );
}
