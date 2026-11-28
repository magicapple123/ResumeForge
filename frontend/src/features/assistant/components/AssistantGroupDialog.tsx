// SPDX-License-Identifier: Apache-2.0
/** 会话分组编辑弹层：把「移动 / 新建 / 重命名」三种模式的措辞集中在一处（#34）。 */

import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import AssistantGroupModal from "./AssistantGroupModal";

export type GroupDialogMode = "move" | "create" | "createEmpty" | "rename";

interface Props {
  mode: GroupDialogMode;
  onChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  open: boolean;
  value: string;
}

const COPY = {
  move: {
    title: "assistantUi.group.move",
    description: "assistantUi.group.description",
    okText: "common.action.save",
  },
  create: {
    title: "assistantUi.group.createTitle",
    description: "assistantUi.group.createDescription",
    okText: "common.action.save",
  },
  createEmpty: {
    title: "assistantUi.group.createEmptyTitle",
    description: "assistantUi.group.createEmptyDescription",
    okText: "assistantUi.group.createEmptyAction",
  },
  rename: {
    title: "assistantUi.group.renameTitle",
    description: "assistantUi.group.renameDescription",
    okText: "assistantUi.group.renameAction",
  },
} as const;

export default function AssistantGroupDialog({
  mode,
  onChange,
  onClose,
  onConfirm,
  open,
  value,
}: Props) {
  useLocale();
  const copy = COPY[mode];
  return (
    <AssistantGroupModal
      open={open}
      value={value}
      onChange={onChange}
      onClose={onClose}
      onConfirm={onConfirm}
      title={t(copy.title)}
      description={t(copy.description)}
      okText={t(copy.okText)}
      okDisabled={!value.trim()}
    />
  );
}
