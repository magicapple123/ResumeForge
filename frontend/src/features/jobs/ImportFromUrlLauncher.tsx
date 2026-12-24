// SPDX-License-Identifier: Apache-2.0
/**
 * 「从链接导入」入口（#16C）：按钮 + 弹窗自包含，页面只需放一个元素。
 * 导入成功后调用 onImported 让岗位广场刷新列表——按需求**不跳转、不自动入队**。
 *
 * 实验性功能（默认关闭）：开关关闭时不挂载按钮与弹窗（外层卸载内层，打开态随之销毁），
 * 桌面菜单事件由 `requestJobUrlImport` 与本组件内层双重把关，不会在关闭时偷偷弹窗。
 */
import { LinkOutlined } from "@ant-design/icons";
import { Button, Space, Tag } from "antd";
import type { ButtonProps } from "antd";
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  useExperimentalFeature,
  isExperimentalEnabled,
} from "../experimental/experimentalFeatures";
import { consumePendingJobUrlImport, OPEN_JOB_IMPORT_EVENT } from "../desktop/desktopJobImport";
import { ImportFromUrlModal } from "./ImportFromUrlModal";

interface Props {
  onImported: () => void;
  disabled?: boolean;
  buttonSize?: ButtonProps["size"];
}

export function ImportFromUrlLauncher(props: Props) {
  const enabled = useExperimentalFeature("jobUrlImport");
  useEffect(() => {
    // 开关被关掉时清掉可能残留的“待打开”标记，避免下次开启时被旧事件突然弹出。
    if (!enabled) consumePendingJobUrlImport();
  }, [enabled]);
  if (!enabled) return null;
  return <EnabledJobUrlImport {...props} />;
}

function EnabledJobUrlImport({ onImported, disabled, buttonSize }: Props) {
  useLocale();
  const [open, setOpen] = useState(false);

  // 桌面菜单「文件 → 从链接导入岗位…」（#34B）：菜单只发窗口事件，"打开哪套弹窗、
  // 导入后怎么刷新"仍然由页面这一份 launcher 决定（不重写第二套入口）。
  // 从别的页面跳过来时事件早于本组件挂载，所以再消费一次"待打开"标记。
  useEffect(() => {
    const openFromMenu = () => {
      if (isExperimentalEnabled("jobUrlImport")) setOpen(true);
    };
    window.addEventListener(OPEN_JOB_IMPORT_EVENT, openFromMenu);
    // 走宏任务而不是在 effect 体内同步 setState（避免多一轮渲染与 react-hooks 告警）。
    const pendingTimer = consumePendingJobUrlImport() ? setTimeout(openFromMenu, 0) : null;
    return () => {
      if (pendingTimer !== null) clearTimeout(pendingTimer);
      window.removeEventListener(OPEN_JOB_IMPORT_EVENT, openFromMenu);
    };
  }, []);

  return (
    <>
      <Button
        size={buttonSize}
        icon={<LinkOutlined />}
        disabled={disabled || undefined}
        onClick={() => setOpen(true)}
      >
        <Space size={4} wrap={false}>
          <span>{t("jobsImport.launcher")}</span>
          <Tag
            data-testid="beta-tag"
            title={t("externalEdit.beta.tooltip")}
            style={{ marginInlineEnd: 0 }}
          >
            {t("externalEdit.beta.tag")}
          </Tag>
        </Space>
      </Button>
      <ImportFromUrlModal open={open} onClose={() => setOpen(false)} onImported={onImported} />
    </>
  );
}
