// SPDX-License-Identifier: Apache-2.0
/**
 * 手动备份的「怎么用」弹层（#5）：四步说明 + 两条不可回避的警告。
 *
 * 只做引导，不做一键恢复：应用没有恢复接口，硬做一个「恢复」按钮会绕过 WAL、数据集指针
 * 与失败回滚。这里把文件替换步骤写清楚，并让「打开备份目录」真的可用。
 */
import { App, Alert, Button, Modal, Space, Steps, Typography } from "antd";
import { useState } from "react";
import { GITHUB_REPO } from "../../config";
import { revealBackupDirectory } from "../../api/storage";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

const STEPS = [
  { title: "backupStatus.restore.step1.title", content: "backupStatus.restore.step1" },
  { title: "backupStatus.restore.step2.title", content: "backupStatus.restore.step2" },
  { title: "backupStatus.restore.step3.title", content: "backupStatus.restore.step3" },
  { title: "backupStatus.restore.step4.title", content: "backupStatus.restore.step4" },
] as const;

const DOCS_URL = `${GITHUB_REPO}/blob/main/docs/upgrading.md`;

export default function RestoreGuideModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useLocale();
  const { message } = App.useApp();
  const [revealing, setRevealing] = useState(false);

  const reveal = async () => {
    setRevealing(true);
    try {
      await revealBackupDirectory("backups");
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("backupStatus.restore.openFailed"));
    } finally {
      setRevealing(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t("backupStatus.restore.title")}
      onCancel={onClose}
      width={620}
      footer={
        <Space wrap>
          <Button onClick={() => window.open(DOCS_URL, "_blank", "noopener,noreferrer")}>
            {t("backupStatus.restore.openDocs")}
          </Button>
          <Button type="primary" loading={revealing} onClick={() => void reveal()}>
            {t("backupStatus.restore.openBackups")}
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Alert type="warning" showIcon title={t("backupStatus.restore.warning.noOneClick")} />
        <Alert type="warning" showIcon title={t("backupStatus.restore.warning.loseNew")} />
        <Steps
          orientation="vertical"
          size="small"
          items={STEPS.map((step) => ({
            title: t(step.title),
            content: t(step.content),
          }))}
        />
        <Typography.Text type="secondary">{t("backupStatus.restore.footerHint")}</Typography.Text>
      </Space>
    </Modal>
  );
}
