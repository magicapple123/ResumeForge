// SPDX-License-Identifier: Apache-2.0
/**
 * 备份用途引导（#5）：先回答「三种备份分别什么时候用」，再让用户看下面的两张卡。
 *
 * 三栏是并列关系，不是步骤；「数据集导出」给一个真链接（跳到设置页的「数据」分组），
 * 另外两条只解释去哪儿，不硬造不可达的按钮。
 */
import { Card, Col, Row, Typography } from "antd";
import { Link } from "react-router-dom";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

const GUIDE_ITEMS = [
  {
    key: "export",
    titleKey: "backupStatus.guide.export.title",
    bodyKey: "backupStatus.guide.export.body",
  },
  {
    key: "snapshot",
    titleKey: "backupStatus.guide.snapshot.title",
    bodyKey: "backupStatus.guide.snapshot.body",
  },
  {
    key: "trash",
    titleKey: "backupStatus.guide.trash.title",
    bodyKey: "backupStatus.guide.trash.body",
  },
] as const;

export default function BackupUsageGuide() {
  useLocale();
  return (
    <Card className="settings-card backup-usage-guide" title={t("backupStatus.guide.title")}>
      <Row gutter={[16, 16]}>
        {GUIDE_ITEMS.map((item) => (
          <Col key={item.key} xs={24} md={8}>
            <div className="backup-usage-guide__item">
              <Typography.Text strong>{t(item.titleKey)}</Typography.Text>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                {t(item.bodyKey)}
              </Typography.Paragraph>
              {item.key === "export" ? (
                <Link to="/settings?tab=data">{t("backupStatus.guide.export.action")}</Link>
              ) : null}
            </div>
          </Col>
        ))}
      </Row>
    </Card>
  );
}
