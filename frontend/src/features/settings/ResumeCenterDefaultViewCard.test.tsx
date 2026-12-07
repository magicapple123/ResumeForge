// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { t } from "../../i18n";
import {
  RESUME_CENTER_VIEW_STORAGE_KEY,
  writeResumeCenterDefaultView,
} from "../../utils/resumeCenterDefaultView";
import ResumeCenterDefaultViewCard from "./ResumeCenterDefaultViewCard";

function renderCard() {
  return render(
    <AntdApp>
      <ResumeCenterDefaultViewCard />
    </AntdApp>,
  );
}

function internalRadio(): HTMLElement {
  return screen.getByRole("radio", {
    name: new RegExp(t("resumeCenterDefaultView.option.internal")),
  });
}

function externalRadio(): HTMLElement {
  return screen.getByRole("radio", {
    name: new RegExp(t("resumeCenterDefaultView.option.external")),
  });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.innerHTML = "";
});

describe("ResumeCenterDefaultViewCard（Q2）", () => {
  it("初始选中来自存储（external）", () => {
    writeResumeCenterDefaultView("external");
    renderCard();

    expect(externalRadio()).toBeChecked();
    expect(internalRadio()).not.toBeChecked();
  });

  it("没有存储时默认选中内部简历", () => {
    renderCard();
    expect(internalRadio()).toBeChecked();
  });

  it("点外部简历即写入存储，点回内部同样写回", () => {
    renderCard();

    fireEvent.click(externalRadio());
    expect(window.localStorage.getItem(RESUME_CENTER_VIEW_STORAGE_KEY)).toBe("external");
    expect(externalRadio()).toBeChecked();

    fireEvent.click(internalRadio());
    expect(window.localStorage.getItem(RESUME_CENTER_VIEW_STORAGE_KEY)).toBe("internal");
  });

  it("说明文案存在：两类简历的用途与作用范围", () => {
    renderCard();
    expect(screen.getByText(t("resumeCenterDefaultView.option.internalHint"))).toBeInTheDocument();
    expect(screen.getByText(t("resumeCenterDefaultView.option.externalHint"))).toBeInTheDocument();
    expect(screen.getByText(t("resumeCenterDefaultView.scopeHint"))).toBeInTheDocument();
  });
});
