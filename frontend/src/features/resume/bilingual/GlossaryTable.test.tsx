// SPDX-License-Identifier: Apache-2.0
/** 固定译法表格：行渲染、锁定开关、软删回调、只读态、新增/编辑共用表单。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bt } from "./i18n";
import { MOCK_GLOSSARY } from "../../../test/bilingualMock";
import GlossaryTable from "./GlossaryTable";

const PROPS = { sourceLanguage: "zh-CN" as const, targetLanguage: "en-US" as const };

afterEach(() => cleanup());

describe("GlossaryTable", () => {
  it("渲染术语行与锁定开关", () => {
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} {...PROPS} />
      </AntdApp>,
    );
    expect(screen.getByText("k8s")).toBeTruthy();
    expect(screen.getByText("Kubernetes")).toBeTruthy();
    expect(screen.getAllByRole("switch")).toHaveLength(MOCK_GLOSSARY.length);
  });

  it("切换锁定开关回传更新后的整条术语", () => {
    const onSaveTerm = vi.fn();
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} onSaveTerm={onSaveTerm} {...PROPS} />
      </AntdApp>,
    );
    fireEvent.click(screen.getAllByRole("switch")[0]);
    expect(onSaveTerm).toHaveBeenCalledTimes(1);
    expect(onSaveTerm.mock.calls[0][0]).toMatchObject({ id: MOCK_GLOSSARY[0].id, locked: false });
  });

  it("删除只是回调（宿主做软删 + 撤销）", () => {
    const onDeleteTerm = vi.fn();
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} onDeleteTerm={onDeleteTerm} {...PROPS} />
      </AntdApp>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: bt("bilingual.glossary.delete") })[0]);
    expect(onDeleteTerm).toHaveBeenCalledWith(MOCK_GLOSSARY[0]);
  });

  it("只读态不渲染新增表单、开关禁用", () => {
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} {...PROPS} />
      </AntdApp>,
    );
    expect(screen.queryByRole("button", { name: bt("bilingual.glossary.add") })).toBeNull();
    expect(screen.getAllByRole("switch")[0]).toBeDisabled();
  });

  it("新增术语：必填校验通过后回传整理过的值", async () => {
    const onSaveTerm = vi.fn();
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} onSaveTerm={onSaveTerm} {...PROPS} />
      </AntdApp>,
    );
    fireEvent.change(screen.getByLabelText(bt("bilingual.glossary.source")), {
      target: { value: "  p95  " },
    });
    fireEvent.change(screen.getByLabelText(bt("bilingual.glossary.target")), {
      target: { value: "  p95 latency  " },
    });
    fireEvent.click(screen.getByRole("button", { name: bt("bilingual.glossary.add") }));
    await waitFor(() => expect(onSaveTerm).toHaveBeenCalledTimes(1));
    expect(onSaveTerm.mock.calls[0][0]).toMatchObject({
      id: 0,
      source_term: "p95",
      target_term: "p95 latency",
      category: "term",
      locked: true,
      language_from: "zh-CN",
      language_to: "en-US",
    });
  });

  it("编辑：点编辑回填表单，保存时带回既有 id", async () => {
    const onSaveTerm = vi.fn();
    render(
      <AntdApp>
        <GlossaryTable terms={MOCK_GLOSSARY} onSaveTerm={onSaveTerm} {...PROPS} />
      </AntdApp>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: bt("bilingual.glossary.edit") })[0]);
    expect(screen.getByLabelText(bt("bilingual.glossary.source"))).toHaveValue("k8s");
    fireEvent.change(screen.getByLabelText(bt("bilingual.glossary.target")), {
      target: { value: "K8S" },
    });
    fireEvent.click(screen.getByRole("button", { name: bt("bilingual.glossary.saveEdit") }));
    await waitFor(() => expect(onSaveTerm).toHaveBeenCalledTimes(1));
    expect(onSaveTerm.mock.calls[0][0]).toMatchObject({
      id: MOCK_GLOSSARY[0].id,
      source_term: "k8s",
      target_term: "K8S",
    });
  });
});
