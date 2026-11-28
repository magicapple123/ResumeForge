// SPDX-License-Identifier: Apache-2.0
/** 备份用途引导（#5）：三栏分工 + 「数据集」链接。 */
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { t } from "../../i18n";
import BackupUsageGuide from "./BackupUsageGuide";

function renderGuide() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <BackupUsageGuide />
      </MemoryRouter>
    </AntdApp>,
  );
}

describe("BackupUsageGuide", () => {
  it("三栏分别回答换电脑、升级回滚与误删，导出入口指向数据分组", () => {
    renderGuide();
    expect(screen.getByText(t("backupStatus.guide.title"))).toBeTruthy();
    expect(screen.getByText(t("backupStatus.guide.export.title"))).toBeTruthy();
    expect(screen.getByText(t("backupStatus.guide.snapshot.title"))).toBeTruthy();
    expect(screen.getByText(t("backupStatus.guide.trash.title"))).toBeTruthy();
    expect(
      screen.getByRole("link", { name: t("backupStatus.guide.export.action") }),
    ).toHaveAttribute("href", "/settings?tab=data");
  });
});
