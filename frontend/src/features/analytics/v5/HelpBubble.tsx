// SPDX-License-Identifier: Apache-2.0
/**
 * 标题右侧的「统计口径」就地气泡（V5）。
 *
 * 行为约束（与原型一一对应）：
 * - 仅标题右侧这一个问号按钮；不使用 Drawer / Modal，不推动布局。
 * - 再点按钮、点击外部、focus 移出、Esc 都关闭；关闭后焦点回到触发按钮。
 * - 面板是 `region`，带独立 aria-label；打开时才挂载。
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { Button, Typography } from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AnalyticsDashboard } from "../../../types";

interface HelpBubbleProps {
  data: AnalyticsDashboard;
}

type TitleValues = Record<string, string | number>;

/**
 * 把带 `{name}` 占位符的模板拆成「字面段 + 值段」数组，段边界与原型 H5 的文本节点
 * 分组逐段一致（如「阶段转化 · 」「107」「 / 」「115」「 条有状态历史」）。
 */
function titleSegments(template: string, values: TitleValues): string[] {
  const segments: string[] = [];
  const placeholder = /\{(\w+)\}/g;
  let last = 0;
  let match = placeholder.exec(template);
  while (match) {
    if (match.index > last) segments.push(template.slice(last, match.index));
    segments.push(String(values[match[1]] ?? match[0]));
    last = match.index + match[0].length;
    match = placeholder.exec(template);
  }
  if (last < template.length) segments.push(template.slice(last));
  return segments;
}

/** 分段标题：每段渲染为独立裸文本节点（Fragment 不产生额外元素），不改变任何文案字眼。 */
function SegmentedTitle({ template, values }: { template: string; values: TitleValues }) {
  return (
    <>
      {titleSegments(template, values).map((segment, index) => (
        <Fragment key={index}>{segment}</Fragment>
      ))}
    </>
  );
}

export default function HelpBubble({ data }: HelpBubbleProps) {
  useLocale();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const unknownChannel = data.channel_stats.find((item) => item.channel === "unknown")?.total ?? 0;
  const pending = Math.max(0, data.total_applications - data.valid_applications);
  const unlinked = Math.max(0, data.total_applications - data.track_resume_linked_count);
  const offerRate = data.valid_applications
    ? `${+((data.offer_count / data.valid_applications) * 100).toFixed(1)}%`
    : "—";

  return (
    <div className="rf-help" ref={rootRef}>
      <Button
        ref={triggerRef}
        type="text"
        size="small"
        icon={<QuestionCircleOutlined />}
        aria-label={t("analyticsPage.v5.help.aria")}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      />
      {open ? (
        <div className="rf-info" role="region" aria-label={t("analyticsPage.v5.help.panelAria")}>
          <div className="rf-ht">
            <strong>{t("analyticsPage.v5.help.title")}</strong>
            <Button
              type="text"
              size="small"
              aria-label={t("analyticsPage.v5.help.close")}
              onClick={close}
            >
              ×
            </Button>
          </div>
          <Typography.Title level={5}>
            <SegmentedTitle
              template={t("analyticsPage.v5.help.cohortTitle")}
              values={{
                eventTracked: data.cohort.event_track_count,
                total: data.total_applications,
              }}
            />
          </Typography.Title>
          <p>{t("analyticsPage.v5.help.cohortBody1")}</p>
          <p>
            {t("analyticsPage.v5.help.cohortBody2", {
              historical: data.cohort.historical_track_count,
              undated: data.cohort.undated_event_count,
            })}
          </p>
          <Typography.Title level={5}>
            <SegmentedTitle
              template={t("analyticsPage.v5.help.effectTitle")}
              values={{ valid: data.valid_applications }}
            />
          </Typography.Title>
          <p>
            {t("analyticsPage.v5.help.effectBody1", {
              pending,
              offerRate,
              offerCount: data.offer_count,
              valid: data.valid_applications,
            })}
          </p>
          <p>
            {t("analyticsPage.v5.help.effectBody2", {
              unknown: unknownChannel,
              unlinked,
            })}
          </p>
          <p>{t("analyticsPage.v5.help.effectBody3")}</p>
          <Typography.Title level={5}>
            <SegmentedTitle template={t("analyticsPage.v5.help.exportTitle")} values={{}} />
          </Typography.Title>
          <p>{t("analyticsPage.v5.help.exportBody")}</p>
        </div>
      ) : null}
    </div>
  );
}
