// SPDX-License-Identifier: Apache-2.0
/** 常用表达编辑/新建：只留内容 + 岗位标签两栏，保存一次提交。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { at } from "./i18n";
import type { ResumePhrase } from "./types";
import PhraseEditorModal from "./PhraseEditorModal";

const PHRASE: ResumePhrase = {
  id: 7,
  text: "Cut p95 latency from 800ms to 210ms.",
  kind: "achievement",
  language: "en-US",
  job_tags: ["backend", "performance"],
  source_claim_id: null,
  source_resume_id: 3,
  source_object_id: "exp_1",
  quality_note: "old note",
  usage_count: 2,
  last_used_at: null,
  created_at: "2026-10-01T00:00:00Z",
};

function renderEditor(overrides: Partial<React.ComponentProps<typeof PhraseEditorModal>> = {}) {
  const onSave = vi.fn();
  render(
    <AntdApp>
      <PhraseEditorModal open phrase={PHRASE} onCancel={vi.fn()} onSave={onSave} {...overrides} />
    </AntdApp>,
  );
  return { onSave };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("PhraseEditorModal", () => {
  it("改正文后点保存只提交一次，payload 只含 text 与 job_tags", () => {
    const { onSave } = renderEditor();
    fireEvent.change(screen.getByLabelText(at("assets.editor.text")), {
      target: { value: "Cut p95 latency from 800ms to 150ms." },
    });
    fireEvent.click(screen.getByRole("button", { name: at("assets.editor.save") }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const payload = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({
      text: "Cut p95 latency from 800ms to 150ms.",
      job_tags: ["backend", "performance"],
    });
    expect(Object.keys(payload).sort()).toEqual(["job_tags", "text"]);
  });

  it("界面不渲染类型 / 语言 / 备注三个字段（反证）", () => {
    renderEditor();
    expect(screen.queryByLabelText(at("assets.editor.kind"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.editor.language"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.editor.note"))).toBeNull();
    expect(screen.getByLabelText(at("assets.editor.text"))).toBeTruthy();
    expect(screen.getByLabelText(at("assets.editor.tags"))).toBeTruthy();
    expect(screen.getByText(at("assets.editor.help"))).toBeTruthy();
  });

  it("新建模式：空草稿只填正文即可提交 text + job_tags", () => {
    const onSave = vi.fn();
    render(
      <AntdApp>
        <PhraseEditorModal open mode="create" onCancel={vi.fn()} onSave={onSave} />
      </AntdApp>,
    );
    const save = screen.getByRole("button", { name: at("assets.editor.createSave") });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(at("assets.editor.text")), {
      target: { value: "Led gateway rewrite" },
    });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith({ text: "Led gateway rewrite", job_tags: [] });
    expect(screen.getByText(at("assets.editor.createTitle"))).toBeTruthy();
  });

  it("空正文不能保存", () => {
    const { onSave } = renderEditor();
    fireEvent.change(screen.getByLabelText(at("assets.editor.text")), { target: { value: "   " } });
    const save = screen.getByRole("button", { name: at("assets.editor.save") });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
  });
});
