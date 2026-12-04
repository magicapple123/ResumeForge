// SPDX-License-Identifier: Apache-2.0
/**
 * 导入弹窗的底栏（#16C 既有动作 + #17 的整批停止）。
 *
 * 底栏只放动作，不放说明（说明在正文里）；按钮文案沿用既有语言包 key，
 * 单一动作出口保持"补齐详情 / 停止 / 取消 / 导入"四档不变。
 */
import { Button, Flex, Space, Typography } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { DetailFillProgress } from "./useDetailFill";

interface Props {
  selectedCount: number;
  pendingCount: number;
  detailProgress: DetailFillProgress | null;
  /** 整批还在抓（等待或在飞）。 */
  running: boolean;
  importing: boolean;
  busy: boolean;
  onFill: () => void;
  onStop: () => void;
  onCancelBatch: () => void;
  onClose: () => void;
  onImport: () => void;
}

export function ImportUrlFooter({
  selectedCount,
  pendingCount,
  detailProgress,
  running,
  importing,
  busy,
  onFill,
  onStop,
  onCancelBatch,
  onClose,
  onImport,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  return (
    <Flex justify="space-between" align="center" gap={12} wrap>
      <Space wrap>
        <Typography.Text type="secondary">
          {t("jobsImport.selected", { count: selectedCount })}
        </Typography.Text>
        {/* 补详情是按来源分批串行的，进度必须常驻可见（结果列表挪进折叠区后它也在这里）。 */}
        {detailProgress ? (
          <Typography.Text type="secondary">
            {t("jobsImport.progress.details", {
              done: detailProgress.done,
              total: detailProgress.total,
            })}
          </Typography.Text>
        ) : null}
        <Button
          disabled={busy || pendingCount === 0}
          onClick={onFill}
          loading={detailProgress !== null}
        >
          {t("jobsImport.action.fetchDetails", { count: pendingCount })}
        </Button>
        {detailProgress ? (
          <Button danger onClick={onStop}>
            {t("jobsImport.action.stopDetails")}
          </Button>
        ) : null}
        {running ? (
          <Button danger onClick={onCancelBatch}>
            {t("jobsImport.batch.cancel")}
          </Button>
        ) : null}
      </Space>
      <Space>
        <Button disabled={busy} onClick={onClose}>
          {t("common.action.cancel")}
        </Button>
        <Button
          type="primary"
          loading={importing}
          disabled={busy || selectedCount === 0}
          onClick={onImport}
        >
          {t("jobsImport.action.import", { count: selectedCount })}
        </Button>
      </Space>
    </Flex>
  );
}
