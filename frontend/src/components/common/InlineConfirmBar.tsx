// SPDX-License-Identifier: Apache-2.0
/**
 * 弹层内的**就地确认条**（P3：弹层文件里不许再开 `modal.confirm`）。
 *
 * 为什么是"条"而不是 `Popconfirm`：这两处都是「后台结果回来时自动发问」——没有用户
 * 点击的触发元素可以包，硬套 Popconfirm 会让交互变成"点哪儿都不对"。确认条紧贴被
 * 影响的内容（列表 / 表单）上方，用户能对着自己刚写的东西决定替换还是保留。
 *
 * 「保留当前」语义固定为"只收起这条提示，下面的内容一个字都不动"——调用方不要
 * 在 onKeep 里顺手清别的状态。
 */
import { Alert, Button, Space } from "antd";

interface Props {
  /** 外层 class，用来区分是哪一屏（样式与测试选择器都靠它）。 */
  className: string;
  title: string;
  description: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  onKeep: () => void;
}

export default function InlineConfirmBar({
  className,
  title,
  description,
  confirmLabel,
  keepLabel,
  onConfirm,
  onKeep,
}: Props) {
  return (
    <Alert
      className={className}
      type="warning"
      showIcon
      title={title}
      description={description}
      action={
        <Space size={8}>
          <Button type="primary" size="small" onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button size="small" onClick={onKeep}>
            {keepLabel}
          </Button>
        </Space>
      }
    />
  );
}
