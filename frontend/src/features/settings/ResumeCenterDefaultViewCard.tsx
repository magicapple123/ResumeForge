// SPDX-License-Identifier: Apache-2.0
/**
 * 设置 · 外观与语言 · 简历中心默认视图（Q2）。
 *
 * 只决定**从侧栏进入简历中心**时先显示内部还是外部简历；直接打开 `/resumes`、刷新、
 * 外部页的「返回简历中心」都保持原有行为，避免两条路径互相改写。即时保存，
 * 没有保存按钮（与语言卡片一致）。
 */
import { Card, Radio, Space, Typography } from "antd";
import { useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  type ResumeCenterDefaultView,
  readResumeCenterDefaultView,
  writeResumeCenterDefaultView,
} from "../../utils/resumeCenterDefaultView";

function OptionBody({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="settings-inline-option">
      <span className="settings-inline-option-title">{title}</span>
      <Typography.Text type="secondary" className="settings-inline-option-hint">
        {hint}
      </Typography.Text>
    </span>
  );
}

export default function ResumeCenterDefaultViewCard() {
  useLocale();
  const [view, setView] = useState<ResumeCenterDefaultView>(readResumeCenterDefaultView);

  const changeView = (next: ResumeCenterDefaultView) => {
    setView(next);
    writeResumeCenterDefaultView(next);
  };

  return (
    <Card className="settings-card" title={t("resumeCenterDefaultView.title")}>
      <Radio.Group
        value={view}
        onChange={(event) => changeView(event.target.value as ResumeCenterDefaultView)}
      >
        <Space orientation="vertical" size={12}>
          <Radio value="internal">
            <OptionBody
              title={t("resumeCenterDefaultView.option.internal")}
              hint={t("resumeCenterDefaultView.option.internalHint")}
            />
          </Radio>
          <Radio value="external">
            <OptionBody
              title={t("resumeCenterDefaultView.option.external")}
              hint={t("resumeCenterDefaultView.option.externalHint")}
            />
          </Radio>
        </Space>
      </Radio.Group>
      <Typography.Paragraph type="secondary" className="settings-card-footnote">
        {t("resumeCenterDefaultView.scopeHint")}
      </Typography.Paragraph>
      <Typography.Text type="secondary" className="settings-card-footnote">
        {t("resumeCenterDefaultView.autoSaveHint")}
      </Typography.Text>
    </Card>
  );
}
