// SPDX-License-Identifier: Apache-2.0
/** 面经表单（Q12）：公司/岗位输入框移除后，快照仍要按「换岗位清空、清空岗位保留」的规则流转。 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App as AntApp, Form } from "antd";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import InterviewExperienceFormModal from "./InterviewExperienceFormModal";
import type { useJobSearchSelect } from "../../hooks/remoteSearchOptions";
import type { InterviewExperience, InterviewExperiencePayload } from "../../types";
import type { ExperienceSource } from "../../types";
import { t } from "../../i18n";

const JOB_OPTIONS = [
  { value: 1, label: "后端工程师 · 示例公司" },
  { value: 2, label: "前端工程师 · 另一公司" },
];

function makeJobSelect() {
  return {
    selectProps: { options: JOB_OPTIONS, loading: false, onSearch: vi.fn() },
    options: JOB_OPTIONS,
    reload: vi.fn(),
    ensure: vi.fn().mockResolvedValue(null),
    labelFor: () => undefined,
  } as unknown as ReturnType<typeof useJobSearchSelect>;
}

/** 面板的职责只有"把编辑目标预填进表单"；这里照抄，保证测的是真实预填路径。 */
function Harness({
  editing,
  onOk,
}: {
  editing: InterviewExperience | null;
  onOk: (values: InterviewExperiencePayload) => void;
}) {
  const [form] = Form.useForm<InterviewExperiencePayload>();
  useEffect(() => {
    if (!editing) return;
    form.setFieldsValue({
      title: editing.title,
      company: editing.company,
      position: editing.position,
      job_id: editing.job_id ?? undefined,
      content: editing.content,
      questions: editing.questions,
      tags: editing.tags,
      source: editing.source as ExperienceSource,
      difficulty: editing.difficulty,
      round_type: editing.round_type,
      interview_date: editing.interview_date,
    });
  }, [editing, form]);
  return (
    <AntApp>
      <InterviewExperienceFormModal
        open
        editing={editing}
        form={form}
        saving={false}
        jobSelect={makeJobSelect()}
        onCancel={() => {}}
        onOk={() => onOk(form.getFieldsValue())}
      />
    </AntApp>
  );
}

const OLD_RECORD: InterviewExperience = {
  id: 3,
  title: "旧面经",
  company: "旧公司",
  position: "旧岗位",
  job_id: null,
  content: "",
  questions: [],
  tags: [],
  source: "self",
  difficulty: "",
  round_type: "",
  interview_date: "",
  created_at: "2026-09-20T10:00:00",
  updated_at: "2026-09-20T10:00:00",
};

/** antd v6 的展开热区是 `.ant-select-content`。 */
async function pickJob(optionLabel: string): Promise<void> {
  const combobox = screen.getByLabelText(t("interview.experienceForm.field.job"));
  fireEvent.mouseDown(combobox.closest(".ant-select-content") ?? combobox);
  const option = await screen.findByText(optionLabel);
  fireEvent.mouseDown(option);
  fireEvent.click(option);
}

function clearJob(): void {
  const combobox = screen.getByLabelText(t("interview.experienceForm.field.job"));
  const clear = combobox.closest(".ant-select")?.querySelector(".ant-select-clear");
  if (!clear) throw new Error("job select clear icon not found");
  fireEvent.mouseDown(clear);
  fireEvent.click(clear);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("InterviewExperienceFormModal（Q12 精简公司/岗位）", () => {
  it("不再渲染「公司」「岗位」输入框，只保留关联岗位", () => {
    render(<Harness editing={null} onOk={vi.fn()} />);

    expect(screen.queryByLabelText(t("interview.experienceForm.field.company"))).toBeNull();
    expect(screen.queryByLabelText(t("interview.experienceForm.field.position"))).toBeNull();
    expect(screen.getByLabelText(t("interview.experienceForm.field.job"))).toBeInTheDocument();
    // 关联岗位的占位符说明"公司/岗位会自动带出"，用户不会以为它们丢了。
    expect(screen.getByText(t("interview.experienceForm.placeholder.job"))).toBeInTheDocument();
  });

  it("新建时只填关联岗位：payload 只有 job_id，公司/岗位留给后端回填", async () => {
    const onOk = vi.fn();
    render(<Harness editing={null} onOk={onOk} />);

    fireEvent.change(screen.getByLabelText(t("interview.experienceForm.field.title")), {
      target: { value: "某司一面" },
    });
    await pickJob(JOB_OPTIONS[1].label);
    fireEvent.click(screen.getByRole("button", { name: /保存面经/ }));

    expect(onOk).toHaveBeenCalledTimes(1);
    const values = onOk.mock.calls[0][0] as InterviewExperiencePayload;
    expect(values.job_id).toBe(2);
    expect(values.company).toBe("");
    expect(values.position).toBe("");
  });

  it("编辑没有 job_id 但有快照的旧数据：不改岗位直接保存，快照原样带回", () => {
    const onOk = vi.fn();
    render(<Harness editing={OLD_RECORD} onOk={onOk} />);

    fireEvent.click(screen.getByRole("button", { name: /保存面经/ }));

    const values = onOk.mock.calls[0][0] as InterviewExperiencePayload;
    expect(values.job_id).toBeUndefined();
    expect(values.company).toBe("旧公司");
    expect(values.position).toBe("旧岗位");
  });

  it("编辑时把岗位从 A 换成 B：清空旧快照，交给后端按新岗位回填", async () => {
    const onOk = vi.fn();
    render(<Harness editing={{ ...OLD_RECORD, job_id: 1 }} onOk={onOk} />);

    await pickJob(JOB_OPTIONS[1].label);
    fireEvent.click(screen.getByRole("button", { name: /保存面经/ }));

    const values = onOk.mock.calls[0][0] as InterviewExperiencePayload;
    expect(values.job_id).toBe(2);
    expect(values.company).toBe("");
    expect(values.position).toBe("");
  });

  it("清空岗位时保留原有快照，不把旧面经的公司/岗位抹掉", () => {
    const onOk = vi.fn();
    render(<Harness editing={{ ...OLD_RECORD, job_id: 1 }} onOk={onOk} />);

    clearJob();
    fireEvent.click(screen.getByRole("button", { name: /保存面经/ }));

    const values = onOk.mock.calls[0][0] as InterviewExperiencePayload;
    expect(values.job_id).toBeUndefined();
    expect(values.company).toBe("旧公司");
    expect(values.position).toBe("旧岗位");
  });
});
