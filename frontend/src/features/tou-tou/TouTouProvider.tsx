// SPDX-License-Identifier: Apache-2.0
/** 全局投投状态：开关持久化由设置 API 负责，页面间只共享当前运行态。 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { getAssistantOrbSetting } from "../../api/settings";
import { primeAskAssistantSetting } from "./askAssistantSetting";
import { TouTouContext } from "./touTouContext";
import type { SelectionActionOverrides } from "./touTouSelection";
import {
  TOU_TOU_SETTING_EVENT,
  type TouTouSettingEventDetail,
  type TouTouEdge,
  type TouTouStatus,
} from "./touTouTypes";

interface TouTouProviderProps {
  children: ReactNode;
}

export function TouTouProvider({ children }: TouTouProviderProps) {
  const [enabled, setEnabled] = useState(true);
  const [tipsEnabled, setTipsEnabled] = useState(true);
  const [selectionEnabled, setSelectionEnabled] = useState(true);
  // 按区域的动作表（#13B）：undefined = 没配过，浮条用代码默认表。
  const [selectionActions, setSelectionActions] = useState<SelectionActionOverrides | undefined>();
  const [edge, setEdge] = useState<TouTouEdge>("right");
  const [status, setStatus] = useState<TouTouStatus>("idle");

  useEffect(() => {
    let active = true;
    void getAssistantOrbSetting()
      .then((setting) => {
        if (!active) return;
        setEnabled(setting.enabled);
        // 后端 schema 是整对象：缺字段时保持默认开，不做半截更新。
        if (typeof setting.tips_enabled === "boolean") setTipsEnabled(setting.tips_enabled);
        if (typeof setting.selection_enabled === "boolean") {
          setSelectionEnabled(setting.selection_enabled);
        }
        // 问助手三项只有浮条点下去那一刻才用得上：顺手把它灌进模块级缓存，
        // 免得用户第一次点「问助手」先等一次网络。
        primeAskAssistantSetting(setting.ask_assistant);
        if (setting.selection_actions) setSelectionActions(setting.selection_actions);
      })
      .catch(() => {
        // 读取失败时保持默认开启，不能因为设置接口短暂不可用而丢失助手入口。
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleSettingChange = (event: Event) => {
      const detail = (event as CustomEvent<TouTouSettingEventDetail>).detail;
      if (typeof detail?.enabled === "boolean") setEnabled(detail.enabled);
      // tips_enabled / selection_enabled 可选：旧的事件生产方不带它们，缺省时保持现值不动。
      if (typeof detail?.tips_enabled === "boolean") setTipsEnabled(detail.tips_enabled);
      if (typeof detail?.selection_enabled === "boolean") {
        setSelectionEnabled(detail.selection_enabled);
      }
      // 保存后立刻刷新：浮条是下次划词才挂载的，它读的就是这份缓存与动作表。
      if (detail?.ask_assistant) primeAskAssistantSetting(detail.ask_assistant);
      if (detail?.selection_actions) setSelectionActions(detail.selection_actions);
    };
    window.addEventListener(TOU_TOU_SETTING_EVENT, handleSettingChange);
    return () => window.removeEventListener(TOU_TOU_SETTING_EVENT, handleSettingChange);
  }, []);

  const value = useMemo(
    () => ({
      enabled,
      tipsEnabled,
      selectionEnabled,
      selectionActions,
      edge,
      status,
      setEdge,
      setStatus,
    }),
    [enabled, tipsEnabled, selectionEnabled, selectionActions, edge, status],
  );
  return <TouTouContext.Provider value={value}>{children}</TouTouContext.Provider>;
}
