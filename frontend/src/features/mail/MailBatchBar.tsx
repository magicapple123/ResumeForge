// SPDX-License-Identifier: Apache-2.0
/**
 * 批量操作栏（Q-10 · #22）：列表多选之后才出现，目前只有「AI 识别」一件事。
 *
 * 为什么单独一个组件而不是塞进 `MailList`：它是"选中状态"的界面契约（几封、全选、
 * 清空、发起识别），列表本体只负责渲染行。**取消入口不在这里**——识别起的是服务端
 * 任务，取消统一在页头的任务条上（那里才有进度与"真的停了"的反馈）。
 */
import { RobotOutlined } from "@ant-design/icons";
import { Button, Space } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";

interface Props {
  /** 已选邮件数（调用方只在 > 0 时渲染本栏，这里不重复判空）。 */
  count: number;
  /** 列表里还有没被选中的行（决定「全选本页」是否有意义）。 */
  canSelectAll: boolean;
  /** 识别任务在跑：按钮转圈、避免重复起任务。 */
  busy: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onAiClassify: () => void;
}

export default function MailBatchBar({
  count,
  canSelectAll,
  busy,
  onSelectAll,
  onClear,
  onAiClassify,
}: Props) {
  useLocale();
  return (
    <div
      className="rf-mail-batch-bar"
      role="toolbar"
      aria-label={t("mail.batch.selected", { count })}
    >
      <span className="rf-mail-batch-count">{t("mail.batch.selected", { count })}</span>
      <Space size={8} wrap>
        {canSelectAll ? (
          <Button size="small" type="text" onClick={onSelectAll}>
            {t("mail.batch.selectAll")}
          </Button>
        ) : null}
        <Button size="small" type="text" onClick={onClear}>
          {t("mail.batch.clear")}
        </Button>
        <Button
          size="small"
          type="primary"
          icon={
            <span aria-hidden="true">
              <RobotOutlined />
            </span>
          }
          loading={busy}
          onClick={onAiClassify}
        >
          {t("mail.batch.aiClassify")}
        </Button>
      </Space>
    </div>
  );
}
